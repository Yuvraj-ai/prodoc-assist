from __future__ import annotations

from fastapi import FastAPI

from backend.app.api.health import router as health_router
from backend.app.core.errors import register_exception_handlers
from backend.app.core.logging import RequestContextAndCsrfMiddleware, configure_logging


def create_app() -> FastAPI:
    configure_logging()
    app = FastAPI(
        title="Prodoc AI Patient Management API",
        version="1.0.0",
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
    )
    app.add_middleware(RequestContextAndCsrfMiddleware)
    register_exception_handlers(app)
    app.include_router(health_router)
    return app


app = create_app()
