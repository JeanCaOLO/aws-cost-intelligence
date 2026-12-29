"""Fixtures de integración: PostgreSQL 16 embebido (pgserver) con un stub mínimo de Supabase
(roles anon/authenticated/service_role, esquema auth con users y auth.uid()) y las migraciones
reales de supabase/migrations aplicadas en orden."""
from __future__ import annotations

import tempfile
import uuid
from pathlib import Path

import psycopg
import pytest

MIGRATIONS_DIR = Path(__file__).resolve().parents[2] / "supabase" / "migrations"

SUPABASE_STUB = """
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id UUID PRIMARY KEY, email TEXT, encrypted_password TEXT);
CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$
    SELECT COALESCE(
        NULLIF(current_setting('request.jwt.claim.sub', true), ''),
        NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
    )::uuid
$$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
"""

TRUNCATE_SQL = """
TRUNCATE public.simulation_items, public.simulation_scenarios, public.pricing_catalog_cache,
    public.live_hourly_burn_rate, public.live_resource_events, public.bill_reconciliation,
    public.cost_daily_facts, public.resources_inventory, public.aws_accounts, public.finops_members,
    auth.users CASCADE;
"""


@pytest.fixture(scope="session")
def pg_dsn() -> str:
    pgserver = pytest.importorskip("pgserver", reason="pgserver no instalado (requirements-dev.txt)")
    server = pgserver.get_server(tempfile.mkdtemp(prefix="finops-pg-"), cleanup_mode="delete")
    dsn = server.get_uri()
    with psycopg.connect(dsn, autocommit=True) as conn:
        conn.execute(SUPABASE_STUB)
        for migration in sorted(MIGRATIONS_DIR.glob("*.sql")):
            conn.execute(migration.read_text(encoding="utf-8"))
    yield dsn
    server.cleanup()


@pytest.fixture
def pg(pg_dsn):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute(TRUNCATE_SQL)
        yield conn


@pytest.fixture
def make_user(pg):
    def _make(role: str | None = "viewer", accounts: list[str] | None = None) -> uuid.UUID:
        """viewer: con acceso a las cuentas dadas (por defecto, todas las que existan en ese momento)."""
        uid = uuid.uuid4()
        pg.execute("INSERT INTO auth.users (id, email) VALUES (%s, %s)", (uid, f"{uid.hex[:8]}@example.com"))
        if role:
            pg.execute("INSERT INTO public.finops_members (user_id, role) VALUES (%s, %s)", (uid, role))
        if role == "viewer":
            pg.execute("""INSERT INTO public.finops_member_accounts (user_id, account_id)
                          SELECT %s, account_id FROM public.aws_accounts WHERE %s::text[] IS NULL OR account_id = ANY(%s)""",
                       (uid, accounts, accounts))
        return uid

    return _make
