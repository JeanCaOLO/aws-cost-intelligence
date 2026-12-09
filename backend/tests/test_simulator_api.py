import time

import jwt
import pytest
from fastapi.testclient import TestClient

SECRET = "test-secret-with-at-least-32-characters!!"
SUPABASE_URL = "http://supabase.test"


@pytest.fixture
def client(pg_dsn, monkeypatch):
    from app import auth, config, db

    monkeypatch.setenv("FINOPS_DATABASE_URL", pg_dsn.replace("postgresql://", "postgresql+psycopg://", 1))
    monkeypatch.setenv("FINOPS_SUPABASE_URL", SUPABASE_URL)
    monkeypatch.setenv("FINOPS_SUPABASE_JWT_SECRET", SECRET)
    for cached in (config.get_settings, db.get_engine, auth._jwks_client):
        cached.cache_clear()
    from app.main import app

    yield TestClient(app)
    for cached in (config.get_settings, db.get_engine):
        cached.cache_clear()


def token(uid, **overrides):
    claims = {
        "sub": str(uid), "aud": "authenticated", "iss": f"{SUPABASE_URL}/auth/v1",
        "exp": int(time.time()) + 300, "email": "u@example.com", "role": "authenticated",
    }
    claims.update(overrides)
    return {"Authorization": "Bearer " + jwt.encode(claims, SECRET, algorithm="HS256")}


BODY = {
    "target_region": "us-east-1",
    "discount_profile": {"savings_plan_pct": 0, "edp_pct": 10, "free_tier": False},
    "items": [
        {"service_code": "AmazonRDS", "component_name": "db", "inputs": {"acu_avg": 1, "storage_gb": 20}},
        {"service_code": "AmazonS3", "component_name": "bucket",
         "inputs": {"storage_standard_gb": 1000, "put_requests": 0, "get_requests": 0}},
    ],
}


def test_health(client, pg):
    assert client.get("/api/v1/health").json() == {"status": "ok", "database": "ok"}


def test_requires_token_and_membership(client, pg, make_user):
    assert client.get("/api/v1/simulator/services").status_code == 401
    outsider = make_user(role=None)
    assert client.get("/api/v1/simulator/services", headers=token(outsider)).status_code == 403
    member = make_user()
    assert client.get("/api/v1/simulator/services", headers=token(member, aud="anon")).status_code == 401
    assert client.get("/api/v1/simulator/services", headers=token(member, exp=int(time.time()) - 10)).status_code == 401
    bad_sig = {"Authorization": "Bearer " + jwt.encode({"sub": str(member)}, "x" * 40, algorithm="HS256")}
    assert client.get("/api/v1/simulator/services", headers=bad_sig).status_code == 401
    assert len(client.get("/api/v1/simulator/services", headers=token(member)).json()) == 5


def test_estimate_uses_catalog_price_when_cached(client, pg, make_user):
    pg.execute(
        """INSERT INTO pricing_catalog_cache (sku, rate_code, service_code, region, product_family, usage_type,
               attributes, unit, price_per_unit_usd, effective_date)
           VALUES ('SKU1', 'SKU1.JRTCKXETXF.6YS6EN2CT7', 'AmazonS3', 'us-east-1', 'Storage', 'TimedStorage-ByteHrs',
                   '{"volumeType": "Standard", "storageClass": "General Purpose"}', 'GB-Mo', 0.021, '2026-11-01')"""
    )
    member = make_user()
    resp = client.post("/api/v1/simulator/estimate", json=BODY, headers=token(member))
    assert resp.status_code == 200, resp.text
    data = resp.json()
    s3 = data["items"][1]
    assert s3["monthly_cost_usd"] == 21.0
    price = next(p for p in s3["formula_trace"]["prices"] if p["key"] == "s3.storage_gb_month:STANDARD")
    assert price["source"] == "pricing_catalog_cache" and price["rate_code"] == "SKU1.JRTCKXETXF.6YS6EN2CT7"
    assert data["subtotal_monthly_usd"] == 111.6 and data["edp_discount_usd"] == 11.16
    assert data["total_monthly_usd"] == 100.44


def test_estimate_validation_error_is_422(client, pg, make_user):
    member = make_user()
    body = {**BODY, "items": [{"service_code": "AmazonEC2", "inputs": {"instance_type": "nope"}}]}
    resp = client.post("/api/v1/simulator/estimate", json=body, headers=token(member))
    assert resp.status_code == 422 and "debe ser uno de" in resp.json()["detail"]


def test_create_scenario_persists_server_side_totals(client, pg, make_user):
    member = make_user()
    resp = client.post(
        "/api/v1/simulator/scenarios",
        json={**BODY, "name": "Plataforma 10k usuarios", "business_drivers": {"users": 10000}},
        headers=token(member),
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    assert data["total_monthly_usd"] == 102.24 and len(data["items"]) == 2
    row = pg.execute(
        "SELECT total_monthly_usd, created_by, business_drivers FROM simulation_scenarios WHERE id = %s", (data["id"],)
    ).fetchone()
    assert float(row[0]) == 102.24 and row[1] == member and row[2] == {"users": 10000}
    trace = pg.execute(
        "SELECT formula_trace FROM simulation_items WHERE scenario_id = %s AND service_code = 'AmazonRDS'", (data["id"],)
    ).fetchone()[0]
    assert trace["steps"][-1]["label"] == "Total"
