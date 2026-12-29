"""Capa live (blueprint §3): EventBridge (todas las cuentas) -> SQS -> burn rate por hora + alertas.

Por cada evento:
1. Se normaliza a ``LiveChange`` (recurso, servicio, tipo start/stop/resize, tarifa horaria).
2. Se calcula el delta horario contra el estado neto del recurso (suma de deltas previos), de forma
   que eventos duplicados (RunInstances + "state-change running") no cuentan doble:
       start/resize: ΔC_hora = tarifa - neto ;  stop: ΔC_hora = -neto ;  ΔC_mes = ΔC_hora · 730
3. Se guarda en ``live_resource_events`` (idempotente por event_id) y se recalcula la hora actual de
   ``live_hourly_burn_rate`` = línea base del último día oficial de CUR / 24 + Σ deltas posteriores.
4. Si el impacto supera el umbral (p. ej. +$200/mes) o la hora supera +20% el promedio de 24 h, se
   envía alerta al webhook (formato Slack ``{"text": ...}``).

Uso:
    python -m app.ingestion.live_sqs_worker            # long-polling continuo
    python -m app.ingestion.live_sqs_worker --once     # un ciclo (cron/pruebas)
"""
from __future__ import annotations

import argparse
import json
import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

import httpx
from sqlalchemy import Connection, text

from app.config import get_settings
from app.db import get_engine
from app.simulator.pricing import CatalogPriceBook, PriceBook, PriceNotFound
from app.simulator.types import HOURS_PER_MONTH

log = logging.getLogger(__name__)


@dataclass
class LiveChange:
    resource_id: str
    service_code: str
    action: str  # start | stop | resize | info
    hourly_rate: Decimal | None = None  # tarifa del recurso tras el evento (start/resize)
    price_key: str | None = None


def _first(d: dict | None, *keys: str) -> Any:
    for key in keys:
        if d and d.get(key) is not None:
            return d[key]
    return None


def _rate(prices: PriceBook, key: str, region: str, multiplier: Decimal = Decimal(1)) -> Decimal | None:
    try:
        return prices.get(key, region).price * multiplier
    except PriceNotFound:
        log.warning("Sin tarifa para %s en %s; el delta queda en 0", key, region)
        return None


def interpret(event: dict[str, Any], prices: PriceBook) -> list[LiveChange]:
    """Traduce un evento de EventBridge a cambios de costo por recurso."""
    region = event.get("region", "us-east-1")
    detail = event.get("detail") or {}
    detail_type = event.get("detail-type", "")

    if detail_type == "EC2 Instance State-change Notification":
        state = detail.get("state")
        instance_id = detail.get("instance-id")
        if state == "running":
            return [LiveChange(instance_id, "AmazonEC2", "start")]  # tarifa: la del historial del recurso
        if state in ("stopped", "terminated"):
            return [LiveChange(instance_id, "AmazonEC2", "stop")]
        return []

    if detail_type != "AWS API Call via CloudTrail" or detail.get("errorCode"):
        return []

    name = detail.get("eventName")
    req = detail.get("requestParameters") or {}
    resp = detail.get("responseElements") or {}

    if name == "RunInstances":
        items = ((resp.get("instancesSet") or {}).get("items")) or []
        changes = []
        for item in items:
            itype = item.get("instanceType") or req.get("instanceType")
            key = f"ec2.instance_hour:{itype}"
            changes.append(LiveChange(item["instanceId"], "AmazonEC2", "start", _rate(prices, key, region), key))
        return changes

    if name in ("TerminateInstances", "StopInstances"):
        items = ((resp.get("instancesSet") or {}).get("items")) or []
        return [LiveChange(i["instanceId"], "AmazonEC2", "stop") for i in items]

    if name == "StartInstances":
        items = ((resp.get("instancesSet") or {}).get("items")) or []
        return [LiveChange(i["instanceId"], "AmazonEC2", "start") for i in items]

    if name == "CreateNatGateway":
        container = resp.get("CreateNatGatewayResponse") or resp
        nat = _first(container, "natGateway", "NatGateway") or container
        nat_id = _first(nat, "natGatewayId", "NatGatewayId")
        return [LiveChange(nat_id, "AmazonEC2", "start", _rate(prices, "vpc.nat_hour", region), "vpc.nat_hour")] if nat_id else []

    if name == "DeleteNatGateway":
        nat_id = _first(req.get("DeleteNatGatewayRequest") or req, "NatGatewayId", "natGatewayId")
        return [LiveChange(nat_id, "AmazonEC2", "stop")] if nat_id else []

    if name == "CreateVolume":
        vol_id = resp.get("volumeId")
        vol_type = resp.get("volumeType") or req.get("volumeType") or "gp3"
        size = Decimal(str(resp.get("size") or req.get("size") or 0))
        key = f"ebs.gb_month:{vol_type}"
        rate = _rate(prices, key, region, size / HOURS_PER_MONTH)
        return [LiveChange(vol_id, "AmazonEC2", "start", rate, key)] if vol_id else []

    if name == "DeleteVolume":
        return [LiveChange(req["volumeId"], "AmazonEC2", "stop")] if req.get("volumeId") else []

    if name in ("CreateDBInstance", "ModifyDBInstance"):
        db_id = _first(req, "dBInstanceIdentifier", "DBInstanceIdentifier")
        db_class = _first(req, "dBInstanceClass", "DBInstanceClass")
        if not db_id:
            return []
        if not db_class or db_class == "db.serverless":
            return [LiveChange(db_id, "AmazonRDS", "info")]
        engine = (_first(req, "engine", "Engine") or _first(resp, "engine") or "postgres").lower()
        family = "aurora" if engine.startswith("aurora") else "rds"
        multi = Decimal(2) if (req.get("multiAZ") and family == "rds") else Decimal(1)
        key = f"{family}.instance_hour:{db_class}"
        action = "start" if name == "CreateDBInstance" else "resize"
        return [LiveChange(db_id, "AmazonRDS", action, _rate(prices, key, region, multi), key)]

    if name == "DeleteDBInstance":
        db_id = _first(req, "dBInstanceIdentifier", "DBInstanceIdentifier")
        return [LiveChange(db_id, "AmazonRDS", "stop")] if db_id else []

    if name == "ModifyDBCluster":
        cluster = _first(req, "dBClusterIdentifier", "DBClusterIdentifier")
        return [LiveChange(cluster, "AmazonRDS", "info")] if cluster else []

    return []


def _resource_state(conn: Connection, resource_id: str) -> tuple[Decimal, Decimal]:
    """(neto horario actual, mayor tarifa positiva vista) de un recurso según eventos previos."""
    row = conn.execute(
        text("""SELECT COALESCE(SUM(hourly_cost_delta_usd), 0), COALESCE(MAX(hourly_cost_delta_usd), 0)
                FROM public.live_resource_events WHERE resource_id = :rid"""),
        {"rid": resource_id},
    ).one()
    return Decimal(row[0]), Decimal(row[1])


def compute_delta(conn: Connection, change: LiveChange) -> Decimal:
    net, seen_rate = _resource_state(conn, change.resource_id)
    if change.action == "stop":
        return -net if net > 0 else Decimal(0)
    if change.action in ("start", "resize"):
        rate = change.hourly_rate if change.hourly_rate is not None else seen_rate
        return rate - net if change.action == "resize" or net < rate else Decimal(0)
    return Decimal(0)


def process_event(conn: Connection, event: dict[str, Any], prices: PriceBook) -> list[dict[str, Any]]:
    """Registra los cambios de un evento. Devuelve los registrados (vacío si ya se había procesado)."""
    base_id = event["id"]
    event_time = datetime.fromisoformat(event["time"].replace("Z", "+00:00"))
    detail = event.get("detail") or {}
    event_name = detail.get("eventName") or f"{event.get('detail-type')}:{detail.get('state', '')}"
    recorded = []
    changes = interpret(event, prices)
    for idx, change in enumerate(changes):
        event_id = base_id if len(changes) == 1 else f"{base_id}:{idx}"
        exists = conn.execute(
            text("SELECT 1 FROM public.live_resource_events WHERE event_id = :id"), {"id": event_id}
        ).first()
        if exists:
            continue
        delta = compute_delta(conn, change)
        monthly = delta * HOURS_PER_MONTH
        conn.execute(
            text("""INSERT INTO public.live_resource_events
                        (event_id, event_time, account_id, region, service_code, event_name, resource_id,
                         hourly_cost_delta_usd, monthly_impact_usd, raw_detail)
                    VALUES (:id, :time, :account, :region, :service, :name, :rid, :delta, :monthly, CAST(:raw AS jsonb))"""),
            {
                "id": event_id[:128], "time": event_time, "account": event.get("account"), "region": event.get("region"),
                "service": change.service_code, "name": event_name[:128], "rid": change.resource_id,
                "delta": delta, "monthly": monthly,
                "raw": json.dumps({"price_key": change.price_key, "action": change.action, "detail": detail}, default=str),
            },
        )
        recorded.append({
            "event_id": event_id, "account_id": event.get("account"), "resource_id": change.resource_id,
            "event_name": event_name, "hourly_cost_delta_usd": delta, "monthly_impact_usd": monthly,
        })
    return recorded


RECOMPUTE_SQL = """
-- Último día completo por cuenta (el CUR y Cost Explorer no llegan al mismo día): el más reciente
-- cargado suele estar a medias, así que se usa el anterior; con un solo día cargado, ese.
WITH last_day AS (SELECT account_id, MAX(usage_date) AS d FROM public.cost_daily_facts GROUP BY 1),
cutoff AS (
    SELECT l.account_id, COALESCE(
        (SELECT MAX(f.usage_date) FROM public.cost_daily_facts f WHERE f.account_id = l.account_id AND f.usage_date < l.d),
        l.d) AS d
    FROM last_day l
),
baseline AS (
    SELECT f.account_id, f.service_code, SUM(f.unblended_cost) / 24 AS hourly
    FROM public.cost_daily_facts f JOIN cutoff ON cutoff.account_id = f.account_id AND cutoff.d = f.usage_date
    -- Con la negación, el uso cubierto por Savings Plans no se cuenta a precio de lista (= costo facturado).
    WHERE f.line_item_type IN ('Usage', 'DiscountedUsage', 'SavingsPlanCoveredUsage', 'SavingsPlanNegation')
    GROUP BY 1, 2
),
deltas AS (
    SELECT e.account_id, e.service_code, SUM(e.hourly_cost_delta_usd) AS hourly
    FROM public.live_resource_events e LEFT JOIN cutoff ON cutoff.account_id = e.account_id
    WHERE e.event_time >= COALESCE(cutoff.d + 1, '-infinity'::date)
    GROUP BY 1, 2
)
INSERT INTO public.live_hourly_burn_rate (snapshot_hour, account_id, service_code, estimated_hourly_usd)
SELECT :hour, account_id, service_code, GREATEST(0, COALESCE(b.hourly, 0) + COALESCE(d.hourly, 0))
FROM baseline b FULL JOIN deltas d USING (account_id, service_code)
ON CONFLICT (snapshot_hour, account_id, service_code) DO UPDATE
    SET estimated_hourly_usd = EXCLUDED.estimated_hourly_usd
    WHERE public.live_hourly_burn_rate.status = 'estimated_live'
"""


def recompute_burn_rate(conn: Connection, hour: datetime | None = None) -> dict[str, Any]:
    """Recalcula la hora indicada y detecta picos frente al promedio de las 24 h previas."""
    hour = (hour or datetime.now(timezone.utc)).replace(minute=0, second=0, microsecond=0)
    conn.execute(text(RECOMPUTE_SQL), {"hour": hour})
    current = Decimal(conn.execute(
        text("SELECT COALESCE(SUM(estimated_hourly_usd), 0) FROM public.live_hourly_burn_rate WHERE snapshot_hour = :h"),
        {"h": hour},
    ).scalar_one())
    avg_prev = conn.execute(
        text("""SELECT AVG(total) FROM (
                    SELECT SUM(estimated_hourly_usd) AS total FROM public.live_hourly_burn_rate
                    WHERE snapshot_hour >= :h - interval '24 hours' AND snapshot_hour < :h
                    GROUP BY snapshot_hour) t"""),
        {"h": hour},
    ).scalar()
    pct = Decimal(str(get_settings().live_alert_pct_threshold))
    spike = avg_prev is not None and Decimal(avg_prev) > 0 and current > Decimal(avg_prev) * (1 + pct / 100)
    already = conn.execute(
        text("SELECT bool_or(alert_triggered) FROM public.live_hourly_burn_rate WHERE snapshot_hour = :h"), {"h": hour}
    ).scalar()
    if spike and not already:
        conn.execute(text("UPDATE public.live_hourly_burn_rate SET alert_triggered = TRUE WHERE snapshot_hour = :h"), {"h": hour})
    return {
        "snapshot_hour": hour,
        "current_hourly_usd": current,
        "avg_prev_24h_usd": Decimal(avg_prev) if avg_prev is not None else None,
        "spike_alert": bool(spike and not already),
    }


def notify(message: str) -> None:
    url = get_settings().alert_webhook_url
    if not url:
        log.warning("ALERTA (sin webhook configurado): %s", message)
        return
    try:
        httpx.post(url, json={"text": message}, timeout=10).raise_for_status()
    except httpx.HTTPError:
        log.exception("No se pudo enviar la alerta")


def alerts_for(recorded: list[dict[str, Any]], burn: dict[str, Any]) -> list[str]:
    threshold = Decimal(str(get_settings().live_alert_monthly_threshold_usd))
    messages = [
        f":rotating_light: {r['event_name']} en {r['account_id']} ({r['resource_id']}): "
        f"{'+' if r['monthly_impact_usd'] >= 0 else ''}${r['monthly_impact_usd']:.2f}/mes"
        for r in recorded
        if r["monthly_impact_usd"] >= threshold
    ]
    if burn.get("spike_alert"):
        messages.append(
            f":chart_with_upwards_trend: Gasto por hora ${burn['current_hourly_usd']:.4f}/h supera "
            f"+{get_settings().live_alert_pct_threshold:g}% el promedio de 24 h (${burn['avg_prev_24h_usd']:.4f}/h)"
        )
    return messages


def handle_message(body: str) -> list[str]:
    """Procesa un mensaje SQS (evento EventBridge en JSON) en una transacción; devuelve alertas."""
    event = json.loads(body)
    with get_engine().begin() as conn:
        recorded = process_event(conn, event, CatalogPriceBook(conn))
        burn = recompute_burn_rate(conn) if recorded else {}
    return alerts_for(recorded, burn)


def poll(once: bool = False) -> None:
    import boto3

    settings = get_settings()
    if not settings.live_queue_url:
        raise SystemExit("Defina FINOPS_LIVE_QUEUE_URL")
    sqs = boto3.client("sqs", region_name=settings.aws_region)
    while True:
        resp = sqs.receive_message(QueueUrl=settings.live_queue_url, MaxNumberOfMessages=10, WaitTimeSeconds=20)
        for msg in resp.get("Messages", []):
            try:
                for alert in handle_message(msg["Body"]):
                    notify(alert)
            except Exception:  # noqa: BLE001 - el mensaje vuelve a la cola y, tras N intentos, a la DLQ
                log.exception("Error procesando mensaje %s", msg.get("MessageId"))
                continue
            sqs.delete_message(QueueUrl=settings.live_queue_url, ReceiptHandle=msg["ReceiptHandle"])
        if once:
            return


def main() -> None:
    parser = argparse.ArgumentParser(description="Worker de la capa live (SQS -> burn rate)")
    parser.add_argument("--once", action="store_true", help="Un solo ciclo de long-polling")
    parser.add_argument("--recompute", action="store_true", help="Solo recalcular la hora actual")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    if args.recompute:
        with get_engine().begin() as conn:
            burn = recompute_burn_rate(conn)
        for alert in alerts_for([], burn):
            notify(alert)
        print(json.dumps(burn, default=str))
        return
    poll(once=args.once)


if __name__ == "__main__":
    main()
