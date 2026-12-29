"""Autenticación con Supabase Auth: valida el access token (JWT) y exige membresía FinOps."""
from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_session

_bearer = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class AuthUser:
    id: UUID
    email: str | None
    role: str  # viewer | admin


@lru_cache
def _jwks_client() -> jwt.PyJWKClient:
    base = get_settings().supabase_url.rstrip("/")
    return jwt.PyJWKClient(f"{base}/auth/v1/.well-known/jwks.json", cache_keys=True, lifespan=600)


def decode_supabase_token(token: str) -> dict:
    settings = get_settings()
    issuer = f"{settings.supabase_url.rstrip('/')}/auth/v1"
    options = {"require": ["exp", "sub"]}
    if settings.supabase_jwt_secret:
        return jwt.decode(
            token, settings.supabase_jwt_secret, algorithms=["HS256"], audience="authenticated",
            issuer=issuer, options=options,
        )
    key = _jwks_client().get_signing_key_from_jwt(token)
    return jwt.decode(
        token, key.key, algorithms=["ES256", "RS256"], audience="authenticated", issuer=issuer, options=options
    )


def current_member(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    session: Session = Depends(get_session),
) -> AuthUser:
    if credentials is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Falta el token de Supabase", {"WWW-Authenticate": "Bearer"})
    try:
        claims = decode_supabase_token(credentials.credentials)
        user_id = UUID(claims["sub"])
    except (jwt.PyJWTError, ValueError, KeyError) as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token inválido", {"WWW-Authenticate": "Bearer"}) from exc

    role = session.execute(
        text("SELECT role FROM public.finops_members WHERE user_id = :uid AND NOT must_change_password"), {"uid": user_id}
    ).scalar()
    if role is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "El usuario no es miembro de la plataforma FinOps")
    return AuthUser(id=user_id, email=claims.get("email"), role=role)
