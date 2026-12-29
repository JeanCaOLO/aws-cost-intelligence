"""Pipeline de ingesta y conciliación 100% de CUR 2.0 (blueprint §6).

Lee el Parquet de AWS Data Exports (CUR 2.0) con DuckDB directo desde S3 (o disco local), agrega a
nivel diario, reemplaza el período en ``cost_daily_facts`` y registra la conciliación contra el total
del propio Parquet en ``bill_reconciliation`` (varianza tolerada ≤ $0.01). Todo el período se escribe
en una sola transacción: o queda completo y conciliado, o no se toca.

Uso:
    python -m app.ingestion.cur_duckdb_etl --period 2026-12
    python -m app.ingestion.cur_duckdb_etl --period 2026-12 --source "C:/cur/*.parquet"
"""
from __future__ import annotations

import argparse
import json
import logging
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

import duckdb
import psycopg

from app.config import get_settings

log = logging.getLogger(__name__)

RECONCILIATION_TOLERANCE = Decimal("0.01")

# Costo neto amortizado: usa la tarifa efectiva de SP/RI y excluye las cuotas recurrentes ya amortizadas.
NET_AMORTIZED_EXPR = """
    CASE line_item_line_item_type
        WHEN 'SavingsPlanCoveredUsage' THEN COALESCE(savings_plan_net_savings_plan_effective_cost, savings_plan_savings_plan_effective_cost, 0)
        WHEN 'DiscountedUsage' THEN COALESCE(reservation_net_effective_cost, reservation_effective_cost, 0)
        -- La negación solo compensa el costo de lista del uso cubierto: en el amortizado no cuenta.
        WHEN 'SavingsPlanNegation' THEN 0
        WHEN 'SavingsPlanRecurringFee' THEN 0
        WHEN 'RIFee' THEN 0
        ELSE COALESCE(line_item_net_unblended_cost, line_item_unblended_cost, 0)
    END
"""

TOTALS_SQL = f"""
    SELECT
        COUNT(*) AS row_count,
        COALESCE(SUM(line_item_unblended_cost), 0) AS total_unblended,
        COALESCE(SUM({NET_AMORTIZED_EXPR}), 0) AS total_net_amortized,
        MAX(line_item_usage_end_date) AS max_official_ts
    FROM read_parquet(?, union_by_name = true)
"""

# Agregado diario. NULL en usage_date (p. ej. impuestos sin fecha) se asigna al inicio del período
# para que el 100% de la factura quede en cost_daily_facts.
AGGREGATE_SQL = f"""
    SELECT
        COALESCE(CAST(line_item_usage_start_date AS DATE), CAST(? AS DATE)) AS usage_date,
        line_item_usage_account_id AS account_id,
        COALESCE(NULLIF(product_region_code, ''), 'global') AS region,
        COALESCE(NULLIF(line_item_product_code, ''), 'Other') AS service_code,
        COALESCE(line_item_usage_type, 'N/A') AS usage_type,
        COALESCE(line_item_operation, 'N/A') AS operation,
        NULLIF(line_item_resource_id, '') AS resource_id,
        line_item_line_item_type AS line_item_type,
        SUM(COALESCE(line_item_usage_amount, 0)) AS usage_amount,
        MAX(pricing_unit) AS pricing_unit,
        SUM(COALESCE(line_item_unblended_cost, 0)) AS unblended_cost,
        SUM({NET_AMORTIZED_EXPR}) AS net_amortized_cost,
        CASE WHEN NULLIF(line_item_resource_id, '') IS NOT NULL THEN 'direct' ELSE 'unallocated' END AS allocation_method,
        -- Sin distinguir mayúsculas: CUR 2.0 puede entregar user_Project o user_project.
        list_filter(map_entries(resource_tags), lambda e: lower(e.key) = lower(?))[1].value AS assigned_project,
        COALESCE(CAST(to_json(resource_tags) AS VARCHAR), '{{}}') AS tags_json
    FROM read_parquet(?, union_by_name = true)
    GROUP BY ALL
"""


@dataclass
class CurTotals:
    row_count: int
    total_unblended: Decimal
    total_net_amortized: Decimal
    max_official_ts: datetime | None


def cur_period_glob(bucket: str, prefix: str, period: date) -> str:
    """Ruta CUR 2.0 de un período: s3://bucket/<prefix>/data/BILLING_PERIOD=YYYY-MM/*.parquet"""
    return f"s3://{bucket}/{prefix.strip('/')}/data/BILLING_PERIOD={period:%Y-%m}/*.parquet"


def connect_duckdb(source: str) -> duckdb.DuckDBPyConnection:
    con = duckdb.connect(":memory:")
    if source.startswith("s3://"):
        con.execute("INSTALL httpfs; LOAD httpfs; INSTALL aws; LOAD aws;")
        con.execute(f"CREATE SECRET aws_creds (TYPE S3, PROVIDER CREDENTIAL_CHAIN, REGION '{get_settings().aws_region}');")
    return con


def read_cur(con: duckdb.DuckDBPyConnection, source: str, period: date, project_tag_key: str) -> tuple[CurTotals, list[tuple]]:
    row = con.execute(TOTALS_SQL, [source]).fetchone()
    totals = CurTotals(
        row_count=int(row[0]),
        total_unblended=Decimal(str(row[1])),
        total_net_amortized=Decimal(str(row[2])),
        max_official_ts=row[3],
    )
    rows = con.execute(AGGREGATE_SQL, [period, project_tag_key, source]).fetchall()
    return totals, rows


def load_period(
    pg: psycopg.Connection,
    period: date,
    assembly_id: str,
    totals: CurTotals,
    rows: list[tuple],
) -> dict:
    """Reemplaza el período, concilia y marca como sustituidas las estimaciones live cubiertas."""
    # Las cuentas que el CUR no trae se cargan desde Cost Explorer: sus filas no se tocan ni se concilian.
    accounts = sorted({r[1] for r in rows if r[1]})
    with pg.transaction(), pg.cursor() as cur:
        # Cada CUR reemplaza solo lo suyo: sus cuentas y las que traía en la entrega anterior.
        # Dos CUR no deben traer la misma cuenta (p. ej. el de la Organization y el de un miembro).
        cur.execute(
            """DELETE FROM bill_reconciliation
               WHERE billing_period = %s AND (account_ids && %s::varchar[] OR account_ids = %s::varchar[])
               RETURNING account_ids""",
            (period, accounts, accounts),
        )
        previous = {a for row in cur.fetchall() for a in row[0]}
        cur.execute(
            """DELETE FROM cost_daily_facts WHERE billing_period = %s
               AND (account_id = ANY(%s) OR (account_id = ANY(%s) AND operation IS DISTINCT FROM 'CostExplorer'))""",
            (period, accounts, sorted(previous)),
        )
        with cur.copy(
            """COPY cost_daily_facts (
                billing_period, usage_date, account_id, region, service_code, usage_type, operation,
                resource_id, line_item_type, usage_amount, pricing_unit, unblended_cost,
                net_amortized_cost, allocation_method, assigned_project, tags
            ) FROM STDIN"""
        ) as copy:
            for r in rows:
                copy.write_row((period, *r))

        cur.execute(
            """SELECT COALESCE(SUM(unblended_cost), 0) FROM cost_daily_facts
               WHERE billing_period = %s AND account_id = ANY(%s)""",
            (period, accounts),
        )
        db_total = Decimal(str(cur.fetchone()[0]))
        variance = totals.total_unblended - db_total
        status = "reconciled" if abs(variance) <= RECONCILIATION_TOLERANCE else "mismatch"

        cur.execute(
            """
            INSERT INTO bill_reconciliation (
                billing_period, cur_assembly_id, cur_row_count,
                cur_total_unblended, db_total_unblended, cur_total_net_amortized, status, account_ids
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (period, assembly_id, totals.row_count, totals.total_unblended, db_total, totals.total_net_amortized, status,
             accounts),
        )

        superseded = 0
        if totals.max_official_ts is not None:
            # snapshot_hour marca el inicio de la hora; la hora queda cubierta si empieza antes del fin oficial.
            cur.execute(
                """
                UPDATE live_hourly_burn_rate SET status = 'superseded_by_cur'
                WHERE snapshot_hour < %s AND status = 'estimated_live' AND account_id = ANY(%s)
                """,
                (totals.max_official_ts, accounts),
            )
            superseded = cur.rowcount

    result = {
        "billing_period": period.isoformat(),
        "accounts": accounts,
        "status": status,
        "cur_row_count": totals.row_count,
        "fact_rows": len(rows),
        "cur_total_unblended": str(totals.total_unblended),
        "db_total_unblended": str(db_total),
        "variance": str(variance),
        "live_hours_superseded": superseded,
    }
    log.info("CUR %s: %s", period, json.dumps(result))
    return result


def period_has_data(bucket: str, prefix: str, period: date) -> bool:
    """True si ya hay algún Parquet del período en el bucket (la primera entrega tarda hasta 24 h)."""
    import boto3

    s3 = boto3.client("s3", region_name=get_settings().aws_region)
    base = f"{prefix.strip('/')}/data/BILLING_PERIOD={period:%Y-%m}/"
    listing = s3.list_objects_v2(Bucket=bucket, Prefix=base, MaxKeys=50)
    return any(o["Key"].endswith(".parquet") for o in listing.get("Contents", []))


def read_manifest_execution_id(bucket: str, prefix: str, period: date) -> str:
    """Devuelve el executionId del manifiesto CUR 2.0 del período (identifica la entrega)."""
    import boto3

    s3 = boto3.client("s3", region_name=get_settings().aws_region)
    base = f"{prefix.strip('/')}/metadata/BILLING_PERIOD={period:%Y-%m}/"
    listing = s3.list_objects_v2(Bucket=bucket, Prefix=base)
    manifests = [o for o in listing.get("Contents", []) if o["Key"].endswith("Manifest.json")]
    if not manifests:
        return "unknown"
    latest = max(manifests, key=lambda o: o["LastModified"])
    body = json.loads(s3.get_object(Bucket=bucket, Key=latest["Key"])["Body"].read())
    return str(body.get("executionId") or body.get("assemblyId") or "unknown")[:64]


def ingest_cur_billing_period(
    period: date,
    source: str | None = None,
    assembly_id: str | None = None,
    pg_dsn: str | None = None,
    project_tag_key: str | None = None,
    bucket: str | None = None,
) -> dict:
    settings = get_settings()
    bucket = bucket or settings.cur_bucket
    period = period.replace(day=1)
    if source is None:
        if not bucket:
            raise ValueError("Defina FINOPS_CUR_BUCKET o pase --bucket o --source")
        if not period_has_data(bucket, settings.cur_prefix, period):
            log.info("CUR %s: sin datos todavía en s3://%s/%s", period, bucket, settings.cur_prefix)
            return {"billing_period": period.isoformat(), "status": "no_data_yet"}
        source = cur_period_glob(bucket, settings.cur_prefix, period)
        assembly_id = assembly_id or read_manifest_execution_id(bucket, settings.cur_prefix, period)

    con = connect_duckdb(source)
    try:
        totals, rows = read_cur(con, source, period, project_tag_key or settings.project_tag_key)
    finally:
        con.close()

    with psycopg.connect(pg_dsn or settings.psycopg_dsn) as pg:
        return load_period(pg, period, assembly_id or "manual", totals, rows)


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingesta y conciliación CUR 2.0 de un período")
    parser.add_argument("--period", required=True, help="Período de facturación YYYY-MM")
    parser.add_argument("--source", help="Glob Parquet (s3://... o local). Por defecto, el bucket CUR configurado.")
    parser.add_argument("--bucket", help="Bucket CUR de otra cuenta (ver FINOPS_MEMBER_CUR_BUCKETS)")
    parser.add_argument("--assembly-id", help="Identificador de la entrega CUR")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    period = datetime.strptime(args.period, "%Y-%m").date()
    print(json.dumps(ingest_cur_billing_period(period, args.source, args.assembly_id, bucket=args.bucket), indent=2))


if __name__ == "__main__":
    main()
