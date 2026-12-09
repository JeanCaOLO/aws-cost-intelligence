"""Resolución de tarifas para el simulador.

Orden de resolución:
1. ``pricing_catalog_cache`` (sincronizado desde la AWS Price List Bulk API).
2. Tarifas de referencia públicas on-demand de ``us-east-1`` (``REFERENCE_PRICES``), marcadas en la
   traza con ``source="reference_default"`` para que nunca se confundan con la tarifa oficial cacheada.

Las claves de precio son estables (p. ej. ``lambda.request``, ``ec2.instance_hour:t4g.medium``)
y cada una sabe cómo buscarse en el catálogo mediante ``CATALOG_LOOKUPS``.
"""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from decimal import Decimal
from typing import Protocol

from app.simulator.types import PriceQuote


class PriceNotFound(LookupError):
    pass


class PriceBook(Protocol):
    def get(self, key: str, region: str) -> PriceQuote: ...


# --------------------------------------------------------------------------------------
# Tarifas de referencia (on-demand, us-east-1, Linux/PostgreSQL). Se usan solo como respaldo
# mientras pricing_catalog_cache no tenga la tarifa; la traza lo indica explícitamente.
# --------------------------------------------------------------------------------------
REFERENCE_PRICES: dict[str, tuple[str, str]] = {
    # AWS Lambda
    "lambda.request": ("0.0000002", "Request"),
    "lambda.gb_second:x86_64": ("0.0000166667", "GB-Second"),
    "lambda.gb_second:arm64": ("0.0000133334", "GB-Second"),
    # Amazon EC2 (Linux, shared tenancy)
    "ec2.instance_hour:t4g.small": ("0.0168", "Hrs"),
    "ec2.instance_hour:t4g.medium": ("0.0336", "Hrs"),
    "ec2.instance_hour:t4g.large": ("0.0672", "Hrs"),
    "ec2.instance_hour:t3.medium": ("0.0416", "Hrs"),
    "ec2.instance_hour:t3.large": ("0.0832", "Hrs"),
    "ec2.instance_hour:m7g.large": ("0.0816", "Hrs"),
    "ec2.instance_hour:m7g.xlarge": ("0.1632", "Hrs"),
    "ec2.instance_hour:m6i.large": ("0.096", "Hrs"),
    "ec2.instance_hour:m6i.xlarge": ("0.192", "Hrs"),
    "ec2.instance_hour:c7g.large": ("0.0725", "Hrs"),
    "ec2.instance_hour:c7g.xlarge": ("0.145", "Hrs"),
    "ec2.instance_hour:r7g.large": ("0.1071", "Hrs"),
    "ec2.instance_hour:r7g.xlarge": ("0.2142", "Hrs"),
    "ebs.gb_month:gp3": ("0.08", "GB-Mo"),
    "ebs.gb_month:gp2": ("0.10", "GB-Mo"),
    "ebs.gb_month:io2": ("0.125", "GB-Mo"),
    "ebs.iops_month:gp3": ("0.005", "IOPS-Mo"),
    "ec2.public_ipv4_hour": ("0.005", "Hrs"),
    # Amazon RDS / Aurora (PostgreSQL)
    "rds.instance_hour:db.t4g.medium": ("0.065", "Hrs"),
    "rds.instance_hour:db.t4g.large": ("0.129", "Hrs"),
    "rds.instance_hour:db.m7g.large": ("0.168", "Hrs"),
    "rds.instance_hour:db.r7g.large": ("0.239", "Hrs"),
    "aurora.instance_hour:db.t4g.medium": ("0.073", "Hrs"),
    "aurora.instance_hour:db.r7g.large": ("0.276", "Hrs"),
    "aurora.instance_hour:db.r6g.large": ("0.26", "Hrs"),
    "aurora.acu_hour": ("0.12", "ACU-Hr"),
    "aurora.storage_gb_month": ("0.10", "GB-Mo"),
    "aurora.io_million": ("0.20", "1M IOs"),
    "aurora.backup_gb_month": ("0.021", "GB-Mo"),
    "rds.storage_gb_month:gp3": ("0.115", "GB-Mo"),
    "rds.storage_gb_month:gp2": ("0.115", "GB-Mo"),
    "rds.io_million": ("0", "1M IOs"),
    "rds.backup_gb_month": ("0.095", "GB-Mo"),
    # Amazon S3
    "s3.storage_gb_month:STANDARD": ("0.023", "GB-Mo"),
    "s3.storage_gb_month:STANDARD_IA": ("0.0125", "GB-Mo"),
    "s3.storage_gb_month:GLACIER_IR": ("0.004", "GB-Mo"),
    "s3.storage_gb_month:DEEP_ARCHIVE": ("0.00099", "GB-Mo"),
    "s3.put_per_1000": ("0.005", "1K Requests"),
    "s3.get_per_1000": ("0.0004", "1K Requests"),
    # Networking
    "vpc.nat_hour": ("0.045", "Hrs"),
    "vpc.nat_gb": ("0.045", "GB"),
    "transfer.cross_az_gb": ("0.01", "GB"),
    # Egress a internet escalonado (GB/mes). Primer tramo de 100 GB gratuito a nivel de cuenta.
    "transfer.egress_tier:0-100": ("0", "GB"),
    "transfer.egress_tier:100-10240": ("0.09", "GB"),
    "transfer.egress_tier:10240-51200": ("0.085", "GB"),
    "transfer.egress_tier:51200-153600": ("0.07", "GB"),
    "transfer.egress_tier:153600-inf": ("0.05", "GB"),
}

# Free tier mensual permanente de Lambda (aplica si discount_profile.free_tier).
LAMBDA_FREE_REQUESTS = Decimal("1000000")
LAMBDA_FREE_GB_SECONDS = Decimal("400000")

# Tramos de egress (límites en GB) en el orden en que se consumen.
EGRESS_TIERS: list[tuple[Decimal, Decimal | None, str]] = [
    (Decimal(0), Decimal(100), "transfer.egress_tier:0-100"),
    (Decimal(100), Decimal(10240), "transfer.egress_tier:100-10240"),
    (Decimal(10240), Decimal(51200), "transfer.egress_tier:10240-51200"),
    (Decimal(51200), Decimal(153600), "transfer.egress_tier:51200-153600"),
    (Decimal(153600), None, "transfer.egress_tier:153600-inf"),
]


class ReferencePriceBook:
    """Precios de referencia embebidos (sin base de datos)."""

    def get(self, key: str, region: str) -> PriceQuote:
        if key not in REFERENCE_PRICES:
            raise PriceNotFound(f"No hay tarifa de referencia para '{key}'")
        price, unit = REFERENCE_PRICES[key]
        return PriceQuote(key=key, price=Decimal(price), unit=unit, source="reference_default")


# --------------------------------------------------------------------------------------
# Búsqueda en pricing_catalog_cache
# --------------------------------------------------------------------------------------
@dataclass(frozen=True)
class CatalogLookup:
    """Filtro sobre pricing_catalog_cache: servicio + atributos JSONB exactos + patrón de usagetype."""

    service_code: str
    attributes: dict[str, str]
    usage_type_like: str | None = None
    begin_range: Decimal | None = None


def _catalog_lookup(key: str) -> CatalogLookup | None:
    family, _, variant = key.partition(":")
    builders: dict[str, Callable[[str], CatalogLookup]] = {
        "lambda.request": lambda v: CatalogLookup("AWSLambda", {"group": "AWS-Lambda-Requests"}),
        "lambda.gb_second": lambda v: CatalogLookup(
            "AWSLambda",
            {"group": "AWS-Lambda-Duration-ARM" if v == "arm64" else "AWS-Lambda-Duration"},
            begin_range=Decimal(0),
        ),
        "ec2.instance_hour": lambda v: CatalogLookup(
            "AmazonEC2",
            {
                "instanceType": v,
                "operatingSystem": "Linux",
                "tenancy": "Shared",
                "preInstalledSw": "NA",
                "capacitystatus": "Used",
            },
        ),
        "ebs.gb_month": lambda v: CatalogLookup("AmazonEC2", {"volumeApiName": v}, usage_type_like="%VolumeUsage%"),
        "ebs.iops_month": lambda v: CatalogLookup("AmazonEC2", {"volumeApiName": v}, usage_type_like="%IOPS%"),
        "ec2.public_ipv4_hour": lambda v: CatalogLookup("AmazonVPC", {}, usage_type_like="%PublicIPv4:InUseAddress%"),
        "rds.instance_hour": lambda v: CatalogLookup(
            "AmazonRDS", {"instanceType": v, "databaseEngine": "PostgreSQL", "deploymentOption": "Single-AZ"}
        ),
        "aurora.instance_hour": lambda v: CatalogLookup(
            "AmazonRDS", {"instanceType": v, "databaseEngine": "Aurora PostgreSQL"}, usage_type_like="%InstanceUsage%"
        ),
        "aurora.acu_hour": lambda v: CatalogLookup(
            "AmazonRDS", {"databaseEngine": "Aurora PostgreSQL"}, usage_type_like="%Aurora:ServerlessV2Usage%"
        ),
        "aurora.storage_gb_month": lambda v: CatalogLookup(
            "AmazonRDS", {"databaseEngine": "Aurora PostgreSQL"}, usage_type_like="%Aurora:StorageUsage%"
        ),
        "aurora.io_million": lambda v: CatalogLookup(
            "AmazonRDS", {"databaseEngine": "Aurora PostgreSQL"}, usage_type_like="%Aurora:StorageIOUsage%"
        ),
        "s3.storage_gb_month": lambda v: CatalogLookup(
            "AmazonS3",
            {"volumeType": {
                "STANDARD": "Standard",
                "STANDARD_IA": "Standard - Infrequent Access",
                "GLACIER_IR": "Glacier Instant Retrieval",
                "DEEP_ARCHIVE": "Glacier Deep Archive",
            }.get(v, v)},
            begin_range=Decimal(0),
        ),
        "s3.put_per_1000": lambda v: CatalogLookup("AmazonS3", {"group": "S3-API-Tier1"}),
        "s3.get_per_1000": lambda v: CatalogLookup("AmazonS3", {"group": "S3-API-Tier2"}),
        "vpc.nat_hour": lambda v: CatalogLookup("AmazonEC2", {"group": "NGW:NatGateway"}, usage_type_like="%NatGateway-Hours%"),
        "vpc.nat_gb": lambda v: CatalogLookup("AmazonEC2", {"group": "NGW:NatGateway"}, usage_type_like="%NatGateway-Bytes%"),
    }
    builder = builders.get(family)
    return builder(variant) if builder else None


# Unidades del catálogo cuyo precio debe escalarse a la unidad que usa la fórmula.
_UNIT_SCALE = {
    "s3.put_per_1000": Decimal(1000),
    "s3.get_per_1000": Decimal(1000),
    "aurora.io_million": Decimal(1_000_000),
}


class CatalogPriceBook:
    """Resuelve tarifas desde pricing_catalog_cache con respaldo en tarifas de referencia."""

    def __init__(self, connection, fallback: PriceBook | None = None) -> None:
        self._conn = connection  # conexión SQLAlchemy (Connection o Session)
        self._fallback = fallback or ReferencePriceBook()
        self._cache: dict[tuple[str, str], PriceQuote] = {}

    def get(self, key: str, region: str) -> PriceQuote:
        cache_key = (key, region)
        if cache_key not in self._cache:
            self._cache[cache_key] = self._resolve(key, region)
        return self._cache[cache_key]

    def _resolve(self, key: str, region: str) -> PriceQuote:
        lookup = _catalog_lookup(key)
        if lookup is not None:
            row = self._query(lookup, region)
            if row is not None:
                price = Decimal(row.price_per_unit_usd) * _UNIT_SCALE.get(key, Decimal(1))
                return PriceQuote(key=key, price=price, unit=row.unit, source="pricing_catalog_cache", rate_code=row.rate_code)
        return self._fallback.get(key, region)

    def _query(self, lookup: CatalogLookup, region: str):
        from sqlalchemy import text

        clauses = ["service_code = :service_code", "region = :region", "price_per_unit_usd > 0"]
        params: dict[str, object] = {"service_code": lookup.service_code, "region": region}
        if lookup.attributes:
            clauses.append("attributes @> CAST(:attrs AS jsonb)")
            import json

            params["attrs"] = json.dumps(lookup.attributes)
        if lookup.usage_type_like:
            clauses.append("usage_type LIKE :usage_type")
            params["usage_type"] = lookup.usage_type_like
        if lookup.begin_range is not None:
            clauses.append("begin_range = :begin_range")
            params["begin_range"] = lookup.begin_range
        sql = text(
            "SELECT rate_code, unit, price_per_unit_usd FROM pricing_catalog_cache WHERE "
            + " AND ".join(clauses)
            + " ORDER BY effective_date DESC, price_per_unit_usd ASC LIMIT 1"
        )
        return self._conn.execute(sql, params).first()
