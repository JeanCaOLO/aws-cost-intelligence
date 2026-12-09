"""Tipos del simulador: precios trazables, pasos de fórmula y resultados auditables."""
from __future__ import annotations

from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

HOURS_PER_MONTH = Decimal("730")
CENT = Decimal("0.0001")


def D(value: Any) -> Decimal:
    """Convierte a Decimal sin pasar por binario flotante."""
    if isinstance(value, Decimal):
        return value
    if isinstance(value, bool):
        return Decimal(int(value))
    return Decimal(str(value))


def money(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class PriceQuote:
    """Tarifa unitaria usada en un cálculo, con su origen para auditoría."""

    key: str
    price: Decimal
    unit: str
    source: str  # "pricing_catalog_cache" | "reference_default"
    rate_code: str | None = None

    def as_dict(self) -> dict[str, Any]:
        return {
            "key": self.key,
            "price": float(self.price),
            "unit": self.unit,
            "source": self.source,
            "rate_code": self.rate_code,
        }


@dataclass(frozen=True)
class TraceStep:
    label: str
    expression: str
    value: Decimal

    def as_dict(self) -> dict[str, Any]:
        return {"label": self.label, "expression": self.expression, "value": float(self.value)}


@dataclass
class CalcResult:
    service_code: str
    component_name: str
    formula: str
    inputs: dict[str, Any]
    monthly_cost_usd: Decimal = Decimal(0)
    prices: list[PriceQuote] = field(default_factory=list)
    steps: list[TraceStep] = field(default_factory=list)

    def step(self, label: str, expression: str, value: Decimal) -> Decimal:
        self.steps.append(TraceStep(label, expression, value))
        return value

    def formula_trace(self) -> dict[str, Any]:
        return {
            "formula": self.formula,
            "inputs": self.inputs,
            "prices": [p.as_dict() for p in self.prices],
            "steps": [s.as_dict() for s in self.steps],
        }


@dataclass(frozen=True)
class DiscountProfile:
    savings_plan_pct: Decimal = Decimal(0)
    edp_pct: Decimal = Decimal(0)
    free_tier: bool = False

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> DiscountProfile:
        data = data or {}
        sp = D(data.get("savings_plan_pct", 0))
        edp = D(data.get("edp_pct", 0))
        for name, pct in (("savings_plan_pct", sp), ("edp_pct", edp)):
            if not Decimal(0) <= pct <= Decimal(100):
                raise ValueError(f"{name} debe estar entre 0 y 100")
        return cls(savings_plan_pct=sp, edp_pct=edp, free_tier=bool(data.get("free_tier", False)))

    @property
    def sp_rate(self) -> Decimal:
        return self.savings_plan_pct / Decimal(100)

    @property
    def edp_rate(self) -> Decimal:
        return self.edp_pct / Decimal(100)


@dataclass(frozen=True)
class InputSpec:
    """Declaración de un input del calculador; el frontend construye el formulario con esto."""

    name: str
    label: str
    type: str = "number"  # number | select | boolean
    default: Any = 0
    unit: str | None = None
    options: tuple[str, ...] | None = None
    min: float | None = 0
    help: str | None = None

    def as_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {"name": self.name, "label": self.label, "type": self.type, "default": self.default}
        if self.unit:
            out["unit"] = self.unit
        if self.options:
            out["options"] = list(self.options)
        if self.type == "number" and self.min is not None:
            out["min"] = self.min
        if self.help:
            out["help"] = self.help
        return out
