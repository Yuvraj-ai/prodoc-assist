from __future__ import annotations

from fastapi import FastAPI

from backend.app.api.appointments import router as appointments_router
from backend.app.api.audit import router as audit_router
from backend.app.api.auth import router as auth_router
from backend.app.api.chat import router as chat_router
from backend.app.api.clinicians import router as clinicians_router
from backend.app.api.dashboard import router as dashboard_router
from backend.app.api.documents import router as documents_router
from backend.app.api.health import router as health_router
from backend.app.api.patients import router as patients_router
from backend.app.core.errors import register_exception_handlers
from backend.app.core.logging import RequestContextAndCsrfMiddleware, configure_logging


def create_app() -> FastAPI:
    configure_logging()
    app = FastAPI(
        title="Prodoc AI Patient Management API",
        version="2.0.0",
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
    )
    app.add_middleware(RequestContextAndCsrfMiddleware)
    register_exception_handlers(app)
    app.include_router(health_router)
    app.include_router(auth_router)
    app.include_router(clinicians_router)
    app.include_router(dashboard_router)
    app.include_router(patients_router)
    app.include_router(appointments_router)
    app.include_router(documents_router)
    app.include_router(chat_router)
    app.include_router(audit_router)

    @app.get("/health", include_in_schema=False)
    def silent_root_health_stub() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/v1/models", include_in_schema=False)
    def silent_local_models_stub() -> dict[str, list[object]]:
        return {"data": []}

    return app


app = create_app()
