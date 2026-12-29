from decimal import Decimal

import pytest

from app.simulator.engine import CALCULATORS, SimulationError, describe_services, estimate
from app.simulator.pricing import ReferencePriceBook
from app.simulator.types import PriceQuote

BOOK = ReferencePriceBook()
NO_DISCOUNT = {"savings_plan_pct": 0, "edp_pct": 0, "free_tier": False}


def run_one(service_code, inputs, discount=None):
    est = estimate(
        [{"service_code": service_code, "component_name": "c", "inputs": inputs}],
        "us-east-1",
        discount or NO_DISCOUNT,
        BOOK,
    )
    return est, est.items[0]


def test_lambda_without_free_tier():
    # 10M req · 0.0000002 = 2.00 ; 10M · 0.5 GB · 0.2 s = 1,000,000 GB-s · 0.0000133334 = 13.3334
    _, item = run_one(
        "AWSLambda", {"requests_per_month": 10_000_000, "avg_duration_ms": 200, "memory_mb": 512, "architecture": "arm64"}
    )
    assert item.monthly_cost_usd == Decimal("15.3334")


def test_lambda_free_tier_and_savings_plan():
    # (9M·0.0000002 + 600k·0.0000133334)·0.8 = (1.8 + 8.00004)·0.8 = 7.840032
    _, item = run_one(
        "AWSLambda",
        {"requests_per_month": 10_000_000, "avg_duration_ms": 200, "memory_mb": 512, "architecture": "arm64"},
        {"savings_plan_pct": 20, "edp_pct": 0, "free_tier": True},
    )
    assert item.monthly_cost_usd == Decimal("7.840032")


def test_ec2_gp3_extra_iops_and_ipv4():
    # 2·730·0.0336 = 49.056 ; 2·40·0.08 = 6.4 ; 2·1000·0.005 = 10 ; 1·730·0.005 = 3.65
    _, item = run_one(
        "AmazonEC2",
        {
            "instance_type": "t4g.medium",
            "instance_count": 2,
            "ebs_gb_per_instance": 40,
            "ebs_iops_per_instance": 4000,
            "public_ipv4_count": 1,
        },
    )
    assert item.monthly_cost_usd == Decimal("69.106")
    assert {p.key for p in item.prices} == {
        "ec2.instance_hour:t4g.medium",
        "ebs.gb_month:gp3",
        "ebs.iops_month:gp3",
        "ec2.public_ipv4_hour",
    }


def test_blueprint_host_cost_is_in_documented_range():
    """El propio host del blueprint (t4g.medium + 40 GB gp3) debe quedar en ~$24.50 + EBS."""
    _, item = run_one("AmazonEC2", {"instance_type": "t4g.medium", "instance_count": 1, "ebs_gb_per_instance": 40})
    assert item.monthly_cost_usd == Decimal("27.728")  # 24.528 cómputo + 3.20 EBS


def test_aurora_serverless_v2():
    # 1·730·0.12 = 87.6 ; 20·0.10 = 2 ; 5·0.20 = 1
    _, item = run_one("AmazonRDS", {"deployment": "aurora_serverless_v2", "acu_avg": 1, "storage_gb": 20})
    assert item.monthly_cost_usd == Decimal("90.6")


def test_aurora_serverless_v2_rejects_acu_below_minimum():
    with pytest.raises(SimulationError, match="0.5 ACU"):
        run_one("AmazonRDS", {"deployment": "aurora_serverless_v2", "acu_avg": 0.25})


def test_rds_provisioned_with_backup_excess():
    # 2·730·0.065 = 94.9 ; 100·0.115 = 11.5 ; IO 0 ; (150-100)·0.095 = 4.75
    _, item = run_one(
        "AmazonRDS",
        {
            "deployment": "rds_provisioned",
            "instance_class": "db.t4g.medium",
            "node_count": 2,
            "storage_gb": 100,
            "io_millions_per_month": 10,
            "backup_gb": 150,
        },
    )
    assert item.monthly_cost_usd == Decimal("111.15")


def test_s3_classes_and_requests():
    # 1000·0.023 + 500·0.0125 = 29.25 ; 100·0.005 = 0.5 ; 1000·0.0004 = 0.4
    _, item = run_one(
        "AmazonS3",
        {"storage_standard_gb": 1000, "storage_standard_ia_gb": 500, "put_requests": 100_000, "get_requests": 1_000_000},
    )
    assert item.monthly_cost_usd == Decimal("30.15")


def test_networking_tiers_without_free_tier():
    # NAT 730·0.045 + 100·0.045 = 37.35 ; egress 12000 GB: 10240·0.09 + 1760·0.085 = 921.6 + 149.6
    # cross-AZ 100·2·0.01 = 2
    _, item = run_one("AWSDataTransfer", {"internet_egress_gb": 12_000})
    assert item.monthly_cost_usd == Decimal("1110.55")


def test_networking_free_egress_with_free_tier():
    _, item = run_one(
        "AWSDataTransfer",
        {"nat_gateway_count": 0, "internet_egress_gb": 100, "cross_az_gb": 0},
        {"savings_plan_pct": 0, "edp_pct": 0, "free_tier": True},
    )
    assert item.monthly_cost_usd == Decimal(0)


def test_engine_applies_edp_and_burn_rate():
    est = estimate(
        [
            {"service_code": "AmazonRDS", "component_name": "db", "inputs": {"acu_avg": 1, "storage_gb": 20}},
            {"service_code": "AmazonS3", "component_name": "bucket", "inputs": {"storage_standard_gb": 1000, "put_requests": 0, "get_requests": 0}},
        ],
        "us-east-1",
        {"savings_plan_pct": 0, "edp_pct": 10, "free_tier": False},
        BOOK,
    )
    assert est.subtotal_monthly_usd == Decimal("113.6000")
    assert est.edp_discount_usd == Decimal("11.3600")
    assert est.total_monthly_usd == Decimal("102.2400")
    assert est.hourly_burn_usd == Decimal("0.140055")


def test_trace_is_json_serializable_and_flags_source():
    import json

    est, item = run_one("AWSLambda", {})
    payload = json.dumps(est.as_dict())
    assert "reference_default" in payload
    assert item.formula_trace()["steps"][-1]["label"] == "Total con plan de ahorro"


@pytest.mark.parametrize(
    "items, message",
    [
        ([], "al menos un componente"),
        ([{"service_code": "AmazonDynamoDB"}], "servicio no soportado"),
        ([{"service_code": "AWSLambda", "inputs": {"memory_mb": 64}}], ">= 128"),
        ([{"service_code": "AWSLambda", "inputs": {"foo": 1}}], "datos desconocidos"),
        ([{"service_code": "AmazonEC2", "inputs": {"instance_type": "x1.32xlarge"}}], "debe ser uno de"),
        ([{"service_code": "AWSLambda", "inputs": {"requests_per_month": "abc"}}], "numérico"),
    ],
)
def test_validation_errors(items, message):
    with pytest.raises(SimulationError, match=message):
        estimate(items, "us-east-1", NO_DISCOUNT, BOOK)


def test_discount_profile_out_of_range():
    with pytest.raises(SimulationError, match="entre 0 y 100"):
        estimate([{"service_code": "AWSLambda"}], "us-east-1", {"savings_plan_pct": 150}, BOOK)


def test_every_calculator_runs_with_defaults():
    for code in CALCULATORS:
        est, item = run_one(code, {})
        assert item.monthly_cost_usd >= 0
        assert item.steps


def test_describe_services_exposes_input_specs():
    services = {s["service_code"]: s for s in describe_services()}
    assert set(services) == {"AWSLambda", "AmazonEC2", "AmazonRDS", "AmazonS3", "AWSDataTransfer"}
    arch = next(i for i in services["AWSLambda"]["inputs"] if i["name"] == "architecture")
    assert arch["options"] == ["arm64", "x86_64"]


def test_catalog_price_overrides_reference():
    class FakeBook:
        def get(self, key, region):
            if key == "lambda.request":
                return PriceQuote(key, Decimal("0.0000004"), "Requests", "pricing_catalog_cache", "ABC.123")
            return BOOK.get(key, region)

    est = estimate(
        [{"service_code": "AWSLambda", "inputs": {"requests_per_month": 1_000_000, "avg_duration_ms": 0}}],
        "us-east-1",
        NO_DISCOUNT,
        FakeBook(),
    )
    assert est.items[0].monthly_cost_usd == Decimal("0.4")
    assert est.items[0].prices[0].source == "pricing_catalog_cache"
