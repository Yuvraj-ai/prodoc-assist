from __future__ import annotations

import logging
import time
import uuid

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from backend.app.core.errors import error_payload

logger = logging.getLogger("prodoc.http")

STATE_CHANGING_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})


def configure_logging() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    )


class RequestContextAndCsrfMiddleware(BaseHTTPMiddleware):
    async def dispatch(
        self, request: Request, call_next: RequestResponseEndpoint
    ) -> Response:
        req_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:16]
        request.state.request_id = req_id
        t0 = time.monotonic()

        if request.method in STATE_CHANGING_METHODS and request.url.path.startswith("/api/"):
            content_type = (request.headers.get("content-type") or "").lower()
            if not content_type.startswith("application/json"):
                res = JSONResponse(
                    status_code=415,
                    content=error_payload(
                        "UNSUPPORTED_MEDIA_TYPE",
                        "State-changing API requests require Content-Type: application/json.",
                    ),
                )
                res.headers["X-Request-ID"] = req_id
                return res

        response = await call_next(request)
        duration_ms = int((time.monotonic() - t0) * 1000)
        response.headers["X-Request-ID"] = req_id
        # Never log headers, cookies, query strings with PII, or connection strings
        logger.info(
            "rid=%s method=%s path=%s status=%s duration_ms=%d",
            req_id,
            request.method,
            request.url.path,
            response.status_code,
            duration_ms,
        )
        return response
