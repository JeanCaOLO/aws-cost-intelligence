from datetime import date, datetime, timezone
from decimal import Decimal

import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from app.ingestion.cur_duckdb_etl import NET_AMORTIZED_EXPR, connect_duckdb, cur_period_glob, load_period, read_cur

PERIOD = date(2026, 11, 1)
A1, A2 = "111111111111", "222222222222"


def ts(day, hour):
    return datetime(2026, 11, day, hour, tzinfo=timezone.utc)


CUR_ROWS = [
    # account, product, usage_type, resource, type, start, end, amount, unblended, net, sp_eff, sp_net, tags
    (A1, "AmazonEC2", "BoxUsage:t4g.medium", "i-1", "Usage", ts(1, 10), ts(1, 11), 1, 1.25, 1.25, None, None, {"user_project": "alpha"}),
    (A1, "AmazonEC2", "BoxUsage:t4g.medium", "i-1", "Usage", ts(1, 11), ts(1, 12), 1, 1.25, 1.25, None, None, {"user_project": "alpha"}),
    (A1, "AWSLambda", "Lambda-GB-Second", "fn-1", "SavingsPlanCoveredUsage", ts(2, 0), ts(2, 1), 100, 2.0, 2.0, 1.4, 1.2, {}),
    (A1, "ComputeSavingsPlans", "ComputeSP:1yrNoUpfront", "", "SavingsPlanRecurringFee", ts(1, 0), ts(30, 23), 1, 5.0, 5.0, None, None, {}),
    (A1, "AmazonEC2", "Tax", "", "Tax", None, None, 0, 0.8, 0.8, None, None, {}),
    (A2, "AmazonS3", "TimedStorage-ByteHrs", "", "Usage", ts(3, 0), ts(3, 1), 14.5, 0.333333, 0.333333, None, None, {"user_project": "beta"}),
]


def write_cur_parquet(path):
    cols = list(zip(*CUR_ROWS))
    table = pa.table({
        "line_item_usage_account_id": pa.array(cols[0]),
        "line_item_product_code": pa.array(cols[1]),
        "line_item_usage_type": pa.array(cols[2]),
        "line_item_resource_id": pa.array(cols[3]),
        "line_item_line_item_type": pa.array(cols[4]),
        "line_item_usage_start_date": pa.array(cols[5], pa.timestamp("ms", tz="UTC")),
        "line_item_usage_end_date": pa.array(cols[6], pa.timestamp("ms", tz="UTC")),
        "line_item_usage_amount": pa.array(cols[7], pa.float64()),
        "line_item_unblended_cost": pa.array(cols[8], pa.float64()),
        "line_item_net_unblended_cost": pa.array(cols[9], pa.float64()),
        "savings_plan_savings_plan_effective_cost": pa.array(cols[10], pa.float64()),
        "savings_plan_net_savings_plan_effective_cost": pa.array(cols[11], pa.float64()),
        "reservation_effective_cost": pa.array([None] * len(CUR_ROWS), pa.float64()),
        "reservation_net_effective_cost": pa.array([None] * len(CUR_ROWS), pa.float64()),
        "line_item_operation": pa.array(["RunInstances"] * len(CUR_ROWS)),
        "product_region_code": pa.array(["us-east-1", "us-east-1", "us-east-1", "", "", "us-east-1"]),
        "pricing_unit": pa.array(["Hrs"] * len(CUR_ROWS)),
        "resource_tags": pa.array([list(t.items()) for t in cols[12]], pa.map_(pa.string(), pa.string())),
    })
    pq.write_table(table, path)


@pytest.fixture
def cur_source(tmp_path):
    write_cur_parquet(tmp_path / "part-0.parquet")
    return str(tmp_path / "*.parquet").replace("\\", "/")


def test_cur_period_glob():
    assert cur_period_glob("bkt", "/cur2/finops/", PERIOD) == "s3://bkt/cur2/finops/data/BILLING_PERIOD=2026-11/*.parquet"


def test_net_amortized_ignores_savings_plan_negation():
    """El uso cubierto cuesta su tarifa efectiva; la negación (−costo de lista) no se resta otra vez."""
    total = connect_duckdb("local").execute(f"""
        SELECT SUM({NET_AMORTIZED_EXPR}) FROM (VALUES
            ('Usage', 10.0, 10.0, NULL), ('SavingsPlanCoveredUsage', 3.0, 3.0, 2.0), ('SavingsPlanNegation', -3.0, -3.0, NULL)
        ) t(line_item_line_item_type, line_item_unblended_cost, line_item_net_unblended_cost,
            savings_plan_net_savings_plan_effective_cost),
        (SELECT NULL::DOUBLE AS savings_plan_savings_plan_effective_cost, NULL::DOUBLE AS reservation_net_effective_cost,
                NULL::DOUBLE AS reservation_effective_cost)
    """).fetchone()[0]
    assert total == pytest.approx(12.0)


def test_read_cur_totals_and_aggregation(cur_source):
    con = connect_duckdb(cur_source)
    totals, rows = read_cur(con, cur_source, PERIOD, "user_project")
    assert totals.row_count == 6
    assert totals.total_unblended == Decimal("10.633333")
    assert totals.total_net_amortized == Decimal("4.833333")
    # Las dos horas de i-1 del mismo día se agregan en una fila
    assert len(rows) == 5
    ec2 = next(r for r in rows if r[6] == "i-1")
    assert ec2[10] == pytest.approx(2.5) and ec2[12] == "direct" and ec2[13] == "alpha"
    tax = next(r for r in rows if r[7] == "Tax")
    assert tax[0] == PERIOD and tax[2] == "global" and tax[12] == "unallocated"


def test_load_period_reconciles_and_supersedes_live(pg, pg_dsn, cur_source):
    pg.execute(
        """INSERT INTO live_hourly_burn_rate (snapshot_hour, account_id, service_code, estimated_hourly_usd)
           VALUES ('2026-11-30 22:00+00', %s, 'AmazonEC2', 1), ('2026-11-30 23:00+00', %s, 'AmazonEC2', 1),
                  ('2026-12-01 00:00+00', %s, 'AmazonEC2', 1)""",
        (A1, A1, A1),
    )
    pg.execute("INSERT INTO cost_daily_facts (billing_period, usage_date, account_id, service_code, usage_type, line_item_type, unblended_cost) "
               "VALUES (%s, %s, %s, 'Old', 'Old', 'Usage', 999)", (PERIOD, PERIOD, A1))

    con = connect_duckdb(cur_source)
    totals, rows = read_cur(con, cur_source, PERIOD, "user_project")
    import psycopg

    with psycopg.connect(pg_dsn) as conn:
        result = load_period(conn, PERIOD, "exec-123", totals, rows)

    assert result["status"] == "reconciled"
    assert Decimal(result["variance"]) == 0
    # La entrega más reciente reemplaza el período completo (la fila 'Old' desaparece)
    assert pg.execute("SELECT COUNT(*), SUM(unblended_cost) FROM cost_daily_facts").fetchone() == (5, Decimal("10.633333"))
    rec = pg.execute("SELECT status, variance_amount, cur_total_net_amortized, cur_row_count FROM bill_reconciliation").fetchone()
    assert rec == ("reconciled", Decimal("0"), Decimal("4.833333"), 6)
    assert pg.execute("SELECT account_ids FROM bill_reconciliation").fetchone()[0] == sorted(
        r[0] for r in pg.execute("SELECT DISTINCT account_id FROM cost_daily_facts"))
    # Fin oficial = 2026-11-30 23:00 => solo la hora de las 22:00 queda sustituida
    statuses = pg.execute("SELECT snapshot_hour, status FROM live_hourly_burn_rate ORDER BY 1").fetchall()
    assert [s for _, s in statuses] == ["superseded_by_cur", "estimated_live", "estimated_live"]
    assert result["live_hours_superseded"] == 1
    tags = pg.execute("SELECT tags FROM cost_daily_facts WHERE resource_id = 'i-1'").fetchone()[0]
    assert tags == {"user_project": "alpha"}


def test_load_period_flags_mismatch(pg, pg_dsn, cur_source):
    import psycopg

    con = connect_duckdb(cur_source)
    totals, rows = read_cur(con, cur_source, PERIOD, "user_project")
    totals.total_unblended += Decimal("0.02")  # la factura dice 2 centavos más de lo cargado
    with psycopg.connect(pg_dsn) as conn:
        result = load_period(conn, PERIOD, "exec-1", totals, rows)
    assert result["status"] == "mismatch"
    assert pg.execute("SELECT variance_amount FROM bill_reconciliation").fetchone()[0] == Decimal("0.020000")

def test_each_cur_reconciles_only_its_accounts(pg, pg_dsn, cur_source):
    """El CUR de una cuenta no borra ni recalcula el de otra, y una cuenta que sale del CUR se limpia."""
    import psycopg

    con = connect_duckdb(cur_source)
    totals, rows = read_cur(con, cur_source, PERIOD, "user_project")
    b = "333333333333"
    pg.execute("""INSERT INTO cost_daily_facts (billing_period, usage_date, account_id, service_code, usage_type,
                      line_item_type, operation, unblended_cost)
                  VALUES (%s, %s, %s, 'EC2', 'x', 'Usage', 'CostExplorer', 6)""", (PERIOD, PERIOD, b))
    row_b = list(next(r for r in rows if r[1] == A2))
    row_b[1], row_b[10] = b, 7.0
    totals_b = type(totals)(1, Decimal("7"), Decimal("7"), None)

    def state():
        return {tuple(r[0]): r[1:] for r in pg.execute(
            "SELECT account_ids, status, db_total_unblended FROM bill_reconciliation WHERE billing_period = %s", (PERIOD,))}

    with psycopg.connect(pg_dsn) as conn:
        load_period(conn, PERIOD, "a-1", totals, rows)
        assert load_period(conn, PERIOD, "b-1", totals_b, [tuple(row_b)])["accounts"] == [b]
        load_period(conn, PERIOD, "a-2", totals, rows)  # nueva entrega de la primera
    both = {(A1, A2): ("reconciled", Decimal("10.633333")), (b,): ("reconciled", Decimal("7"))}
    assert state() == both
    assert pg.execute("SELECT SUM(unblended_cost) FROM cost_daily_facts WHERE account_id = %s", (b,)).fetchone()[0] == 7

    only_a2 = [r for r in rows if r[1] == A2]
    with psycopg.connect(pg_dsn) as conn:
        load_period(conn, PERIOD, "a-3", type(totals)(1, Decimal("0.333333"), Decimal("0.333333"), None), only_a2)
    assert state() == {(A2,): ("reconciled", Decimal("0.333333")), (b,): both[(b,)]}
    assert pg.execute("SELECT COUNT(*) FROM cost_daily_facts WHERE account_id = %s", (A1,)).fetchone()[0] == 0


def test_cur_job_runs_every_bucket_even_if_one_fails(monkeypatch):
    from app import scheduler
    from app.config import Settings
    from app.ingestion import cur_duckdb_etl

    settings = Settings(_env_file=None, cur_bucket="propio", member_cur_buckets=" otro, propio ,<pendiente>")
    assert settings.cur_buckets == ["propio", "otro"]
    seen = []

    def fake(period, bucket):
        seen.append(bucket)
        if bucket == "propio":
            raise RuntimeError("sin acceso")

    monkeypatch.setattr("app.config.get_settings", lambda: settings)
    monkeypatch.setattr(cur_duckdb_etl, "ingest_cur_billing_period", fake)
    with pytest.raises(RuntimeError, match="propio"):
        scheduler.job_cur_etl()
    assert set(seen) == {"propio", "otro"}
