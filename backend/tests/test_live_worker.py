from datetime import datetime, timezone
from decimal import Decimal

import pytest
from sqlalchemy import create_engine

from app.ingestion.live_sqs_worker import alerts_for, interpret, process_event, recompute_burn_rate
from app.simulator.pricing import ReferencePriceBook

A1 = "111111111111"
BOOK = ReferencePriceBook()


def cloudtrail(event_id, name, request=None, response=None, time="2026-12-09T10:05:00Z"):
    return {
        "id": event_id, "detail-type": "AWS API Call via CloudTrail", "source": "aws.ec2",
        "account": A1, "region": "us-east-1", "time": time,
        "detail": {"eventName": name, "requestParameters": request or {}, "responseElements": response or {}},
    }


def state_change(event_id, instance_id, state, time="2026-12-09T10:06:00Z"):
    return {
        "id": event_id, "detail-type": "EC2 Instance State-change Notification", "source": "aws.ec2",
        "account": A1, "region": "us-east-1", "time": time, "detail": {"instance-id": instance_id, "state": state},
    }


RUN = cloudtrail("e1", "RunInstances", {"instanceType": "m7g.large"},
                 {"instancesSet": {"items": [{"instanceId": "i-a", "instanceType": "m7g.large"},
                                             {"instanceId": "i-b", "instanceType": "m7g.large"}]}})


@pytest.fixture
def conn(pg, pg_dsn):
    engine = create_engine(pg_dsn.replace("postgresql://", "postgresql+psycopg://", 1))
    with engine.begin() as c:
        yield c
    engine.dispose()


def test_interpret_variants():
    assert [(c.resource_id, c.hourly_rate) for c in interpret(RUN, BOOK)] == [
        ("i-a", Decimal("0.0816")), ("i-b", Decimal("0.0816"))]
    nat = interpret(cloudtrail("e", "CreateNatGateway", response={
        "CreateNatGatewayResponse": {"natGateway": {"natGatewayId": "nat-1"}}}), BOOK)[0]
    assert nat.hourly_rate == Decimal("0.045")
    vol = interpret(cloudtrail("e", "CreateVolume", response={"volumeId": "vol-1", "size": 730, "volumeType": "gp3"}), BOOK)[0]
    assert vol.hourly_rate == Decimal("0.08")
    db = interpret(cloudtrail("e", "CreateDBInstance", {"dBInstanceIdentifier": "db1", "dBInstanceClass": "db.t4g.medium",
                                                        "engine": "postgres", "multiAZ": True}), BOOK)[0]
    assert db.service_code == "AmazonRDS" and db.hourly_rate == Decimal("0.130")
    unknown = interpret(cloudtrail("e", "RunInstances", response={"instancesSet": {"items": [
        {"instanceId": "i-x", "instanceType": "u-24tb1.metal"}]}}), BOOK)[0]
    assert unknown.hourly_rate is None
    failed = cloudtrail("e", "RunInstances")
    failed["detail"]["errorCode"] = "UnauthorizedOperation"
    assert interpret(failed, BOOK) == []


def test_lifecycle_deltas_are_not_double_counted(conn):
    rec = process_event(conn, RUN, BOOK)
    assert [r["hourly_cost_delta_usd"] for r in rec] == [Decimal("0.0816")] * 2
    assert rec[0]["monthly_impact_usd"] == Decimal("59.568")
    # El "running" posterior a RunInstances no suma otra vez
    assert process_event(conn, state_change("e2", "i-a", "running"), BOOK)[0]["hourly_cost_delta_usd"] == 0
    # Reentrega del mismo evento SQS: idempotente
    assert process_event(conn, RUN, BOOK) == []
    # Stop resta la tarifa; un segundo stop no resta más; start la recupera del historial
    assert process_event(conn, state_change("e3", "i-a", "stopped"), BOOK)[0]["hourly_cost_delta_usd"] == Decimal("-0.0816")
    assert process_event(conn, cloudtrail("e4", "StopInstances", response={"instancesSet": {"items": [
        {"instanceId": "i-a"}]}}), BOOK)[0]["hourly_cost_delta_usd"] == 0
    assert process_event(conn, cloudtrail("e5", "StartInstances", response={"instancesSet": {"items": [
        {"instanceId": "i-a"}]}}), BOOK)[0]["hourly_cost_delta_usd"] == Decimal("0.0816")


def test_resize_db_instance(conn):
    create = cloudtrail("d1", "CreateDBInstance", {"dBInstanceIdentifier": "db1", "dBInstanceClass": "db.t4g.medium"})
    modify = cloudtrail("d2", "ModifyDBInstance", {"dBInstanceIdentifier": "db1", "dBInstanceClass": "db.r7g.large"})
    assert process_event(conn, create, BOOK)[0]["hourly_cost_delta_usd"] == Decimal("0.065")
    assert process_event(conn, modify, BOOK)[0]["hourly_cost_delta_usd"] == Decimal("0.174")
    delete = cloudtrail("d3", "DeleteDBInstance", {"dBInstanceIdentifier": "db1"})
    assert process_event(conn, delete, BOOK)[0]["hourly_cost_delta_usd"] == Decimal("-0.239")


def test_burn_rate_baseline_plus_live_deltas_and_spike(conn, pg):
    # Línea base oficial: 2026-12-08 con 24 USD de EC2 => 1 USD/h
    pg.execute("""INSERT INTO cost_daily_facts (billing_period, usage_date, account_id, service_code, usage_type,
                      line_item_type, unblended_cost) VALUES
                  ('2026-12-01', '2026-12-08', %s, 'AmazonEC2', 'Box', 'Usage', 24),
                  ('2026-12-01', '2026-12-08', %s, 'AmazonEC2', 'Tax', 'Tax', 5)""", (A1, A1))
    for h in range(1, 4):
        pg.execute("""INSERT INTO live_hourly_burn_rate (snapshot_hour, account_id, service_code, estimated_hourly_usd)
                      VALUES (%s, %s, 'AmazonEC2', 1)""", (datetime(2026, 12, 9, 10 - h, tzinfo=timezone.utc), A1))
    # Evento antes del corte oficial: no cuenta en los deltas
    process_event(conn, cloudtrail("old", "CreateNatGateway", response={"natGatewayId": "nat-0"},
                                   time="2026-12-08T12:00:00Z"), BOOK)
    process_event(conn, RUN, BOOK)

    burn = recompute_burn_rate(conn, datetime(2026, 12, 9, 10, 30, tzinfo=timezone.utc))
    assert burn["current_hourly_usd"] == Decimal("1.1632")  # 1 + 2·0.0816
    assert burn["spike_alert"] is False  # +16% < 20%

    process_event(conn, cloudtrail("nat", "CreateNatGateway", response={"natGatewayId": "nat-1"}), BOOK)
    burn = recompute_burn_rate(conn, datetime(2026, 12, 9, 10, tzinfo=timezone.utc))
    assert burn["current_hourly_usd"] == Decimal("1.2082")
    assert burn["spike_alert"] is True
    # La alerta de pico se emite una sola vez por hora
    assert recompute_burn_rate(conn, datetime(2026, 12, 9, 10, tzinfo=timezone.utc))["spike_alert"] is False


def test_burn_rate_uses_last_complete_day_and_billed_cost(conn, pg):
    # El 9 está a medias: cuenta el 8, sin el uso cubierto por Savings Plans (+12 y −12).
    pg.execute("""INSERT INTO cost_daily_facts (billing_period, usage_date, account_id, service_code, usage_type,
                      line_item_type, unblended_cost) VALUES
                  ('2026-12-01', '2026-12-08', %(a)s, 'AmazonEC2', 'Box', 'Usage', 48),
                  ('2026-12-01', '2026-12-08', %(a)s, 'AmazonEC2', 'Box', 'SavingsPlanCoveredUsage', 12),
                  ('2026-12-01', '2026-12-08', %(a)s, 'AmazonEC2', 'Box', 'SavingsPlanNegation', -12),
                  ('2026-12-01', '2026-12-09', %(a)s, 'AmazonEC2', 'Box', 'Usage', 6)""", {"a": A1})
    burn = recompute_burn_rate(conn, datetime(2026, 12, 9, 10, tzinfo=timezone.utc))
    assert burn["current_hourly_usd"] == Decimal("2")


def test_superseded_hours_are_not_overwritten(conn, pg):
    hour = datetime(2026, 12, 9, 10, tzinfo=timezone.utc)
    pg.execute("""INSERT INTO live_hourly_burn_rate (snapshot_hour, account_id, service_code, estimated_hourly_usd, status)
                  VALUES (%s, %s, 'AmazonEC2', 9, 'superseded_by_cur')""", (hour, A1))
    process_event(conn, RUN, BOOK)
    recompute_burn_rate(conn, hour)
    assert pg.execute("SELECT estimated_hourly_usd FROM live_hourly_burn_rate").fetchone()[0] == Decimal("9")


def test_alert_messages():
    rec = [{"event_name": "CreateDBInstance", "account_id": A1, "resource_id": "db1",
            "monthly_impact_usd": Decimal("250"), "hourly_cost_delta_usd": Decimal("0.34")},
           {"event_name": "CreateVolume", "account_id": A1, "resource_id": "vol",
            "monthly_impact_usd": Decimal("8"), "hourly_cost_delta_usd": Decimal("0.01")}]
    msgs = alerts_for(rec, {"spike_alert": True, "current_hourly_usd": Decimal("2"), "avg_prev_24h_usd": Decimal("1")})
    assert len(msgs) == 2 and "+$250.00/mes" in msgs[0] and "supera +20%" in msgs[1]
