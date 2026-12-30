from __future__ import annotations

import pytest
from fastapi.testclient import TestClient


def test_settings_normalizes_postgres_scheme_and_derives_direct_url() -> None:
    from pydantic import ValidationError
    from backend.app.core.config import Settings

    cfg = Settings(
        DATABASE_URL="postgresql://u:p@ep-abc-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
        DATABASE_URL_DIRECT="",
        SARVAM_API_KEY="test-key",
        JWT_SECRET="x" * 32,
        DEMO_PASSWORD="demo",
    )
    assert cfg.database_url.startswith("postgresql+psycopg://")
    assert "-pooler." in cfg.database_url
    assert cfg.database_url_direct.startswith("postgresql+psycopg://")
    assert "-pooler." not in cfg.database_url_direct

    # Production environment MUST reject placeholder or short JWT_SECRET
    with pytest.raises(ValidationError):
        Settings(
            DATABASE_URL="postgresql://u:p@ep-abc-pooler.ap-southeast-1.aws.neon.tech/neondb",
            APP_ENV="production",
            JWT_SECRET="dev-only-placeholder-secret-change-in-env-32b",
        )
    with pytest.raises(ValidationError):
        Settings(
            DATABASE_URL="postgresql://u:p@ep-abc-pooler.ap-southeast-1.aws.neon.tech/neondb",
            APP_ENV="production",
            JWT_SECRET="short",
        )


def test_health_endpoint_connects_to_neon_and_csrf_guards_post() -> None:
    from backend.app.main import app

    client = TestClient(app)
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["db"] == "connected"
    assert "X-Request-ID" in res.headers

    # State-changing POST without application/json must fail with 415 uniform error shape
    bad = client.post("/api/health", content="plain", headers={"Content-Type": "text/plain"})
    assert bad.status_code == 415
    err = bad.json()
    assert set(err.keys()) == {"code", "message", "fields"}
    assert err["code"] == "UNSUPPORTED_MEDIA_TYPE"


@pytest.mark.anyio
async def test_fake_provider_and_live_sarvam_chat_stream_and_embeddings() -> None:
    from backend.app.ai.provider import FakeProvider, SarvamProvider
    from backend.app.core.config import get_settings

    fake = FakeProvider(canned_text="Hello clinic")
    fake_res = await fake.complete_chat(
        messages=[{"role": "user", "content": "hi"}],
        tools=None,
        reasoning_effort=None,
    )
    assert fake_res.content == "Hello clinic"

    settings = get_settings()
    assert settings.sarvam_api_key, "SARVAM_API_KEY must be populated in .env"

    provider = SarvamProvider(settings)

    # 1. Verify embeddings (embeddinggemma-2 -> 768 unit-normalized floats)
    vecs = await provider.embed_texts(["title: Hours | text: Clinic opens at 09:00."])
    assert len(vecs) == 1
    assert len(vecs[0]) == 768
    norm_sq = sum(v * v for v in vecs[0])
    assert 0.98 <= norm_sq <= 1.02

    # 2. Verify tool call with reasoning_effort="low"
    tools = [
        {
            "type": "function",
            "function": {
                "name": "ping_clinic",
                "description": "Check clinic status for a room.",
                "parameters": {
                    "type": "object",
                    "properties": {"room": {"type": "string"}},
                    "required": ["room"],
                    "additionalProperties": False,
                },
            },
        }
    ]
    tool_turn = await provider.complete_chat(
        messages=[{"role": "user", "content": "Call ping_clinic for Room 101."}],
        tools=tools,
        tool_choice="required",
        reasoning_effort="low",
    )
    assert len(tool_turn.tool_calls) >= 1
    assert tool_turn.tool_calls[0].name == "ping_clinic"

    # 3. Verify streaming synthesis with reasoning_effort=None
    chunks: list[str] = []
    async for delta in provider.stream_chat(
        messages=[{"role": "user", "content": "Reply with the single word READY."}],
        reasoning_effort=None,
    ):
        chunks.append(delta)
    joined = "".join(chunks).strip()
    assert "READY" in joined.upper()
