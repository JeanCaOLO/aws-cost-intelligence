"""Sincroniza las cuentas de la AWS Organization en ``aws_accounts``.

``organizations:ListAccounts`` solo responde en la cuenta de administración (o en una cuenta
administradora delegada), por eso el host asume ``FINOPS_ORG_READER_ROLE_ARN`` si está definido.
Las etiquetas de la cuenta ``environment`` y ``business-unit`` alimentan las columnas homónimas.

Uso:
    python -m app.ingestion.org_inventory_sync
"""
from __future__ import annotations

import json
import logging
from collections.abc import Iterable
from typing import Any

import boto3
import psycopg

from app.config import get_settings

log = logging.getLogger(__name__)

UPSERT_SQL = """
    INSERT INTO aws_accounts (account_id, account_name, email, environment, business_unit, role_arn, is_active, last_synced_at)
    VALUES (%(account_id)s, %(account_name)s, %(email)s, %(environment)s, %(business_unit)s, %(role_arn)s, %(is_active)s, NOW())
    ON CONFLICT (account_id) DO UPDATE SET
        account_name = EXCLUDED.account_name,
        email = EXCLUDED.email,
        environment = COALESCE(EXCLUDED.environment, aws_accounts.environment),
        business_unit = COALESCE(EXCLUDED.business_unit, aws_accounts.business_unit),
        role_arn = EXCLUDED.role_arn,
        is_active = EXCLUDED.is_active,
        last_synced_at = NOW()
"""


def organizations_client():
    settings = get_settings()
    if not settings.org_reader_role_arn:
        return boto3.client("organizations", region_name=settings.aws_region)
    creds = boto3.client("sts", region_name=settings.aws_region).assume_role(
        RoleArn=settings.org_reader_role_arn,
        RoleSessionName="finops-org-sync",
        **({"ExternalId": settings.member_role_external_id} if settings.member_role_external_id else {}),
    )["Credentials"]
    return boto3.client(
        "organizations",
        region_name=settings.aws_region,
        aws_access_key_id=creds["AccessKeyId"],
        aws_secret_access_key=creds["SecretAccessKey"],
        aws_session_token=creds["SessionToken"],
    )


def to_account_rows(accounts: Iterable[dict[str, Any]], tags_by_account: dict[str, dict[str, str]], role_name: str) -> list[dict]:
    rows = []
    for acc in accounts:
        tags = tags_by_account.get(acc["Id"], {})
        rows.append({
            "account_id": acc["Id"],
            "account_name": acc["Name"][:128],
            "email": acc.get("Email"),
            "environment": tags.get("environment"),
            "business_unit": tags.get("business-unit"),
            "role_arn": f"arn:aws:iam::{acc['Id']}:role/{role_name}",
            # ACTIVE/SUSPENDED (Status) o el nuevo campo State (ACTIVE, SUSPENDED, PENDING_CLOSURE, CLOSED)
            "is_active": (acc.get("State") or acc.get("Status")) == "ACTIVE",
        })
    return rows


def sync(pg_dsn: str | None = None) -> dict[str, int]:
    settings = get_settings()
    org = organizations_client()
    accounts = [a for page in org.get_paginator("list_accounts").paginate() for a in page["Accounts"]]
    tags_by_account: dict[str, dict[str, str]] = {}
    for acc in accounts:
        pages = org.get_paginator("list_tags_for_resource").paginate(ResourceId=acc["Id"])
        tags_by_account[acc["Id"]] = {t["Key"]: t["Value"] for page in pages for t in page["Tags"]}

    rows = to_account_rows(accounts, tags_by_account, settings.member_role_name)
    with psycopg.connect(pg_dsn or settings.psycopg_dsn) as pg, pg.transaction(), pg.cursor() as cur:
        cur.executemany(UPSERT_SQL, rows)
    result = {"accounts": len(rows), "active": sum(r["is_active"] for r in rows)}
    log.info("Organization sync: %s", result)
    return result


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    print(json.dumps(sync(), indent=2))


if __name__ == "__main__":
    main()
