"""Planificador mínimo de tareas periódicas del host (sin dependencias externas).

    cur_etl         cada 6 h: período actual; y el anterior durante los primeros 5 días del mes
                    (AWS sigue ajustando la factura del mes cerrado hasta su cierre definitivo).
                    Recorre FINOPS_CUR_BUCKET y los de FINOPS_MEMBER_CUR_BUCKETS
    burn_rate       cada hora (minuto 5): recalcula la hora actual aunque no lleguen eventos
    org_sync        diario
    pricing_sync    semanal (Price List Bulk API)
    ce_sync         diario, solo con FINOPS_DIRECT_ACCOUNT_SYNC=true: costos de Cost Explorer de la
                    cuenta de las credenciales (arranque antes del CUR; no pisa periodos conciliados)
    inventory_sync  cada 6 h, misma condición: inventario directo de esa cuenta
                    Ambas se repiten para cada rol de FINOPS_DIRECT_ACCOUNT_ROLE_ARNS (otras cuentas)

Uso:  python -m app.scheduler
"""
from __future__ import annotations

import logging
import time
from collections.abc import Callable
from datetime import date, datetime, timedelta, timezone

log = logging.getLogger("scheduler")


def job_cur_etl() -> None:
    from app.config import get_settings
    from app.ingestion.cur_duckdb_etl import ingest_cur_billing_period

    today = datetime.now(timezone.utc).date()
    periods = [today.replace(day=1)]
    if today.day <= 5:
        periods.append((today.replace(day=1) - timedelta(days=1)).replace(day=1))
    failed: list[str] = []
    for bucket in get_settings().cur_buckets:
        for period in periods:
            try:
                log.info("CUR %s %s -> %s", bucket, period, ingest_cur_billing_period(period, bucket=bucket))
            except Exception:  # noqa: BLE001 - un CUR con problemas no frena a los demás
                log.exception("CUR %s %s falló", bucket, period)
                failed.append(f"{bucket} {period:%Y-%m}")
    if failed:
        raise RuntimeError(f"CUR: falló en {', '.join(failed)}")


def job_burn_rate() -> None:
    from app.db import get_engine
    from app.ingestion.live_sqs_worker import alerts_for, notify, recompute_burn_rate

    with get_engine().begin() as conn:
        burn = recompute_burn_rate(conn)
    for alert in alerts_for([], burn):
        notify(alert)


def job_org_sync() -> None:
    from app.ingestion.org_inventory_sync import sync

    sync()


def job_pricing_sync() -> None:
    from app.config import get_settings
    from app.ingestion.pricing_bulk_sync import sync

    s = get_settings()
    sync([x.strip() for x in s.pricing_services.split(",") if x.strip()],
         [x.strip() for x in s.pricing_regions.split(",") if x.strip()])


def _for_each_account(label: str, fn: Callable[..., object]) -> None:
    """Ejecuta fn con la cuenta propia (None) y con cada cuenta por rol; un fallo no frena a las demás."""
    from app.aws_session import member_session
    from app.config import get_settings

    failed: list[str] = []
    for role_arn in [None, *get_settings().direct_role_arns]:
        try:
            log.info("%s -> %s", label, fn(session=member_session(role_arn) if role_arn else None))
        except Exception:  # noqa: BLE001
            log.exception("%s falló en %s", label, role_arn or "la cuenta propia")
            failed.append(role_arn or "cuenta propia")
    if failed:
        raise RuntimeError(f"{label}: falló en {', '.join(failed)}")


def job_ce_sync() -> None:
    from functools import partial

    from app.ingestion.cost_explorer_sync import sync

    # Mes en curso y anterior (AWS sigue ajustando el cerrado); el histórico ya quedó cargado.
    _for_each_account("Cost Explorer", partial(sync, months=2))


def job_inventory_sync() -> None:
    from app.ingestion.aws_inventory_sync import sync

    _for_each_account("Inventario", sync)


def build_jobs() -> list[tuple[str, timedelta, Callable[[], None]]]:
    from app.config import get_settings

    jobs: list[tuple[str, timedelta, Callable[[], None]]] = []
    if get_settings().direct_account_sync:
        # Antes que burn_rate, para que la tasa se calcule sobre los costos recién cargados.
        jobs += [("ce_sync", timedelta(days=1), job_ce_sync),
                 ("inventory_sync", timedelta(hours=6), job_inventory_sync)]
    s = get_settings()
    jobs.append(("burn_rate", timedelta(hours=1), job_burn_rate))
    # Un job sin su configuración fallaría en cada ciclo: se omite y se deja constancia en el log.
    optional = [
        ("cur_etl", timedelta(hours=6), job_cur_etl, bool(s.cur_buckets)),
        ("org_sync", timedelta(days=1), job_org_sync, _configured(s.org_reader_role_arn)),
        ("pricing_sync", timedelta(days=7), job_pricing_sync, _configured(s.pricing_services)),
    ]
    for name, every, fn, enabled in optional:
        if enabled:
            jobs.append((name, every, fn))
        else:
            log.info("%s omitido: falta su configuración", name)
    return jobs


def _configured(value: str) -> bool:
    """Vacío o con un marcador de plantilla (<...>) cuenta como no configurado."""
    return bool(value.strip()) and "<" not in value


def run_forever(tick_seconds: int = 60) -> None:
    JOBS = build_jobs()
    next_run: dict[str, datetime] = {name: datetime.now(timezone.utc) for name, _, _ in JOBS}
    while True:
        now = datetime.now(timezone.utc)
        for name, every, fn in JOBS:
            if now >= next_run[name]:
                started = time.monotonic()
                try:
                    fn()
                    log.info("%s OK en %.1fs", name, time.monotonic() - started)
                except Exception:  # noqa: BLE001 - un job fallido no detiene a los demás
                    log.exception("%s falló", name)
                next_run[name] = now + every
        time.sleep(tick_seconds)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    run_forever()
