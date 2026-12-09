from decimal import Decimal

import psycopg

from app.ingestion.org_inventory_sync import to_account_rows
from app.ingestion.pricing_bulk_sync import parse_offer, upsert_prices
from app.simulator.pricing import CatalogPriceBook

# Extracto con la forma real de un offer file de la Price List Bulk API (AWSLambda, us-east-1)
OFFER = {
    "products": {
        "REQ": {"sku": "REQ", "productFamily": "Serverless",
                "attributes": {"group": "AWS-Lambda-Requests", "usagetype": "Request", "regionCode": "us-east-1"}},
        "ARM": {"sku": "ARM", "productFamily": "Serverless",
                "attributes": {"group": "AWS-Lambda-Duration-ARM", "usagetype": "Lambda-GB-Second-ARM"}},
    },
    "terms": {
        "OnDemand": {
            "REQ": {"REQ.JRTCKXETXF": {"effectiveDate": "2026-11-01T00:00:00Z", "priceDimensions": {
                "REQ.JRTCKXETXF.6YS6EN2CT7": {"unit": "Requests", "beginRange": "0", "endRange": "Inf",
                                              "pricePerUnit": {"USD": "0.0000002000"}}}}},
            "ARM": {"ARM.JRTCKXETXF": {"effectiveDate": "2026-11-01T00:00:00Z", "priceDimensions": {
                "ARM.JRTCKXETXF.T1": {"unit": "Lambda-GB-Second", "beginRange": "0", "endRange": "7500000000",
                                      "pricePerUnit": {"USD": "0.0000133334"}},
                "ARM.JRTCKXETXF.T2": {"unit": "Lambda-GB-Second", "beginRange": "7500000000", "endRange": "Inf",
                                      "pricePerUnit": {"USD": "0.0000120001"}}}}},
            "ORPHAN": {"ORPHAN.X": {"effectiveDate": "2026-11-01T00:00:00Z", "priceDimensions": {}}},
        }
    },
}


def test_parse_offer_extracts_tiers():
    rows = list(parse_offer(OFFER, "AWSLambda", "us-east-1"))
    assert len(rows) == 3
    t2 = next(r for r in rows if r.rate_code.endswith("T2"))
    assert t2.begin_range == Decimal("7500000000") and t2.end_range is None
    assert t2.usage_type == "Lambda-GB-Second-ARM"


def test_upsert_and_catalog_lookup(pg, pg_dsn):
    with psycopg.connect(pg_dsn) as conn:
        assert upsert_prices(conn, parse_offer(OFFER, "AWSLambda", "us-east-1")) == 3
        # Re-sincronizar es idempotente (upsert por rate_code)
        assert upsert_prices(conn, parse_offer(OFFER, "AWSLambda", "us-east-1")) == 3
    assert pg.execute("SELECT COUNT(*) FROM pricing_catalog_cache").fetchone()[0] == 3

    from sqlalchemy import create_engine

    engine = create_engine(pg_dsn.replace("postgresql://", "postgresql+psycopg://", 1))
    with engine.connect() as conn:
        book = CatalogPriceBook(conn)
        quote = book.get("lambda.gb_second:arm64", "us-east-1")
        assert quote.source == "pricing_catalog_cache" and quote.price == Decimal("0.0000133334")
        assert quote.rate_code == "ARM.JRTCKXETXF.T1"  # primer tramo
        assert book.get("lambda.request", "us-east-1").source == "pricing_catalog_cache"
        # Sin tarifa cacheada (x86) cae a la referencia y lo declara
        assert book.get("lambda.gb_second:x86_64", "us-east-1").source == "reference_default"
    engine.dispose()


def test_to_account_rows():
    rows = to_account_rows(
        [{"Id": "123456789012", "Name": "prod", "Email": "a@b.c", "State": "ACTIVE"},
         {"Id": "210987654321", "Name": "old", "Status": "SUSPENDED"}],
        {"123456789012": {"environment": "prod", "business-unit": "logistica"}},
        "FinOpsCostIntelligenceReadOnlyRole",
    )
    assert rows[0]["role_arn"] == "arn:aws:iam::123456789012:role/FinOpsCostIntelligenceReadOnlyRole"
    assert rows[0]["environment"] == "prod" and rows[0]["business_unit"] == "logistica" and rows[0]["is_active"]
    assert rows[1]["is_active"] is False and rows[1]["environment"] is None
