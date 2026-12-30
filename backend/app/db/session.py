from __future__ import annotations

from collections.abc import Generator
from contextlib import contextmanager
from functools import lru_cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool

from backend.app.core.config import get_settings


@lru_cache(maxsize=2)
def get_engine(*, direct: bool = False) -> Engine:
    settings = get_settings()
    url = settings.database_url_direct if direct else settings.database_url
    if not url:
        raise RuntimeError("DATABASE_URL is not configured.")
    return create_engine(
        url,
        poolclass=NullPool,
        connect_args={"prepare_threshold": None},
        future=True,
    )


def get_session_factory(*, direct: bool = False) -> sessionmaker[Session]:
    return sessionmaker(
        bind=get_engine(direct=direct),
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )


@contextmanager
def session_scope(*, direct: bool = False) -> Generator[Session, None, None]:
    session = get_session_factory(direct=direct)()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def get_db() -> Generator[Session, None, None]:
    with session_scope(direct=False) as session:
        yield session
