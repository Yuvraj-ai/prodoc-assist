from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from backend.app.db.models import User

RoleLiteral = Literal["admin", "front_desk", "clinician"]
ViaLiteral = Literal["ui", "assistant"]


class AuthenticatedUser(BaseModel):
    model_config = ConfigDict(frozen=True, from_attributes=True)

    id: int
    key: str
    email: str
    name: str
    role: RoleLiteral
    specialty: str | None = None
    room_number: str | None = None

    @classmethod
    def from_orm_user(cls, user: User) -> AuthenticatedUser:
        return cls.model_validate(user)


class UserCapabilities(BaseModel):
    model_config = ConfigDict(frozen=True)

    can_create_patient: bool
    can_edit_patient: bool
    can_book_any_clinician: bool
    can_complete_appointment: bool
    can_view_audit: bool


class SessionResponse(BaseModel):
    user: AuthenticatedUser
    capabilities: UserCapabilities


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    password: str = Field(min_length=1, max_length=200)


class DemoLoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_key: str = Field(min_length=2, max_length=32)


class LogoutResponse(BaseModel):
    ok: bool = True


class HealthResponse(BaseModel):
    status: str
    db: str
    time_ist: str
