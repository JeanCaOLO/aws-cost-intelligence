from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.v1.schemas import Health
from app.db import get_session

router = APIRouter(tags=["health"])


@router.get("/health", response_model=Health)
def health(session: Session = Depends(get_session)) -> Health:
    try:
        session.execute(text("SELECT 1"))
        return Health(status="ok", database="ok")
    except Exception:  # noqa: BLE001 - el health check nunca debe lanzar
        return Health(status="degraded", database="error")
