from __future__ import annotations

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from backend.app.api.deps import get_current_user
from backend.app.db.session import get_db
from backend.app.policy import AuthenticatedUser
from backend.app.schemas.domain import (
    PatientCreateRequest,
    PatientDetailResponse,
    PatientListResponse,
    PatientUpdateRequest,
)
from backend.app.services.patient_service import (
    create_patient,
    get_patient_detail,
    list_patients,
    update_patient,
)

router = APIRouter(prefix="/api/patients", tags=["patients"])


@router.get("", response_model=PatientListResponse)
def get_patients_route(
    q: str | None = Query(default=None),
    primary_clinician: str | None = Query(default=None),
    has_allergies: bool | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=15, ge=1, le=100),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PatientListResponse:
    return list_patients(
        db,
        current_user,
        q=q,
        primary_clinician=primary_clinician,
        has_allergies=has_allergies,
        page=page,
        page_size=page_size,
        via="ui",
    )


@router.post(
    "", response_model=PatientDetailResponse, status_code=status.HTTP_201_CREATED
)
def create_patient_route(
    body: PatientCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PatientDetailResponse:
    return create_patient(db, current_user, body)


@router.get("/{patient_code}", response_model=PatientDetailResponse)
def get_patient_detail_route(
    patient_code: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PatientDetailResponse:
    return get_patient_detail(db, current_user, patient_code, via="ui")


@router.patch("/{patient_code}", response_model=PatientDetailResponse)
def update_patient_route(
    patient_code: str,
    body: PatientUpdateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PatientDetailResponse:
    return update_patient(db, current_user, patient_code, body)
