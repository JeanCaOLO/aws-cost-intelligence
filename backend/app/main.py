"""API del simulador de costos (FastAPI). Los datos contables/live se leen desde Supabase."""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import health, simulator
from app.config import get_settings

app = FastAPI(title="AWS Cost Intelligence — Simulator API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in get_settings().cors_origins.split(",") if o.strip()],
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)

for router in (health.router, simulator.router):
    app.include_router(router, prefix="/api/v1")
