"""API del simulador. La lectura y borrado de escenarios los hace el frontend con supabase-js (RLS);
el guardado pasa por aquí para que los totales y la traza se calculen siempre en el servidor."""
import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.v1.schemas import EstimateRequest, ScenarioCreate
from app.auth import AuthUser, current_member
from app.db import get_session
from app.simulator.engine import Estimate, SimulationError, describe_services, estimate
from app.simulator.pricing import CatalogPriceBook

router = APIRouter(prefix="/simulator", tags=["simulator"])


def _run(body: EstimateRequest, session: Session) -> Estimate:
    try:
        return estimate(
            [item.model_dump() for item in body.items],
            body.target_region,
            body.discount_profile.model_dump(),
            CatalogPriceBook(session),
        )
    except SimulationError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.get("/services")
def services(_: AuthUser = Depends(current_member)) -> list[dict[str, Any]]:
    return describe_services()


@router.post("/estimate")
def post_estimate(
    body: EstimateRequest, _: AuthUser = Depends(current_member), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return _run(body, session).as_dict()


@router.post("/scenarios", status_code=status.HTTP_201_CREATED)
def create_scenario(
    body: ScenarioCreate, user: AuthUser = Depends(current_member), session: Session = Depends(get_session)
) -> dict[str, Any]:
    result = _run(body, session)
    scenario = session.execute(
        text(
            """INSERT INTO public.simulation_scenarios
                   (name, description, target_region, business_drivers, discount_profile, total_monthly_usd, created_by)
               VALUES (:name, :description, :region, CAST(:drivers AS jsonb), CAST(:discounts AS jsonb), :total, :uid)
               RETURNING id, name, description, target_region, business_drivers, discount_profile,
                         total_monthly_usd, created_by, created_at, updated_at"""
        ),
        {
            "name": body.name,
            "description": body.description,
            "region": body.target_region,
            "drivers": json.dumps(body.business_drivers),
            "discounts": body.discount_profile.model_dump_json(),
            "total": result.total_monthly_usd,
            "uid": user.id,
        },
    ).mappings().one()

    payload = result.as_dict()
    items = []
    for item, calc in zip(payload["items"], result.items, strict=True):
        row = session.execute(
            text(
                """INSERT INTO public.simulation_items
                       (scenario_id, service_code, component_name, inputs, formula_trace, monthly_cost_usd)
                   VALUES (:sid, :service, :name, CAST(:inputs AS jsonb), CAST(:trace AS jsonb), :cost)
                   RETURNING id"""
            ),
            {
                "sid": scenario["id"],
                "service": item["service_code"],
                "name": item["component_name"][:128],
                "inputs": json.dumps(calc.inputs),
                "trace": json.dumps(item["formula_trace"]),
                "cost": item["monthly_cost_usd"],
            },
        ).scalar_one()
        items.append({"id": str(row), **item})
    session.commit()

    out = {k: v for k, v in scenario.items()}
    out["total_monthly_usd"] = float(out["total_monthly_usd"])
    return {**out, "estimate": {k: v for k, v in payload.items() if k != "items"}, "items": items}
