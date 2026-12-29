from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import text

from backend.app.db.session import session_scope
from backend.app.schemas.auth import HealthResponse

router = APIRouter(prefix="/api", tags=["health"])
IST = ZoneInfo("Asia/Kolkata")


class HealthEchoRequest(BaseModel):
    ping: str = "pong"


class HealthEchoResponse(BaseModel):
    status: str
    echo: str


@router.get("/health", response_model=HealthResponse)
def get_health() -> HealthResponse:
    with session_scope() as db:
        db.execute(text("SELECT 1"))
    return HealthResponse(
        status="ok",
        db="connected",
        time_ist=datetime.now(IST).isoformat(),
    )


@router.post("/health", response_model=HealthEchoResponse)
def post_health_echo(payload: HealthEchoRequest) -> HealthEchoResponse:
    return HealthEchoResponse(status="ok", echo=payload.ping)
