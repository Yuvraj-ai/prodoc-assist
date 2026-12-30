from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import urlparse, urlunparse

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_ENV_PATH = Path(__file__).resolve().parents[3] / ".env"


def _normalize_pg_url(raw: str) -> str:
    val = raw.strip().strip('"').strip("'")
    if not val:
        return ""
    if val.startswith("postgres://"):
        return "postgresql+psycopg://" + val[len("postgres://") :]
    if val.startswith("postgresql://"):
        return "postgresql+psycopg://" + val[len("postgresql://") :]
    return val


def _strip_pooler_host(url: str) -> str:
    if not url:
        return ""
    parsed = urlparse(url)
    if not parsed.netloc or "-pooler." not in parsed.netloc:
        return url
    new_netloc = parsed.netloc.replace("-pooler.", ".", 1)
    return urlunparse(parsed._replace(netloc=new_netloc))


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_ENV_PATH),
        env_file_encoding="utf-8",
        extra="ignore",
        populate_by_name=True,
    )

    database_url: str = Field(default="", alias="DATABASE_URL")
    database_url_direct: str = Field(default="", alias="DATABASE_URL_DIRECT")
    sarvam_api_key: str = Field(default="", alias="SARVAM_API_KEY")
    sarvam_base_url: str = Field(default="https://api.sarvam.ai/v2", alias="SARVAM_BASE_URL")
    sarvam_chat_model: str = Field(default="sarvam-105b", alias="SARVAM_CHAT_MODEL")
    sarvam_embedding_model: str = Field(
        default="embeddinggemma-2", alias="SARVAM_EMBEDDING_MODEL"
    )
    jwt_secret: str = Field(
        default="dev-only-placeholder-secret-change-in-env-32b", alias="JWT_SECRET"
    )
    demo_password: str = Field(default="ProdocDemo2026!", alias="DEMO_PASSWORD")
    demo_login_enabled: bool = Field(default=True, alias="DEMO_LOGIN_ENABLED")
    app_env: Literal["development", "test", "production"] = Field(
        default="development", alias="APP_ENV"
    )

    @model_validator(mode="after")
    def _normalize_urls(self) -> Settings:
        self.database_url = _normalize_pg_url(self.database_url)
        self.database_url_direct = _normalize_pg_url(self.database_url_direct)
        if not self.database_url_direct and self.database_url:
            self.database_url_direct = _strip_pooler_host(self.database_url)
        if not self.sarvam_base_url.strip():
            self.sarvam_base_url = "https://api.sarvam.ai/v2"
        self.sarvam_base_url = self.sarvam_base_url.rstrip("/")
        if not self.sarvam_chat_model.strip():
            self.sarvam_chat_model = "sarvam-105b"
        if not self.sarvam_embedding_model.strip():
            self.sarvam_embedding_model = "embeddinggemma-2"
        if self.app_env == "production":
            sec = self.jwt_secret.strip()
            if (
                len(sec) < 32
                or sec == "dev-only-placeholder-secret-change-in-env-32b"
            ):
                raise ValueError(
                    "JWT_SECRET must be set to a strong >=32-character secret when APP_ENV=production."
                )
        return self


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
