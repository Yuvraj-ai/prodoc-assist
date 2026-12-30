from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from backend.app.api.deps import get_current_user
from backend.app.db.session import get_db
from backend.app.policy import AuthenticatedUser
from backend.app.schemas.domain import DashboardSummaryResponse
from backend.app.services.dashboard_service import get_dashboard_summary

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("/summary", response_model=DashboardSummaryResponse)
def get_dashboard_summary_route(
    target_date: date | None = Query(default=None, alias="date"),
    window: str = Query(default="7d", pattern=r"^(7d|30d)$"),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DashboardSummaryResponse:
    return get_dashboard_summary(
        db, current_user, target_date=target_date, window=window
    )
