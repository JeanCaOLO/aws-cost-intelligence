"""Contrato común de los calculadores del simulador."""
from __future__ import annotations

from abc import ABC, abstractmethod
from decimal import Decimal
from typing import Any

from app.simulator.pricing import PriceBook
from app.simulator.types import CalcResult, D, DiscountProfile, InputSpec, PriceQuote


class InputError(ValueError):
    """Input inválido para un calculador (se traduce a HTTP 422)."""


class Calculator(ABC):
    service_code: str
    label: str
    description: str
    formula: str
    inputs: tuple[InputSpec, ...]

    def describe(self) -> dict[str, Any]:
        return {
            "service_code": self.service_code,
            "label": self.label,
            "description": self.description,
            "formula": self.formula,
            "inputs": [spec.as_dict() for spec in self.inputs],
        }

    def normalize_inputs(self, raw: dict[str, Any] | None) -> dict[str, Any]:
        """Aplica defaults, valida tipos/rangos y descarta claves desconocidas."""
        raw = raw or {}
        unknown = set(raw) - {spec.name for spec in self.inputs}
        if unknown:
            raise InputError(f"{self.service_code}: inputs desconocidos {sorted(unknown)}")
        out: dict[str, Any] = {}
        for spec in self.inputs:
            value = raw.get(spec.name, spec.default)
            if spec.type == "number":
                try:
                    number = D(value)
                except Exception as exc:  # noqa: BLE001 - cualquier valor no numérico
                    raise InputError(f"{self.service_code}.{spec.name} debe ser numérico") from exc
                if not number.is_finite():
                    raise InputError(f"{self.service_code}.{spec.name} debe ser finito")
                if spec.min is not None and number < D(spec.min):
                    raise InputError(f"{self.service_code}.{spec.name} debe ser >= {spec.min}")
                out[spec.name] = number
            elif spec.type == "select":
                if spec.options and value not in spec.options:
                    raise InputError(f"{self.service_code}.{spec.name} debe ser uno de {list(spec.options)}")
                out[spec.name] = value
            elif spec.type == "boolean":
                out[spec.name] = bool(value)
            else:  # pragma: no cover - error de programación
                raise InputError(f"Tipo de input no soportado: {spec.type}")
        return out

    def run(
        self,
        component_name: str,
        raw_inputs: dict[str, Any] | None,
        region: str,
        prices: PriceBook,
        discounts: DiscountProfile,
    ) -> CalcResult:
        inputs = self.normalize_inputs(raw_inputs)
        result = CalcResult(
            service_code=self.service_code,
            component_name=component_name,
            formula=self.formula,
            inputs={k: (float(v) if isinstance(v, Decimal) else v) for k, v in inputs.items()},
        )
        total = self.compute(result, inputs, region, _TracingPriceBook(prices, result), discounts)
        result.monthly_cost_usd = total
        return result

    @abstractmethod
    def compute(
        self,
        result: CalcResult,
        inputs: dict[str, Any],
        region: str,
        prices: PriceBook,
        discounts: DiscountProfile,
    ) -> Decimal: ...


class _TracingPriceBook:
    """Registra en la traza cada tarifa consultada (una sola vez por clave)."""

    def __init__(self, inner: PriceBook, result: CalcResult) -> None:
        self._inner = inner
        self._result = result

    def get(self, key: str, region: str) -> PriceQuote:
        quote = self._inner.get(key, region)
        if all(p.key != key for p in self._result.prices):
            self._result.prices.append(quote)
        return quote
