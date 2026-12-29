from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter
from sqlalchemy import text

from backend.app.db.session import session_scope

router = APIRouter(prefix="/api", tags=["health"])
IST = ZoneInfo("Asia/Kolkata")


@router.get("/health")
def get_health() -> dict[str, str]:
    with session_scope() as db:
        db.execute(text("SELECT 1"))
    return {
        "status": "ok",
        "db": "connected",
        "time_ist": datetime.now(IST).isoformat(),
    }


@router.post("/health")
def post_health_echo(payload: dict[str, str]) -> dict[str, str]:
    return {"status": "ok", "echo": payload.get("ping", "pong")}
