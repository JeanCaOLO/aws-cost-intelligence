"""Carga de costos desde AWS Cost Explorer (arranque rápido, antes de que exista el CUR 2.0).

El CUR 2.0 tarda hasta 24 h en entregar su primera partición y solo trae datos desde que se crea
la exportación. Cost Explorer devuelve al instante el histórico de la cuenta (hasta 13 meses), así
que sirve para poblar el dashboard mientras tanto.

- Se escriben filas en ``cost_daily_facts`` con ``operation = 'CostExplorer'`` para distinguirlas.
- Un periodo de la cuenta ya cargado y conciliado desde el CUR (``bill_reconciliation``) NO se toca:
  el CUR es la fuente oficial y siempre gana.
- Cada carga reemplaza por completo las filas de Cost Explorer de los periodos que abarca.
- Con una etiqueta de asignación de costos activa (por defecto ``Project``), el uso se consulta por
  cada valor de la etiqueta más los recursos sin ella, y cada fila queda con ``assigned_project``.
  Impuestos y créditos no llevan etiqueta y quedan sin asignar.
- Cada página de Cost Explorer cuesta USD 0.01: unas 2 por proyecto y periodo cargado. El scheduler
  recarga solo el mes en curso y el anterior; el histórico se carga una vez a mano.

Uso:  python -m app.ingestion.cost_explorer_sync --months 6
"""
from __future__ import annotations

import argparse
import json
import logging
import re
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Any, Iterable, Iterator

import boto3
import psycopg

from app.aws_session import member_session
from app.config import get_settings

log = logging.getLogger(__name__)

SOURCE = "CostExplorer"
METRICS = ["UnblendedCost", "NetAmortizedCost", "UsageQuantity"]

# Prefijo de usage_type → región (los usage types de AWS llevan el código de región delante).
_REGION_PREFIX = {
    "USE1": "us-east-1", "USE2": "us-east-2", "USW1": "us-west-1", "USW2": "us-west-2",
    "CAN1": "ca-central-1", "SAE1": "sa-east-1", "EU": "eu-west-1", "EUW1": "eu-west-1",
    "EUW2": "eu-west-2", "EUW3": "eu-west-3", "EUC1": "eu-central-1", "EUN1": "eu-north-1",
    "APN1": "ap-northeast-1", "APN2": "ap-northeast-2", "APS1": "ap-southeast-1",
    "APS2": "ap-southeast-2", "APS3": "ap-south-1", "MXC1": "mx-central-1",
}
_PREFIX_RE = re.compile(r"^([A-Z]{2,4}\d?)-")


def region_from_usage_type(usage_type: str, default_region: str) -> str:
    """Deduce la región del prefijo del usage type; sin prefijo, AWS la factura en us-east-1."""
    m = _PREFIX_RE.match(usage_type)
    if m and m.group(1) in _REGION_PREFIX:
        return _REGION_PREFIX[m.group(1)]
    if m:  # prefijo entre regiones, p. ej. "USE2-USE1-AWS-Out-Bytes"
        return _REGION_PREFIX.get(m.group(1)[:4], default_region)
    return default_region


@dataclass(frozen=True)
class FactRow:
    usage_date: date
    account_id: str
    region: str
    service: str
    usage_type: str
    line_item_type: str
    usage_amount: Decimal
    unblended: Decimal
    net_amortized: Decimal
    project: str | None = None

    @property
    def billing_period(self) -> date:
        return self.usage_date.replace(day=1)


def _pages(ce, **kwargs: Any) -> Iterator[dict]:
    token = None
    while True:
        resp = ce.get_cost_and_usage(**kwargs, **({"NextPageToken": token} if token else {}))
        yield resp
        token = resp.get("NextPageToken")
        if not token:
            return


def _amount(metrics: dict, name: str) -> Decimal:
    return Decimal(metrics.get(name, {}).get("Amount", "0"))


def tag_values(ce, tag_key: str, period: dict[str, str]) -> list[str]:
    """Valores de la etiqueta con costo en el periodo ("" = recursos sin la etiqueta, se omite)."""
    values: list[str] = []
    token = None
    while True:
        resp = ce.get_tags(TimePeriod=period, TagKey=tag_key, **({"NextPageToken": token} if token else {}))
        values += [v for v in resp.get("Tags", []) if v]
        token = resp.get("NextPageToken")
        if not token:
            return values


def fetch_rows(ce, account_id: str, start: date, end: date, tag_key: str | None = None) -> list[FactRow]:
    """Uso (servicio × usage type, por proyecto) y el resto de cargos (servicio × tipo de registro).

    Separarlos evita contar dos veces; cada línea de uso cae en un solo valor de la etiqueta o en
    "sin etiqueta", así que la suma cuadra con el total de Cost Explorer.
    """
    period = {"Start": start.isoformat(), "End": end.isoformat()}
    rows: list[FactRow] = []

    usage_filter = {"Dimensions": {"Key": "RECORD_TYPE", "Values": ["Usage"]}}
    slices: list[tuple[str | None, dict]] = [(None, usage_filter)]
    if tag_key:
        slices = [(v, {"And": [usage_filter, {"Tags": {"Key": tag_key, "Values": [v], "MatchOptions": ["EQUALS"]}}]})
                  for v in tag_values(ce, tag_key, period)]
        slices.append((None, {"And": [usage_filter, {"Tags": {"Key": tag_key, "MatchOptions": ["ABSENT"]}}]}))
    for project, flt in slices:
        for page in _pages(ce, TimePeriod=period, Granularity="DAILY", Metrics=METRICS, Filter=flt,
                           GroupBy=[{"Type": "DIMENSION", "Key": "SERVICE"}, {"Type": "DIMENSION", "Key": "USAGE_TYPE"}]):
            for day in page["ResultsByTime"]:
                d = date.fromisoformat(day["TimePeriod"]["Start"])
                for g in day.get("Groups", []):
                    service, usage_type = g["Keys"]
                    rows.append(FactRow(d, account_id, region_from_usage_type(usage_type, "us-east-1"), service,
                                        usage_type, "Usage", _amount(g["Metrics"], "UsageQuantity"),
                                        _amount(g["Metrics"], "UnblendedCost"), _amount(g["Metrics"], "NetAmortizedCost"),
                                        project))

    other_filter = {"Not": usage_filter}
    for page in _pages(ce, TimePeriod=period, Granularity="DAILY", Metrics=METRICS, Filter=other_filter,
                       GroupBy=[{"Type": "DIMENSION", "Key": "SERVICE"}, {"Type": "DIMENSION", "Key": "RECORD_TYPE"}]):
        for day in page["ResultsByTime"]:
            d = date.fromisoformat(day["TimePeriod"]["Start"])
            for g in day.get("Groups", []):
                service, record_type = g["Keys"]
                rows.append(FactRow(d, account_id, "global", service, record_type, record_type, Decimal(0),
                                    _amount(g["Metrics"], "UnblendedCost"), _amount(g["Metrics"], "NetAmortizedCost")))

    return [r for r in rows if r.unblended != 0 or r.net_amortized != 0 or r.usage_amount != 0]


def cur_owned_periods(pg: psycopg.Connection, account_id: str) -> set[date]:
    """Periodos conciliados en los que el CUR trae esta cuenta (un CUR de otra cuenta no la cubre)."""
    return {r[0] for r in pg.execute(
        """SELECT r.billing_period FROM public.bill_reconciliation r
           WHERE EXISTS (SELECT 1 FROM public.cost_daily_facts f
                         WHERE f.billing_period = r.billing_period AND f.account_id = %s
                           AND f.operation IS DISTINCT FROM %s)""",
        (account_id, SOURCE),
    ).fetchall()}


def load_rows(pg: psycopg.Connection, account_id: str, periods: Iterable[date], rows: list[FactRow],
              tag_key: str | None = None) -> dict[str, Any]:
    """Reemplaza, en una transacción, las filas de Cost Explorer de la cuenta en los periodos dados."""
    skip = cur_owned_periods(pg, account_id)
    target = sorted(p for p in set(periods) if p not in skip)
    keep = [r for r in rows if r.billing_period in target]
    with pg.transaction():
        pg.execute(
            "DELETE FROM public.cost_daily_facts WHERE operation = %s AND account_id = %s AND billing_period = ANY(%s)",
            (SOURCE, account_id, target),
        )
        with pg.cursor().copy(
            """COPY public.cost_daily_facts (billing_period, usage_date, account_id, region, service_code,
                   usage_type, operation, line_item_type, usage_amount, unblended_cost, net_amortized_cost,
                   allocation_method, assigned_project, tags) FROM STDIN"""
        ) as cp:
            for r in keep:
                cp.write_row((r.billing_period, r.usage_date, r.account_id, r.region, r.service[:64],
                              r.usage_type[:255], SOURCE, r.line_item_type[:64], r.usage_amount,
                              r.unblended, r.net_amortized, "direct" if r.project else "unallocated",
                              r.project[:128] if r.project else None,
                              json.dumps({tag_key: r.project} if r.project and tag_key else {})))
    return {"periods": [p.isoformat() for p in target], "skipped_cur_periods": sorted(p.isoformat() for p in skip),
            "rows": len(keep), "unblended": float(sum(r.unblended for r in keep)),
            "projects": sorted({r.project for r in keep if r.project})}


def account_name(session: boto3.Session, account_id: str) -> str:
    try:
        return session.client("organizations").describe_account(AccountId=account_id)["Account"]["Name"]
    except Exception:  # noqa: BLE001 — una cuenta miembro no puede leer Organizations
        pass
    try:
        aliases = session.client("iam").list_account_aliases().get("AccountAliases", [])
        if aliases:
            return aliases[0]
    except Exception:  # noqa: BLE001
        pass
    return f"Cuenta {account_id}"


def upsert_account(pg: psycopg.Connection, account_id: str, name: str, environment: str) -> None:
    role_arn = f"arn:aws:iam::{account_id}:role/{get_settings().member_role_name}"
    pg.execute(
        """INSERT INTO public.aws_accounts (account_id, account_name, environment, role_arn, is_active, last_synced_at)
           VALUES (%s, %s, %s, %s, TRUE, NOW())
           ON CONFLICT (account_id) DO UPDATE SET
               -- un nombre genérico (sin alias ni Organizations) no pisa uno puesto a mano
               account_name = CASE WHEN EXCLUDED.account_name LIKE 'Cuenta %%'
                                   THEN public.aws_accounts.account_name ELSE EXCLUDED.account_name END,
               environment = EXCLUDED.environment, is_active = TRUE, last_synced_at = NOW()""",
        (account_id, name, environment, role_arn),
    )


def month_starts(today: date, months: int) -> list[date]:
    first = today.replace(day=1)
    out = []
    for _ in range(months):
        out.append(first)
        first = (first - timedelta(days=1)).replace(day=1)
    return sorted(out)


def sync(months: int = 6, environment: str = "sandbox", session: boto3.Session | None = None,
         today: date | None = None, tag_key: str | None = None) -> dict[str, Any]:
    session = session or boto3.Session()
    today = today or date.today()
    tag_key = tag_key if tag_key is not None else get_settings().cost_explorer_project_tag_key
    account_id = session.client("sts").get_caller_identity()["Account"]
    periods = month_starts(today, months)
    # Fin exclusivo = hoy: solo días cerrados. El día en curso viene incompleto y subestimaría
    # la tasa por hora que se calcula a partir del último día cargado.
    rows = fetch_rows(session.client("ce", region_name="us-east-1"), account_id, periods[0], today, tag_key or None)
    with psycopg.connect(get_settings().psycopg_dsn) as pg:
        upsert_account(pg, account_id, account_name(session, account_id), environment)
        pg.commit()
        result = load_rows(pg, account_id, periods, rows, tag_key or None)
    result["account_id"] = account_id
    return result


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--months", type=int, default=6)
    ap.add_argument("--environment", default="sandbox")
    ap.add_argument("--role-arn", help="rol de solo lectura de otra cuenta; por defecto, las credenciales propias")
    args = ap.parse_args()
    session = member_session(args.role_arn) if args.role_arn else None
    log.info("Cost Explorer sync: %s", sync(args.months, args.environment, session=session))


if __name__ == "__main__":
    main()
