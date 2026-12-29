from datetime import date
from decimal import Decimal

from app.ingestion import aws_inventory_sync as inv
from app.ingestion import cost_explorer_sync as ce

ACCT = "111122223333"


class FakeCE:
    """Devuelve una página de uso (servicio × usage type) y otra de cargos (servicio × record type)."""

    def __init__(self):
        self.calls = []

    def get_cost_and_usage(self, **kw):
        self.calls.append(kw)
        keys = kw["GroupBy"][1]["Key"]
        m = lambda u, n, q="0": {"UnblendedCost": {"Amount": u}, "NetAmortizedCost": {"Amount": n},  # noqa: E731
                                 "UsageQuantity": {"Amount": q}}
        if keys == "USAGE_TYPE":
            if "NextPageToken" not in kw:
                return {"NextPageToken": "p2", "ResultsByTime": [{"TimePeriod": {"Start": "2026-11-30"}, "Groups": [
                    {"Keys": ["Amazon Relational Database Service", "USE2-InstanceUsage:db.r6g.large"],
                     "Metrics": m("10.5", "11.0", "24")},
                ]}]}
            return {"ResultsByTime": [{"TimePeriod": {"Start": "2026-12-01"}, "Groups": [
                {"Keys": ["Amazon Simple Storage Service", "TimedStorage-ByteHrs"], "Metrics": m("1.25", "1.25", "40")},
                {"Keys": ["AWS Lambda", "USW2-Request"], "Metrics": m("0", "0", "0")},
            ]}]}
        return {"ResultsByTime": [{"TimePeriod": {"Start": "2026-12-01"}, "Groups": [
            {"Keys": ["Tax", "Tax"], "Metrics": m("2.00", "2.00")},
        ]}]}


def test_region_from_usage_type():
    assert ce.region_from_usage_type("USE2-InstanceUsage:db.r6g.large", "us-east-1") == "us-east-2"
    assert ce.region_from_usage_type("USW2-NatGateway-Hours", "us-east-1") == "us-west-2"
    assert ce.region_from_usage_type("TimedStorage-ByteHrs", "us-east-1") == "us-east-1"
    assert ce.region_from_usage_type("USE2-USE1-AWS-Out-Bytes", "us-east-1") == "us-east-2"


def test_fetch_rows_paginates_and_drops_zero_rows():
    fake = FakeCE()
    rows = ce.fetch_rows(fake, ACCT, date(2026, 11, 1), date(2026, 12, 10))
    assert len(fake.calls) == 3  # 2 páginas de uso + 1 de cargos
    assert {r.usage_type for r in rows} == {"USE2-InstanceUsage:db.r6g.large", "TimedStorage-ByteHrs", "Tax"}
    rds = next(r for r in rows if r.service.startswith("Amazon Relational"))
    assert (rds.region, rds.line_item_type, rds.unblended, rds.billing_period) == (
        "us-east-2", "Usage", Decimal("10.5"), date(2026, 11, 1))
    tax = next(r for r in rows if r.line_item_type == "Tax")
    assert tax.region == "global"


def test_load_rows_replaces_ce_rows_and_never_touches_cur_periods(pg):
    ce.upsert_account(pg, ACCT, "Sandbox", "sandbox")
    rows = ce.fetch_rows(FakeCE(), ACCT, date(2026, 11, 1), date(2026, 12, 10))
    # Noviembre ya está conciliado desde el CUR: debe quedar intacto.
    pg.execute("""INSERT INTO bill_reconciliation (billing_period, cur_assembly_id, cur_row_count, cur_total_unblended,
                  db_total_unblended, cur_total_net_amortized, status)
                  VALUES ('2026-11-01', 'a1', 1, 99, 99, 99, 'reconciled')""")
    pg.execute("""INSERT INTO cost_daily_facts (billing_period, usage_date, account_id, service_code, usage_type,
                  line_item_type, unblended_cost) VALUES ('2026-11-01', '2026-11-15', %s, 'AmazonRDS', 'x', 'Usage', 99)""",
               (ACCT,))

    first = ce.load_rows(pg, ACCT, [date(2026, 11, 1), date(2026, 12, 1)], rows)
    again = ce.load_rows(pg, ACCT, [date(2026, 11, 1), date(2026, 12, 1)], rows)  # idempotente

    assert first == again
    assert first["periods"] == ["2026-12-01"] and first["skipped_cur_periods"] == ["2026-11-01"]
    totals = dict(pg.execute("SELECT billing_period, SUM(unblended_cost) FROM cost_daily_facts GROUP BY 1").fetchall())
    assert totals == {date(2026, 11, 1): Decimal("99"), date(2026, 12, 1): Decimal("3.25")}


def test_month_starts():
    assert ce.month_starts(date(2026, 2, 14), 3) == [date(2025, 12, 1), date(2026, 1, 1), date(2026, 2, 1)]


def test_inventory_store_upserts_and_removes_missing(pg):
    ce.upsert_account(pg, ACCT, "Sandbox", "sandbox")

    def res(rid, state="running", config=None):
        return inv.Resource(ACCT, "us-east-2", "AmazonEC2", "ec2:instance",
                            f"arn:aws:ec2:us-east-2:{ACCT}:instance/{rid}", rid, state, config or {},
                            {"Project": "x"}, {"cpu_avg_7d_pct": 3.1})

    assert inv.store(pg, ACCT, [res("i-1"), res("i-2")]) == {"upserted": 2, "removed": 0}
    assert inv.store(pg, ACCT, [res("i-1", "stopped", {"launch_time": date(2026, 1, 1)})]) == {"upserted": 1, "removed": 1}
    rows = pg.execute("SELECT resource_id, state, config->>'launch_time', tags->>'Project' FROM resources_inventory").fetchall()
    assert rows == [("i-1", "stopped", "2026-01-01", "x")]


def test_scheduler_skips_unconfigured_jobs(monkeypatch):
    from app import scheduler
    from app.config import get_settings

    for k, v in {"FINOPS_DIRECT_ACCOUNT_SYNC": "true", "FINOPS_CUR_BUCKET": "<bucket>",
                 "FINOPS_ORG_READER_ROLE_ARN": "", "FINOPS_PRICING_SERVICES": "AWSLambda"}.items():
        monkeypatch.setenv(k, v)
    get_settings.cache_clear()
    try:
        names = [name for name, _, _ in scheduler.build_jobs()]
    finally:
        get_settings.cache_clear()
    assert names == ["ce_sync", "inventory_sync", "burn_rate", "pricing_sync"]


class FakeTaggedCE:
    """Uso repartido por la etiqueta Project: dos proyectos y una parte sin etiqueta."""

    def __init__(self):
        self.filters = []

    def get_tags(self, **kw):
        assert kw["TagKey"] == "Project"
        return {"Tags": ["", "TMS", "OLO-ORDERS"]}

    def get_cost_and_usage(self, **kw):
        self.filters.append(kw["Filter"])
        m = lambda u: {"UnblendedCost": {"Amount": u}, "NetAmortizedCost": {"Amount": u},  # noqa: E731
                       "UsageQuantity": {"Amount": "1"}}
        if kw["GroupBy"][1]["Key"] == "RECORD_TYPE":
            return {"ResultsByTime": [{"TimePeriod": {"Start": "2026-12-01"}, "Groups": [
                {"Keys": ["Tax", "Tax"], "Metrics": m("1.00")}]}]}
        tag = kw["Filter"]["And"][1]["Tags"]
        amount = {"TMS": "5.00", "OLO-ORDERS": "3.00"}.get((tag.get("Values") or [None])[0], "2.00")
        return {"ResultsByTime": [{"TimePeriod": {"Start": "2026-12-01"}, "Groups": [
            {"Keys": ["Amazon Relational Database Service", "USE2-InstanceUsage:db.t4g.micro"], "Metrics": m(amount)}]}]}


def test_fetch_rows_allocates_usage_by_project_tag(pg):
    fake = FakeTaggedCE()
    rows = ce.fetch_rows(fake, ACCT, date(2026, 12, 1), date(2026, 12, 2), tag_key="Project")
    tag_filters = [f["And"][1]["Tags"] for f in fake.filters if "And" in f]
    assert tag_filters == [
        {"Key": "Project", "Values": ["TMS"], "MatchOptions": ["EQUALS"]},
        {"Key": "Project", "Values": ["OLO-ORDERS"], "MatchOptions": ["EQUALS"]},
        {"Key": "Project", "MatchOptions": ["ABSENT"]},
    ]
    assert {(r.project, r.unblended) for r in rows} == {
        ("TMS", Decimal("5.00")), ("OLO-ORDERS", Decimal("3.00")), (None, Decimal("2.00")), (None, Decimal("1.00"))}

    ce.upsert_account(pg, ACCT, "Sandbox", "sandbox")
    result = ce.load_rows(pg, ACCT, [date(2026, 12, 1)], rows, "Project")
    assert result["projects"] == ["OLO-ORDERS", "TMS"]
    got = pg.execute("""SELECT COALESCE(assigned_project, '-'), allocation_method, tags->>'Project', SUM(unblended_cost)
                        FROM cost_daily_facts GROUP BY 1, 2, 3 ORDER BY 1""").fetchall()
    assert got == [("-", "unallocated", None, Decimal("3.00")), ("OLO-ORDERS", "direct", "OLO-ORDERS", Decimal("3.00")),
                   ("TMS", "direct", "TMS", Decimal("5.00"))]


def test_cur_of_one_account_keeps_cost_explorer_rows_of_another(pg, pg_dsn):
    import psycopg

    from app.ingestion.cur_duckdb_etl import CurTotals, load_period

    other, period = "444455556666", date(2026, 12, 1)
    for acct in (ACCT, other):
        ce.upsert_account(pg, acct, acct, "sandbox")
        rows = ce.fetch_rows(FakeCE(), acct, date(2026, 12, 1), date(2026, 12, 10))
        ce.load_rows(pg, acct, [period], rows)
    cur_row = (date(2026, 12, 1), ACCT, "us-east-2", "AmazonRDS", "x", "op", None, "Usage", 1, "Hrs",
               Decimal("7"), Decimal("7"), "unallocated", None, "{}")
    with psycopg.connect(pg_dsn) as conn:
        result = load_period(conn, period, "a1", CurTotals(1, Decimal("7"), Decimal("7"), None), [cur_row])

    assert result["status"] == "reconciled"  # la otra cuenta no entra en la conciliación
    totals = "SELECT account_id, SUM(unblended_cost) FROM cost_daily_facts WHERE billing_period = '2026-12-01' GROUP BY 1"
    assert dict(pg.execute(totals).fetchall()) == {ACCT: Decimal("7"), other: Decimal("3.25")}
    # La cuenta sin CUR se sigue recargando; la del CUR queda protegida.
    rows = ce.fetch_rows(FakeCE(), other, date(2026, 12, 1), date(2026, 12, 10))
    assert ce.load_rows(pg, other, [period], rows)["periods"] == ["2026-12-01"]
    assert ce.load_rows(pg, ACCT, [period], rows)["periods"] == []


def test_burn_rate_uses_last_day_of_each_account(pg, pg_dsn):
    from sqlalchemy import create_engine

    from app.ingestion.live_sqs_worker import recompute_burn_rate

    for acct, day in ((ACCT, "2026-12-08"), ("444455556666", "2026-12-09")):
        ce.upsert_account(pg, acct, acct, "sandbox")
        pg.execute("""INSERT INTO cost_daily_facts (billing_period, usage_date, account_id, service_code, usage_type,
                      line_item_type, unblended_cost) VALUES ('2026-12-01', %s, %s, 'AmazonRDS', 'x', 'Usage', 24)""", (day, acct))
    engine = create_engine(pg_dsn.replace("postgresql://", "postgresql+psycopg://", 1))
    try:
        with engine.begin() as conn:
            assert recompute_burn_rate(conn)["current_hourly_usd"] == Decimal("2")
    finally:
        engine.dispose()


def test_scheduler_syncs_every_account_even_if_one_fails(monkeypatch):
    import pytest

    from app import aws_session, scheduler
    from app.config import get_settings

    monkeypatch.setenv("FINOPS_DIRECT_ACCOUNT_ROLE_ARNS", "arn:a, arn:b")
    monkeypatch.setattr(aws_session, "member_session", lambda arn: arn)
    get_settings.cache_clear()
    seen = []

    def fake_sync(session=None):
        seen.append(session)
        if session == "arn:a":
            raise ValueError("sin acceso")

    try:
        with pytest.raises(RuntimeError, match="arn:a"):
            scheduler._for_each_account("prueba", fake_sync)
    finally:
        get_settings.cache_clear()
    assert seen == [None, "arn:a", "arn:b"]
