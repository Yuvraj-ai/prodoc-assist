from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy.orm import Session

from backend.app.api.deps import get_current_user
from backend.app.core.security import clear_session_cookie, set_session_cookie
from backend.app.db.session import get_db
from backend.app.policy import AuthenticatedUser
from backend.app.services.auth_service import (
    authenticate_demo_persona,
    authenticate_with_password,
    serialize_session_user,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    password: str = Field(min_length=1, max_length=200)


class DemoLoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    user_key: str = Field(min_length=2, max_length=32)


@router.post("/login")
def login(
    body: LoginRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    auth_user, token = authenticate_with_password(db, str(body.email), body.password)
    set_session_cookie(response, token)
    return serialize_session_user(auth_user)


@router.post("/demo-login")
def demo_login(
    body: DemoLoginRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    auth_user, token = authenticate_demo_persona(db, body.user_key)
    set_session_cookie(response, token)
    return serialize_session_user(auth_user)


@router.post("/logout")
def logout(response: Response) -> dict[str, bool]:
    clear_session_cookie(response)
    return {"ok": True}


@router.get("/me")
def me(current_user: AuthenticatedUser = Depends(get_current_user)) -> dict[str, Any]:
    return serialize_session_user(current_user)
