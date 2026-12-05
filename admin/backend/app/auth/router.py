from datetime import datetime, timezone

from fastapi import APIRouter, Request, Response
from jwt import ExpiredSignatureError, InvalidTokenError
from pydantic import BaseModel, Field

from .. import config, security
from ..db import engine
from ..limiter import limiter
from . import service
from .service import AuthError

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginBody(BaseModel):
    username: str = Field(min_length=1, max_length=150)
    password: str = Field(min_length=1, max_length=256)


class ChangePasswordBody(BaseModel):
    username: str = Field(min_length=1, max_length=150)
    currentPassword: str = Field(min_length=1, max_length=256)
    newPassword: str = Field(min_length=1, max_length=256)


def _client(request):
    return {"ip": request.client.host if request.client else None,
            "user_agent": request.headers.get("user-agent")}


def _set_refresh_cookie(response, raw, expires_at):
    max_age = max(0, int((expires_at - datetime.now(timezone.utc)).total_seconds()))
    response.set_cookie(
        config.REFRESH_COOKIE, raw, max_age=max_age, path=config.REFRESH_COOKIE_PATH,
        httponly=True, secure=config.REFRESH_COOKIE_SECURE, samesite="strict",
    )


@router.post("/login")
@limiter.limit(config.LOGIN_RATE_LIMIT)
def login(request: Request, response: Response, body: LoginBody):
    with engine.connect() as conn:
        account, access, raw, expires_at = service.login(conn, body.username, body.password, **_client(request))
    if access is None:
        # First login with a one-time password: no session until the password is changed.
        return {"success": True, "data": {"passwordChangeRequired": True, "user": account.public()}}
    _set_refresh_cookie(response, raw, expires_at)
    return {"success": True, "data": {"accessToken": access, "user": account.public()}}


@router.post("/change-password")
@limiter.limit(config.LOGIN_RATE_LIMIT)
def change_password(request: Request, response: Response, body: ChangePasswordBody):
    with engine.connect() as conn:
        account, access, raw, expires_at = service.change_password(
            conn, body.username, body.currentPassword, body.newPassword, **_client(request))
    _set_refresh_cookie(response, raw, expires_at)
    return {"success": True, "data": {"accessToken": access, "user": account.public()}}


@router.post("/refresh")
def refresh(request: Request, response: Response):
    with engine.connect() as conn:
        account, access, raw, expires_at = service.refresh(conn, request.cookies.get(config.REFRESH_COOKIE),
                                                           **_client(request))
    _set_refresh_cookie(response, raw, expires_at)
    return {"success": True, "data": {"accessToken": access, "user": account.public()}}


@router.post("/logout")
def logout(request: Request, response: Response):
    with engine.connect() as conn:
        service.logout(conn, request.cookies.get(config.REFRESH_COOKIE), **_client(request))
    response.delete_cookie(config.REFRESH_COOKIE, path=config.REFRESH_COOKIE_PATH,
                           secure=config.REFRESH_COOKIE_SECURE, httponly=True, samesite="strict")
    return {"success": True, "message": "Déconnexion effectuée"}


@router.get("/me")
def me(request: Request):
    header = request.headers.get("authorization", "")
    if not header.startswith("Bearer "):
        raise AuthError(401, "AUTHENTICATION_ERROR", "Token d'authentification manquant")
    try:
        claims = security.decode_access_token(header[7:])
    except ExpiredSignatureError:
        raise AuthError(401, "AUTHENTICATION_ERROR", "Session expirée — veuillez vous reconnecter")
    except InvalidTokenError:
        raise AuthError(401, "AUTHENTICATION_ERROR", "Token invalide")
    return {"success": True, "data": claims}
