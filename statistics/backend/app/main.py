"""Statistics service (Python). Same /api/stats contract as the former Node service.

Run from statistics/backend:  .venv/Scripts/uvicorn app.main:app --port 3002
"""
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from .auth import ApiError
from .stats import router

app = FastAPI(title="BCS Statistics", version="1.0.0", docs_url="/api/stats/docs", openapi_url="/api/stats/openapi.json")
app.include_router(router)


def _error(status, code, message):
    return JSONResponse(status_code=status, content={"success": False, "error": {"code": code, "message": message}})


@app.exception_handler(ApiError)
def api_error(_request: Request, exc: ApiError):
    return _error(exc.status, exc.code, exc.message)


@app.exception_handler(RequestValidationError)
def validation_error(_request: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    field = ".".join(str(p) for p in first.get("loc", [])[1:]) or "requête"
    return _error(400, "VALIDATION_ERROR", f"Paramètre invalide : {field}")


@app.get("/health")
def health():
    return {"status": "ok", "service": "BCS Statistics"}
