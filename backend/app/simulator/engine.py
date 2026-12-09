"""Motor del simulador: C_mensual = Σ(Q_i · P_i) + C_fijos − D ;  BurnRate_hora = C_mensual / 730."""
from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from app.simulator.calculators.base import Calculator, InputError
from app.simulator.calculators.ec2 import EC2Calculator
from app.simulator.calculators.lambda_fn import LambdaCalculator
from app.simulator.calculators.networking import NetworkingCalculator
from app.simulator.calculators.rds_aurora import RdsAuroraCalculator
from app.simulator.calculators.s3 import S3Calculator
from app.simulator.pricing import PriceBook, PriceNotFound
from app.simulator.types import HOURS_PER_MONTH, CalcResult, DiscountProfile, money

CALCULATORS: dict[str, Calculator] = {
    calc.service_code: calc
    for calc in (LambdaCalculator(), EC2Calculator(), RdsAuroraCalculator(), S3Calculator(), NetworkingCalculator())
}


class SimulationError(ValueError):
    pass


@dataclass
class Estimate:
    target_region: str
    items: list[CalcResult]
    subtotal_monthly_usd: Decimal
    edp_discount_usd: Decimal
    total_monthly_usd: Decimal
    hourly_burn_usd: Decimal

    def as_dict(self) -> dict[str, Any]:
        return {
            "target_region": self.target_region,
            "subtotal_monthly_usd": float(self.subtotal_monthly_usd),
            "edp_discount_usd": float(self.edp_discount_usd),
            "total_monthly_usd": float(self.total_monthly_usd),
            "hourly_burn_usd": float(self.hourly_burn_usd),
            "items": [
                {
                    "service_code": item.service_code,
                    "component_name": item.component_name,
                    "monthly_cost_usd": float(money(item.monthly_cost_usd)),
                    "formula_trace": item.formula_trace(),
                }
                for item in self.items
            ],
        }


def describe_services() -> list[dict[str, Any]]:
    return [calc.describe() for calc in CALCULATORS.values()]


def estimate(
    items: list[dict[str, Any]],
    target_region: str,
    discount_profile: dict[str, Any] | None,
    price_book: PriceBook,
) -> Estimate:
    """Calcula un escenario. ``items``: [{service_code, component_name, inputs}]."""
    if not items:
        raise SimulationError("El escenario necesita al menos un componente")
    try:
        discounts = DiscountProfile.from_dict(discount_profile)
    except ValueError as exc:
        raise SimulationError(str(exc)) from exc

    results: list[CalcResult] = []
    for idx, item in enumerate(items):
        service_code = item.get("service_code")
        calc = CALCULATORS.get(service_code)
        if calc is None:
            raise SimulationError(f"items[{idx}]: servicio no soportado '{service_code}'. Opciones: {sorted(CALCULATORS)}")
        name = item.get("component_name") or calc.label
        try:
            results.append(calc.run(name, item.get("inputs"), target_region, price_book, discounts))
        except (InputError, PriceNotFound) as exc:
            raise SimulationError(f"items[{idx}] ({name}): {exc}") from exc

    subtotal = sum((r.monthly_cost_usd for r in results), Decimal(0))
    edp = subtotal * discounts.edp_rate
    total = subtotal - edp
    return Estimate(
        target_region=target_region,
        items=results,
        subtotal_monthly_usd=money(subtotal),
        edp_discount_usd=money(edp),
        total_monthly_usd=money(total),
        hourly_burn_usd=(total / HOURS_PER_MONTH).quantize(Decimal("0.000001")),
    )
