"""Sincronización semanal de tarifas desde la AWS Price List Bulk API (blueprint §7).

Descarga el offer file público por servicio y región:
    https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/{serviceCode}/current/{region}/index.json
y hace upsert de las tarifas OnDemand en ``pricing_catalog_cache`` (una fila por rate_code, con los
atributos del producto en JSONB para que el simulador filtre por instanceType, volumeApiName, etc.).

Los offer files de EC2 pesan varios GB: se procesan en streaming con ``ijson`` si está instalado;
si no, se cargan completos en memoria (válido para servicios pequeños).

Uso:
    python -m app.ingestion.pricing_bulk_sync                       # servicios/regiones de la config
    python -m app.ingestion.pricing_bulk_sync --service AWSLambda --region us-east-1
"""
from __future__ import annotations

import argparse
import json
import logging
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any

import httpx
import psycopg

from app.config import get_settings

log = logging.getLogger(__name__)

OFFER_URL = "https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/{service}/current/{region}/index.json"


@dataclass(frozen=True)
class PriceRow:
    sku: str
    rate_code: str
    service_code: str
    region: str
    product_family: str | None
    usage_type: str | None
    attributes: dict[str, Any]
    unit: str
    begin_range: Decimal
    end_range: Decimal | None
    price_per_unit_usd: Decimal
    effective_date: date


def _parse_range(value: str | None) -> Decimal | None:
    if value is None or value == "Inf":
        return None
    return Decimal(value)


def parse_offer(offer: dict[str, Any], service_code: str, region: str) -> Iterator[PriceRow]:
    """Convierte un offer file (ya decodificado) en filas OnDemand en USD."""
    products: dict[str, dict[str, Any]] = offer.get("products", {})
    on_demand: dict[str, dict[str, Any]] = offer.get("terms", {}).get("OnDemand", {})
    for sku, terms in on_demand.items():
        product = products.get(sku)
        if product is None:
            continue
        attrs = product.get("attributes", {})
        for term in terms.values():
            effective = datetime.fromisoformat(term["effectiveDate"].replace("Z", "+00:00")).date()
            for rate_code, dim in term.get("priceDimensions", {}).items():
                usd = dim.get("pricePerUnit", {}).get("USD")
                if usd is None:
                    continue
                yield PriceRow(
                    sku=sku,
                    rate_code=rate_code,
                    service_code=service_code,
                    region=region,
                    product_family=product.get("productFamily"),
                    usage_type=attrs.get("usagetype"),
                    attributes=attrs,
                    unit=dim.get("unit", ""),
                    begin_range=_parse_range(dim.get("beginRange")) or Decimal(0),
                    end_range=_parse_range(dim.get("endRange")),
                    price_per_unit_usd=Decimal(usd),
                    effective_date=effective,
                )


def fetch_offer(service_code: str, region: str, client: httpx.Client) -> dict[str, Any]:
    url = OFFER_URL.format(service=service_code, region=region)
    log.info("Descargando %s", url)
    try:
        import ijson  # type: ignore[import-not-found]
    except ImportError:
        resp = client.get(url, timeout=300)
        resp.raise_for_status()
        return resp.json()

    # Streaming: solo conserva products y terms.OnDemand (descarta Reserved, el bloque más pesado).
    products: dict[str, Any] = {}
    on_demand: dict[str, Any] = {}
    with client.stream("GET", url, timeout=None) as resp:
        resp.raise_for_status()
        for key, value in ijson.kvitems(_IterStream(resp.iter_bytes()), "products"):
            products[key] = value
    with client.stream("GET", url, timeout=None) as resp:
        resp.raise_for_status()
        for key, value in ijson.kvitems(_IterStream(resp.iter_bytes()), "terms.OnDemand"):
            on_demand[key] = value
    return {"products": products, "terms": {"OnDemand": on_demand}}


class _IterStream:
    """Adaptador mínimo de un iterador de bytes a objeto tipo archivo para ijson."""

    def __init__(self, chunks: Iterable[bytes]) -> None:
        self._it = iter(chunks)
        self._buf = b""

    def read(self, size: int = -1) -> bytes:
        while size < 0 or len(self._buf) < size:
            try:
                self._buf += next(self._it)
            except StopIteration:
                break
        if size < 0:
            out, self._buf = self._buf, b""
        else:
            out, self._buf = self._buf[:size], self._buf[size:]
        return out


UPSERT_SQL = """
    INSERT INTO pricing_catalog_cache (
        sku, rate_code, service_code, region, product_family, usage_type, attributes,
        unit, begin_range, end_range, price_per_unit_usd, effective_date, synced_at
    ) VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s, %s, %s, %s, NOW())
    ON CONFLICT (rate_code) DO UPDATE SET
        sku = EXCLUDED.sku,
        service_code = EXCLUDED.service_code,
        region = EXCLUDED.region,
        product_family = EXCLUDED.product_family,
        usage_type = EXCLUDED.usage_type,
        attributes = EXCLUDED.attributes,
        unit = EXCLUDED.unit,
        begin_range = EXCLUDED.begin_range,
        end_range = EXCLUDED.end_range,
        price_per_unit_usd = EXCLUDED.price_per_unit_usd,
        effective_date = EXCLUDED.effective_date,
        synced_at = NOW()
"""


def upsert_prices(pg: psycopg.Connection, rows: Iterable[PriceRow], batch_size: int = 5000) -> int:
    total = 0
    batch: list[tuple] = []
    with pg.transaction(), pg.cursor() as cur:
        for r in rows:
            batch.append((
                r.sku, r.rate_code, r.service_code, r.region, r.product_family, r.usage_type,
                json.dumps(r.attributes), r.unit, r.begin_range, r.end_range, r.price_per_unit_usd, r.effective_date,
            ))
            if len(batch) >= batch_size:
                cur.executemany(UPSERT_SQL, batch)
                total += len(batch)
                batch.clear()
        if batch:
            cur.executemany(UPSERT_SQL, batch)
            total += len(batch)
    return total


def sync(services: list[str], regions: list[str], pg_dsn: str | None = None) -> dict[str, int]:
    results: dict[str, int] = {}
    with httpx.Client(follow_redirects=True) as client, psycopg.connect(pg_dsn or get_settings().psycopg_dsn) as pg:
        for service in services:
            for region in regions:
                offer = fetch_offer(service, region, client)
                count = upsert_prices(pg, parse_offer(offer, service, region))
                results[f"{service}/{region}"] = count
                log.info("%s/%s: %d tarifas", service, region, count)
    return results


def main() -> None:
    settings = get_settings()
    parser = argparse.ArgumentParser(description="Sincroniza AWS Price List Bulk API -> pricing_catalog_cache")
    parser.add_argument("--service", action="append", help="serviceCode (repetible)")
    parser.add_argument("--region", action="append", help="Región (repetible)")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    services = args.service or [s.strip() for s in settings.pricing_services.split(",") if s.strip()]
    regions = args.region or [r.strip() for r in settings.pricing_regions.split(",") if r.strip()]
    print(json.dumps(sync(services, regions), indent=2))


if __name__ == "__main__":
    main()
