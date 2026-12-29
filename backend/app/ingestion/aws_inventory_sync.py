"""Inventario de recursos de una cuenta AWS (credenciales directas o rol asumido).

Recolecta los recursos que más pesan en la factura — EC2, EBS, NAT Gateway, Elastic IP, RDS/Aurora,
Lambda, balanceadores y S3 — con su configuración, etiquetas y CPU promedio de 7 días (EC2/RDS),
y los guarda en ``resources_inventory``. Los recursos de la cuenta que ya no aparecen se eliminan.

Uso:  python -m app.ingestion.aws_inventory_sync --regions us-east-2,us-west-2,us-east-1
      (sin --regions usa las regiones con costo en Cost Explorer de los últimos 90 días)
"""
from __future__ import annotations

import argparse
import json
import logging
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable, Iterable

import boto3
import psycopg
from botocore.exceptions import BotoCoreError, ClientError

from app.aws_session import member_session
from app.config import get_settings

log = logging.getLogger(__name__)


@dataclass
class Resource:
    account_id: str
    region: str
    service_code: str
    resource_type: str
    resource_arn: str
    resource_id: str
    state: str | None
    config: dict[str, Any] = field(default_factory=dict)
    tags: dict[str, str] = field(default_factory=dict)
    utilization: dict[str, Any] = field(default_factory=dict)


def _tags(items: Iterable[dict] | None) -> dict[str, str]:
    return {t["Key"]: t.get("Value", "") for t in (items or []) if "Key" in t}


def _json_safe(value: Any) -> Any:
    return json.loads(json.dumps(value, default=str))


def _cpu_avg(cw, namespace: str, dim: str, ident: str) -> dict[str, Any]:
    end = datetime.now(timezone.utc)
    try:
        pts = cw.get_metric_statistics(
            Namespace=namespace, MetricName="CPUUtilization", Dimensions=[{"Name": dim, "Value": ident}],
            StartTime=end - timedelta(days=7), EndTime=end, Period=86400, Statistics=["Average", "Maximum"],
        )["Datapoints"]
    except (ClientError, BotoCoreError):
        return {}
    if not pts:
        return {}
    return {
        "cpu_avg_7d_pct": round(sum(p["Average"] for p in pts) / len(pts), 2),
        "cpu_max_7d_pct": round(max(p["Maximum"] for p in pts), 2),
    }


def collect_ec2(s: boto3.Session, acct: str, region: str) -> list[Resource]:
    ec2, cw = s.client("ec2", region_name=region), s.client("cloudwatch", region_name=region)
    out: list[Resource] = []
    for page in ec2.get_paginator("describe_instances").paginate():
        for res in page["Reservations"]:
            for i in res["Instances"]:
                iid = i["InstanceId"]
                state = i["State"]["Name"]
                if state == "terminated":
                    continue
                out.append(Resource(
                    acct, region, "AmazonEC2", "ec2:instance", f"arn:aws:ec2:{region}:{acct}:instance/{iid}", iid, state,
                    {"instance_type": i.get("InstanceType"), "platform": i.get("PlatformDetails"),
                     "lifecycle": i.get("InstanceLifecycle", "on-demand"), "launch_time": i.get("LaunchTime"),
                     "az": i.get("Placement", {}).get("AvailabilityZone"), "private_ip": i.get("PrivateIpAddress")},
                    _tags(i.get("Tags")),
                    _cpu_avg(cw, "AWS/EC2", "InstanceId", iid) if state == "running" else {},
                ))
    for page in ec2.get_paginator("describe_volumes").paginate():
        for v in page["Volumes"]:
            vid = v["VolumeId"]
            out.append(Resource(
                acct, region, "AmazonEC2", "ec2:volume", f"arn:aws:ec2:{region}:{acct}:volume/{vid}", vid, v["State"],
                {"volume_type": v.get("VolumeType"), "size_gb": v.get("Size"), "iops": v.get("Iops"),
                 "throughput": v.get("Throughput"), "encrypted": v.get("Encrypted"),
                 "attached_to": [a.get("InstanceId") for a in v.get("Attachments", [])],
                 "orphan": v["State"] == "available", "create_time": v.get("CreateTime")},
                _tags(v.get("Tags")),
            ))
    for page in ec2.get_paginator("describe_nat_gateways").paginate():
        for n in page["NatGateways"]:
            if n["State"] in ("deleted", "deleting"):
                continue
            nid = n["NatGatewayId"]
            out.append(Resource(
                acct, region, "AmazonVPC", "ec2:natgateway", f"arn:aws:ec2:{region}:{acct}:natgateway/{nid}", nid,
                n["State"], {"vpc_id": n.get("VpcId"), "subnet_id": n.get("SubnetId"),
                             "connectivity": n.get("ConnectivityType"), "create_time": n.get("CreateTime")},
                _tags(n.get("Tags")),
            ))
    for a in ec2.describe_addresses().get("Addresses", []):
        aid = a.get("AllocationId") or a.get("PublicIp")
        attached = bool(a.get("AssociationId"))
        out.append(Resource(
            acct, region, "AmazonVPC", "ec2:elastic-ip", f"arn:aws:ec2:{region}:{acct}:elastic-ip/{aid}", aid,
            "in-use" if attached else "unattached",
            {"public_ip": a.get("PublicIp"), "instance_id": a.get("InstanceId"),
             "network_interface_id": a.get("NetworkInterfaceId")},
            _tags(a.get("Tags")),
        ))
    return out


def collect_rds(s: boto3.Session, acct: str, region: str) -> list[Resource]:
    rds, cw = s.client("rds", region_name=region), s.client("cloudwatch", region_name=region)
    out: list[Resource] = []
    for page in rds.get_paginator("describe_db_instances").paginate():
        for d in page["DBInstances"]:
            ident = d["DBInstanceIdentifier"]
            out.append(Resource(
                acct, region, "AmazonRDS", "rds:db", d["DBInstanceArn"], ident, d.get("DBInstanceStatus"),
                {"instance_class": d.get("DBInstanceClass"), "engine": d.get("Engine"),
                 "engine_version": d.get("EngineVersion"), "multi_az": d.get("MultiAZ"),
                 "storage_type": d.get("StorageType"), "allocated_storage_gb": d.get("AllocatedStorage"),
                 "cluster": d.get("DBClusterIdentifier"), "publicly_accessible": d.get("PubliclyAccessible")},
                _tags(d.get("TagList")),
                _cpu_avg(cw, "AWS/RDS", "DBInstanceIdentifier", ident) if d.get("DBInstanceStatus") == "available" else {},
            ))
    for page in rds.get_paginator("describe_db_clusters").paginate():
        for c in page["DBClusters"]:
            sv2 = c.get("ServerlessV2ScalingConfiguration") or {}
            out.append(Resource(
                acct, region, "AmazonRDS", "rds:cluster", c["DBClusterArn"], c["DBClusterIdentifier"], c.get("Status"),
                {"engine": c.get("Engine"), "engine_version": c.get("EngineVersion"), "engine_mode": c.get("EngineMode"),
                 "members": [m["DBInstanceIdentifier"] for m in c.get("DBClusterMembers", [])],
                 "serverless_v2_min_acu": sv2.get("MinCapacity"), "serverless_v2_max_acu": sv2.get("MaxCapacity"),
                 "storage_type": c.get("StorageType")},
                _tags(c.get("TagList")),
            ))
    return out


def collect_lambda(s: boto3.Session, acct: str, region: str) -> list[Resource]:
    lam = s.client("lambda", region_name=region)
    out: list[Resource] = []
    for page in lam.get_paginator("list_functions").paginate():
        for f in page["Functions"]:
            out.append(Resource(
                acct, region, "AWSLambda", "lambda:function", f["FunctionArn"], f["FunctionName"],
                f.get("State", "Active"),
                {"runtime": f.get("Runtime"), "memory_mb": f.get("MemorySize"), "timeout_s": f.get("Timeout"),
                 "architectures": f.get("Architectures"), "last_modified": f.get("LastModified")},
            ))
    return out


def collect_elb(s: boto3.Session, acct: str, region: str) -> list[Resource]:
    elb = s.client("elbv2", region_name=region)
    out: list[Resource] = []
    for page in elb.get_paginator("describe_load_balancers").paginate():
        for lb in page["LoadBalancers"]:
            out.append(Resource(
                acct, region, "AWSELB", f"elb:{lb.get('Type', 'application')}", lb["LoadBalancerArn"],
                lb["LoadBalancerName"], lb.get("State", {}).get("Code"),
                {"scheme": lb.get("Scheme"), "vpc_id": lb.get("VpcId"), "dns_name": lb.get("DNSName")},
            ))
    return out


def collect_s3(s: boto3.Session, acct: str) -> list[Resource]:
    s3 = s.client("s3")
    out: list[Resource] = []
    for b in s3.list_buckets().get("Buckets", []):
        name = b["Name"]
        try:
            region = s3.get_bucket_location(Bucket=name).get("LocationConstraint") or "us-east-1"
        except (ClientError, BotoCoreError):
            region = "unknown"
        out.append(Resource(acct, region, "AmazonS3", "s3:bucket", f"arn:aws:s3:::{name}", name, "active",
                            {"creation_date": b.get("CreationDate")}))
    return out


REGIONAL: list[Callable[[boto3.Session, str, str], list[Resource]]] = [
    collect_ec2, collect_rds, collect_lambda, collect_elb,
]


def tags_by_arn(session: boto3.Session, region: str) -> dict[str, dict[str, str]]:
    """Etiquetas de todos los recursos de la región (Resource Groups Tagging API).

    Las listas de Lambda y S3 no traen etiquetas; esta API las da todas en pocas llamadas.
    """
    out: dict[str, dict[str, str]] = {}
    tagging = session.client("resourcegroupstaggingapi", region_name=region)
    for page in tagging.get_paginator("get_resources").paginate(ResourcesPerPage=100):
        for item in page["ResourceTagMappingList"]:
            out[item["ResourceARN"]] = _tags(item.get("Tags"))
    return out


def collect(session: boto3.Session, account_id: str, regions: Iterable[str]) -> tuple[list[Resource], list[str]]:
    resources: list[Resource] = []
    errors: list[str] = []
    tags: dict[str, dict[str, str]] = {}
    for region in regions:
        for fn in REGIONAL:
            try:
                resources.extend(fn(session, account_id, region))
            except (ClientError, BotoCoreError) as exc:
                errors.append(f"{fn.__name__}@{region}: {exc}")
        try:
            tags.update(tags_by_arn(session, region))
        except (ClientError, BotoCoreError) as exc:
            errors.append(f"tags@{region}: {exc}")
    try:
        resources.extend(collect_s3(session, account_id))
    except (ClientError, BotoCoreError) as exc:
        errors.append(f"collect_s3: {exc}")
    for r in resources:
        if r.resource_arn in tags:
            r.tags = {**tags[r.resource_arn], **r.tags}
    return resources, errors


def regions_with_cost(session: boto3.Session, days: int = 90) -> list[str]:
    ce = session.client("ce", region_name="us-east-1")
    end = date.today() + timedelta(days=1)
    resp = ce.get_cost_and_usage(
        TimePeriod={"Start": (end - timedelta(days=days)).isoformat(), "End": end.isoformat()},
        Granularity="MONTHLY", Metrics=["UnblendedCost"], GroupBy=[{"Type": "DIMENSION", "Key": "REGION"}],
    )
    totals: dict[str, float] = {}
    for r in resp["ResultsByTime"]:
        for g in r["Groups"]:
            totals[g["Keys"][0]] = totals.get(g["Keys"][0], 0.0) + float(g["Metrics"]["UnblendedCost"]["Amount"])
    return sorted(k for k, v in totals.items() if v >= 0.01 and "-" in k)


def store(pg: psycopg.Connection, account_id: str, resources: list[Resource]) -> dict[str, int]:
    """Upsert por ARN y borrado de lo que ya no existe en la cuenta (en una transacción)."""
    with pg.transaction():
        started = pg.execute("SELECT NOW()").fetchone()[0]
        for r in resources:
            pg.execute(
                """INSERT INTO public.resources_inventory (account_id, region, service_code, resource_type, resource_arn,
                       resource_id, state, config, tags, utilization_metrics, last_seen_at)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb, %s::jsonb, NOW())
                   ON CONFLICT (resource_arn) DO UPDATE SET state = EXCLUDED.state, config = EXCLUDED.config,
                       tags = EXCLUDED.tags, utilization_metrics = EXCLUDED.utilization_metrics,
                       region = EXCLUDED.region, last_seen_at = NOW()""",
                (r.account_id, r.region, r.service_code, r.resource_type, r.resource_arn, r.resource_id, r.state,
                 json.dumps(_json_safe(r.config)), json.dumps(r.tags), json.dumps(r.utilization)),
            )
        gone = pg.execute(
            "DELETE FROM public.resources_inventory WHERE account_id = %s AND last_seen_at < %s",
            (account_id, started),
        ).rowcount
    return {"upserted": len(resources), "removed": gone}


def sync(regions: list[str] | None = None, session: boto3.Session | None = None) -> dict[str, Any]:
    session = session or boto3.Session()
    account_id = session.client("sts").get_caller_identity()["Account"]
    regions = regions or regions_with_cost(session) or [get_settings().aws_region]
    resources, errors = collect(session, account_id, regions)
    with psycopg.connect(get_settings().psycopg_dsn) as pg:
        exists = pg.execute("SELECT 1 FROM public.aws_accounts WHERE account_id = %s", (account_id,)).fetchone()
        if not exists:
            raise RuntimeError(f"La cuenta {account_id} no está en aws_accounts; corre antes cost_explorer_sync u org_inventory_sync")
        result = store(pg, account_id, resources)
    by_type: dict[str, int] = {}
    for r in resources:
        by_type[r.resource_type] = by_type.get(r.resource_type, 0) + 1
    return {"account_id": account_id, "regions": regions, **result, "by_type": by_type, "errors": errors}


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--regions", help="lista separada por comas; por defecto, las regiones con costo")
    ap.add_argument("--role-arn", help="rol de solo lectura de otra cuenta; por defecto, las credenciales propias")
    args = ap.parse_args()
    session = member_session(args.role_arn) if args.role_arn else None
    regions = [r.strip() for r in args.regions.split(",")] if args.regions else None
    log.info("Inventario: %s", sync(regions, session))


if __name__ == "__main__":
    main()
