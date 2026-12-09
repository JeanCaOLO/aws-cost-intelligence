"""Modelos de entrada/salida de la API del simulador."""
from typing import Any, Literal

from pydantic import BaseModel, Field


class Health(BaseModel):
    status: str
    database: Literal["ok", "error"]


class DiscountProfileIn(BaseModel):
    savings_plan_pct: float = Field(0, ge=0, le=100)
    edp_pct: float = Field(0, ge=0, le=100)
    free_tier: bool = False


class SimulationItemIn(BaseModel):
    service_code: str
    component_name: str = Field("", max_length=128)
    inputs: dict[str, Any] = Field(default_factory=dict)


class EstimateRequest(BaseModel):
    target_region: str = Field("us-east-1", max_length=32)
    discount_profile: DiscountProfileIn = Field(default_factory=DiscountProfileIn)
    items: list[SimulationItemIn] = Field(min_length=1, max_length=200)


class ScenarioCreate(EstimateRequest):
    name: str = Field(min_length=1, max_length=160)
    description: str | None = None
    business_drivers: dict[str, Any] = Field(default_factory=dict)
