from __future__ import annotations

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from backend.app.api.deps import get_current_user
from backend.app.core.security import clear_session_cookie, set_session_cookie
from backend.app.db.session import get_db
from backend.app.policy import AuthenticatedUser
from backend.app.schemas.auth import (
    DemoLoginRequest,
    LoginRequest,
    LogoutResponse,
    SessionResponse,
)
from backend.app.services.auth_service import (
    authenticate_demo_persona,
    authenticate_with_password,
    serialize_session_user,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/login", response_model=SessionResponse)
def login(
    body: LoginRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> SessionResponse:
    auth_user, token = authenticate_with_password(db, str(body.email), body.password)
    set_session_cookie(response, token)
    return serialize_session_user(auth_user)


@router.post("/demo-login", response_model=SessionResponse)
def demo_login(
    body: DemoLoginRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> SessionResponse:
    auth_user, token = authenticate_demo_persona(db, body.user_key)
    set_session_cookie(response, token)
    return serialize_session_user(auth_user)


@router.post("/logout", response_model=LogoutResponse)
def logout(response: Response) -> LogoutResponse:
    clear_session_cookie(response)
    return LogoutResponse(ok=True)


@router.get("/me", response_model=SessionResponse)
def me(
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> SessionResponse:
    return serialize_session_user(current_user)
