"""Administration service. Phase 3 ships only the central authentication endpoints.

Run from admin/backend:  .venv/Scripts/uvicorn app.main:app --port 3003
"""
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded

from .auth.router import router as auth_router
from .auth.service import AuthError
from .limiter import limiter

app = FastAPI(title="BCS Administration", version="0.1.0", docs_url="/api/admin/docs", openapi_url="/api/admin/openapi.json")
app.state.limiter = limiter
app.include_router(auth_router)


def _error(status, code, message):
    # Same error shape as the Births API, which the frontends already handle.
    return JSONResponse(status_code=status, content={"success": False, "error": {"code": code, "message": message}})


@app.exception_handler(AuthError)
def auth_error(_request: Request, exc: AuthError):
    return _error(exc.status, exc.code, exc.message)


@app.exception_handler(RequestValidationError)
def validation_error(_request: Request, exc: RequestValidationError):
    return _error(400, "VALIDATION_ERROR", "Identifiants requis")


@app.exception_handler(RateLimitExceeded)
def rate_limited(_request: Request, _exc: RateLimitExceeded):
    return _error(429, "RATE_LIMITED", "Trop de tentatives de connexion. Veuillez réessayer dans 15 minutes.")


@app.get("/health")
def health():
    return {"status": "ok", "service": "BCS Administration"}
