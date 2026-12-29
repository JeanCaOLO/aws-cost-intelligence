"""Sesiones boto3 de las cuentas que se sincronizan directamente (propia y miembros por rol asumido)."""
from __future__ import annotations

import boto3

from app.config import get_settings


def member_session(role_arn: str) -> boto3.Session:
    """Sesión temporal (1 h) con el rol de solo lectura de otra cuenta; no usa llaves permanentes."""
    s = get_settings()
    creds = boto3.client("sts", region_name=s.aws_region).assume_role(
        RoleArn=role_arn,
        RoleSessionName="finops-direct-sync",
        **({"ExternalId": s.member_role_external_id} if s.member_role_external_id else {}),
    )["Credentials"]
    return boto3.Session(
        aws_access_key_id=creds["AccessKeyId"],
        aws_secret_access_key=creds["SecretAccessKey"],
        aws_session_token=creds["SessionToken"],
        region_name=s.aws_region,
    )
