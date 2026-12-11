"""RLS de Supabase: solo miembros leen; nadie del frontend escribe datos contables."""
import json

import psycopg
import pytest

A1 = "111111111111"


def as_user(conn, uid):
    conn.execute("SET ROLE authenticated")
    conn.execute("SELECT set_config('request.jwt.claims', %s, false)", (json.dumps({"sub": str(uid)}),))


@pytest.fixture
def seeded(pg):
    pg.execute("INSERT INTO aws_accounts (account_id, account_name, role_arn) VALUES (%s, 'prod', 'arn')", (A1,))
    pg.execute(
        """INSERT INTO cost_daily_facts (billing_period, usage_date, account_id, service_code, usage_type,
               line_item_type, unblended_cost, net_amortized_cost, allocation_method, assigned_project)
           VALUES ('2026-11-01', '2026-11-02', %s, 'AmazonEC2', 'Box', 'Usage', 10, 8, 'direct', 'alpha'),
                  ('2026-11-01', '2026-11-03', %s, 'AmazonS3', 'Storage', 'Usage', 2, 2, 'unallocated', NULL),
                  ('2026-10-01', '2026-10-05', %s, 'AmazonEC2', 'Box', 'Usage', 1, 1, 'direct', NULL)""",
        (A1, A1, A1),
    )
    pg.execute(
        """INSERT INTO live_hourly_burn_rate (snapshot_hour, account_id, service_code, estimated_hourly_usd)
           VALUES (date_trunc('hour', NOW()) - interval '1 hour', %s, 'AmazonEC2', 0.5),
                  (date_trunc('hour', NOW()), %s, 'AmazonEC2', 0.25),
                  (date_trunc('hour', NOW()), %s, 'AmazonRDS', 0.25)""",
        (A1, A1, A1),
    )


def test_member_reads_and_rpcs(pg_dsn, seeded, make_user):
    uid = make_user("viewer")
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        as_user(conn, uid)
        assert conn.execute("SELECT COUNT(*) FROM cost_daily_facts").fetchone()[0] == 3
        assert [r[0].isoformat() for r in conn.execute("SELECT * FROM cost_periods()")] == ["2026-11-01", "2026-10-01"]

        summary = conn.execute("SELECT cost_summary()").fetchone()[0]
        assert summary["billing_period"] == "2026-11-01"
        assert summary["total_unblended"] == 12 and summary["total_net_amortized"] == 10
        assert summary["unallocated_unblended"] == 2
        assert summary["by_service"][0]["service_code"] == "AmazonEC2"
        assert summary["by_account"][0]["account_name"] == "prod"
        assert {p["project"] for p in summary["by_project"]} == {"alpha", "(sin proyecto)"}

        assert conn.execute("SELECT cost_summary('2026-10-15')").fetchone()[0]["total_unblended"] == 1
        daily = conn.execute("SELECT * FROM cost_daily('2026-11-01', %s)", (A1,)).fetchall()
        assert [float(r[1]) for r in daily] == [10.0, 2.0]

        burn = conn.execute("SELECT live_burn_rate(24)").fetchone()[0]
        assert burn["current_hourly_usd"] == 0.5
        assert burn["projected_monthly_usd"] == 365
        assert len(burn["series"]) == 2


def test_non_member_sees_nothing(pg_dsn, seeded, make_user):
    uid = make_user(role=None)
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        as_user(conn, uid)
        assert conn.execute("SELECT COUNT(*) FROM cost_daily_facts").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM aws_accounts").fetchone()[0] == 0
        assert conn.execute("SELECT cost_summary()").fetchone()[0]["total_unblended"] == 0


def test_member_cannot_write_cost_data(pg_dsn, seeded, make_user):
    uid = make_user("admin")
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        as_user(conn, uid)
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(
                "INSERT INTO cost_daily_facts (billing_period, usage_date, account_id, service_code, usage_type, line_item_type) "
                "VALUES ('2026-11-01', '2026-11-01', %s, 'x', 'x', 'Usage')", (A1,)
            )
        # UPDATE/DELETE sin política no afectan filas
        assert conn.execute("DELETE FROM cost_daily_facts").rowcount == 0
        assert conn.execute("UPDATE bill_reconciliation SET status = 'reconciled'").rowcount == 0


def test_anon_has_no_access(pg_dsn, seeded):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("SET ROLE anon")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("SELECT * FROM cost_daily_facts")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("SELECT cost_summary()")


def test_scenario_delete_owner_or_admin(pg_dsn, pg, make_user):
    owner, other, admin = make_user("viewer"), make_user("viewer"), make_user("admin")
    sid = pg.execute(
        "INSERT INTO simulation_scenarios (name, created_by) VALUES ('s', %s) RETURNING id", (owner,)
    ).fetchone()[0]
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        as_user(conn, other)
        assert conn.execute("DELETE FROM simulation_scenarios WHERE id = %s", (sid,)).rowcount == 0
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("INSERT INTO simulation_scenarios (name) VALUES ('forged')")
        as_user(conn, admin)
        assert conn.execute("DELETE FROM simulation_scenarios WHERE id = %s", (sid,)).rowcount == 1


def test_cost_service_project_crosses_both_dimensions(pg_dsn, seeded, make_user):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("""INSERT INTO cost_daily_facts (billing_period, usage_date, account_id, service_code, usage_type,
                            line_item_type, unblended_cost, net_amortized_cost, allocation_method, assigned_project)
                        VALUES ('2026-11-01', '2026-11-04', %s, 'AmazonEC2', 'Box', 'Usage', 5, 5, 'direct', 'beta'),
                               ('2026-11-01', '2026-11-05', %s, 'AmazonEC2', 'Box', 'Usage', 1, 1, 'direct', 'alpha')""",
                     (A1, A1))
    member, outsider = make_user("viewer"), make_user(role=None)
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        as_user(conn, member)
        rows = [(s, p, float(u), float(n)) for s, p, u, n in conn.execute("SELECT * FROM cost_service_project()")]
        assert rows == [("AmazonEC2", "alpha", 11.0, 9.0), ("AmazonEC2", "beta", 5.0, 5.0),
                        ("AmazonS3", "(sin proyecto)", 2.0, 2.0)]
        assert [r[1] for r in conn.execute("SELECT * FROM cost_service_project('2026-10-01')")] == ["(sin proyecto)"]
        # La suma del cruce cuadra con el total del resumen.
        assert sum(r[2] for r in rows) == conn.execute("SELECT cost_summary()").fetchone()[0]["total_unblended"]
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        as_user(conn, outsider)
        assert conn.execute("SELECT COUNT(*) FROM cost_service_project()").fetchone()[0] == 0
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("SET ROLE anon")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("SELECT * FROM cost_service_project()")
