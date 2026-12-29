from __future__ import annotations

from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


class AppError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        status_code: int = 400,
        fields: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.fields = fields or {}


class PolicyDeniedError(AppError):
    def __init__(
        self,
        message: str = "You do not have permission to perform this action.",
        *,
        anti_probe_not_found: bool = False,
    ) -> None:
        if anti_probe_not_found:
            super().__init__(
                code="NOT_FOUND",
                message="Record not found or you do not have access.",
                status_code=404,
            )
        else:
            super().__init__(code="FORBIDDEN", message=message, status_code=403)


def error_payload(
    code: str, message: str, fields: dict[str, str] | None = None
) -> dict[str, Any]:
    return {"code": code, "message": message, "fields": fields or {}}


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(_req: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=error_payload(exc.code, exc.message, exc.fields),
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        _req: Request, exc: RequestValidationError
    ) -> JSONResponse:
        fields: dict[str, str] = {}
        for err in exc.errors():
            loc = [str(part) for part in err.get("loc", ()) if part != "body"]
            key = ".".join(loc) if loc else "request"
            fields[key] = err.get("msg", "Invalid value")
        return JSONResponse(
            status_code=422,
            content=error_payload(
                "VALIDATION_ERROR",
                "Please check the highlighted fields and try again.",
                fields,
            ),
        )

    @app.exception_handler(HTTPException)
    async def handle_http_exception(_req: Request, exc: HTTPException) -> JSONResponse:
        code_map = {
            401: "UNAUTHORIZED",
            403: "FORBIDDEN",
            404: "NOT_FOUND",
            409: "CONFLICT",
            415: "UNSUPPORTED_MEDIA_TYPE",
            429: "RATE_LIMITED",
        }
        code = code_map.get(exc.status_code, "HTTP_ERROR")
        msg = exc.detail if isinstance(exc.detail, str) else "Request failed."
        return JSONResponse(
            status_code=exc.status_code,
            content=error_payload(code, msg),
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(_req: Request, _exc: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=500,
            content=error_payload(
                "INTERNAL_ERROR",
                "An unexpected server error occurred.",
            ),
        )
