from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, Protocol

import httpx

from backend.app.core.config import Settings, get_settings
from backend.app.core.errors import AppError

RETRYABLE_STATUS_CODES = frozenset({429, 500, 502, 503, 504})


@dataclass(slots=True)
class ToolCallItem:
    id: str
    name: str
    arguments_json: str


@dataclass(slots=True)
class ChatCompletionResult:
    content: str
    tool_calls: list[ToolCallItem] = field(default_factory=list)
    finish_reason: str = "stop"


class LLMProvider(Protocol):
    async def complete_chat(
        self,
        *,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        tool_choice: str | dict[str, Any] | None = None,
        reasoning_effort: str | None = "low",
        temperature: float | None = None,
        max_tokens: int = 2048,
    ) -> ChatCompletionResult: ...

    def stream_chat(
        self,
        *,
        messages: list[dict[str, Any]],
        reasoning_effort: str | None = None,
        temperature: float | None = None,
        max_tokens: int = 2048,
    ) -> AsyncIterator[str]: ...

    async def embed_texts(
        self, texts: list[str], *, timeout: float = 10.0
    ) -> list[list[float]]: ...


class SarvamProvider:
    def __init__(self, settings: Settings | None = None, *, timeout: float = 30.0) -> None:
        self._settings = settings or get_settings()
        self._timeout = timeout

    def _headers(self) -> dict[str, str]:
        if not self._settings.sarvam_api_key:
            raise AppError(
                "UPSTREAM_AI_UNAVAILABLE",
                "AI service credentials are not configured.",
                status_code=503,
            )
        return {
            "api-subscription-key": self._settings.sarvam_api_key,
            "Content-Type": "application/json",
        }

    async def _post_json_with_retry(
        self, path: str, payload: dict[str, Any], *, timeout: float | None = None
    ) -> dict[str, Any]:
        url = f"{self._settings.sarvam_base_url}{path}"
        eff_timeout = timeout or self._timeout
        last_exc: Exception | None = None

        for attempt in range(2):
            try:
                async with httpx.AsyncClient(timeout=eff_timeout) as client:
                    resp = await client.post(url, headers=self._headers(), json=payload)
                if resp.status_code in RETRYABLE_STATUS_CODES and attempt == 0:
                    await asyncio.sleep(0.5)
                    continue
                if resp.status_code >= 400:
                    raise AppError(
                        "UPSTREAM_AI_UNAVAILABLE",
                        f"AI provider returned HTTP {resp.status_code}.",
                        status_code=502,
                    )
                return resp.json()
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                last_exc = exc
                if attempt == 0:
                    await asyncio.sleep(0.4)
                    continue
                raise AppError(
                    "UPSTREAM_AI_TIMEOUT",
                    "The AI assistant timed out while processing the request.",
                    status_code=504,
                ) from exc

        raise AppError(
            "UPSTREAM_AI_UNAVAILABLE",
            "The AI assistant is temporarily unavailable.",
            status_code=503,
        ) from last_exc

    async def complete_chat(
        self,
        *,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        tool_choice: str | dict[str, Any] | None = None,
        reasoning_effort: str | None = "low",
        temperature: float | None = None,
        max_tokens: int = 2048,
    ) -> ChatCompletionResult:
        payload: dict[str, Any] = {
            "model": self._settings.sarvam_chat_model,
            "messages": messages,
            "max_tokens": max_tokens,
            "stream": False,
            "reasoning_effort": reasoning_effort,
        }
        if temperature is not None:
            payload["temperature"] = temperature
        if tools:
            payload["tools"] = tools
            payload["tool_choice"] = tool_choice or "auto"

        data = await self._post_json_with_retry("/chat/completions", payload)
        choices = data.get("choices") or []
        if not choices:
            return ChatCompletionResult(content="", tool_calls=[], finish_reason="stop")

        choice = choices[0]
        msg = choice.get("message") or {}
        raw_calls = msg.get("tool_calls") or []
        parsed_calls: list[ToolCallItem] = []
        for idx, tc in enumerate(raw_calls):
            fn = tc.get("function") or {}
            parsed_calls.append(
                ToolCallItem(
                    id=str(tc.get("id") or f"call_{idx}"),
                    name=str(fn.get("name") or ""),
                    arguments_json=str(fn.get("arguments") or "{}"),
                )
            )

        return ChatCompletionResult(
            content=str(msg.get("content") or ""),
            tool_calls=parsed_calls,
            finish_reason=str(choice.get("finish_reason") or "stop"),
        )

    async def stream_chat(
        self,
        *,
        messages: list[dict[str, Any]],
        reasoning_effort: str | None = None,
        temperature: float | None = None,
        max_tokens: int = 2048,
    ) -> AsyncIterator[str]:
        url = f"{self._settings.sarvam_base_url}/chat/completions"
        payload: dict[str, Any] = {
            "model": self._settings.sarvam_chat_model,
            "messages": messages,
            "max_tokens": max_tokens,
            "stream": True,
            "reasoning_effort": reasoning_effort,
        }
        if temperature is not None:
            payload["temperature"] = temperature

        emitted_any = False
        for attempt in range(2):
            try:
                async with httpx.AsyncClient(timeout=self._timeout) as client:
                    async with client.stream(
                        "POST", url, headers=self._headers(), json=payload
                    ) as resp:
                        if resp.status_code in RETRYABLE_STATUS_CODES and attempt == 0 and not emitted_any:
                            await asyncio.sleep(0.5)
                            continue
                        if resp.status_code >= 400:
                            raise AppError(
                                "UPSTREAM_AI_UNAVAILABLE",
                                f"AI streaming failed with HTTP {resp.status_code}.",
                                status_code=502,
                            )
                        async for raw_line in resp.aiter_lines():
                            line = raw_line.strip()
                            if not line or not line.startswith("data:"):
                                continue
                            data_str = line[len("data:") :].strip()
                            if data_str == "[DONE]":
                                return
                            chunk = json.loads(data_str)
                            choices = chunk.get("choices") or []
                            if not choices:
                                continue
                            delta = choices[0].get("delta") or {}
                            # Strictly emit delta.content; never emit delta.reasoning_content
                            text_piece = delta.get("content")
                            if text_piece:
                                emitted_any = True
                                yield str(text_piece)
                        return
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                if attempt == 0 and not emitted_any:
                    await asyncio.sleep(0.4)
                    continue
                raise AppError(
                    "UPSTREAM_AI_TIMEOUT",
                    "The AI assistant timed out while streaming.",
                    status_code=504,
                ) from exc

    async def embed_texts(
        self, texts: list[str], *, timeout: float = 10.0
    ) -> list[list[float]]:
        if not texts:
            return []
        payload: dict[str, Any] = {
            "model": self._settings.sarvam_embedding_model,
            "input": texts,
            "encoding_format": "float",
        }
        data = await self._post_json_with_retry("/embeddings", payload, timeout=timeout)
        items = sorted(data.get("data") or [], key=lambda x: int(x.get("index", 0)))
        vectors = [list(map(float, item["embedding"])) for item in items]
        if len(vectors) != len(texts):
            raise AppError(
                "UPSTREAM_AI_UNAVAILABLE",
                "Embedding count mismatch from AI provider.",
                status_code=502,
            )
        return vectors


class FakeProvider:
    """Deterministic in-memory LLM & Embedding test double."""

    def __init__(
        self,
        *,
        canned_text: str = "Grounded test answer.",
        scripted_turns: list[ChatCompletionResult] | None = None,
        stream_chunks: list[str] | None = None,
        raise_on_chat: Exception | None = None,
        raise_on_embed: Exception | None = None,
    ) -> None:
        self.canned_text = canned_text
        self.scripted_turns = list(scripted_turns or [])
        self.stream_chunks = stream_chunks
        self.raise_on_chat = raise_on_chat
        self.raise_on_embed = raise_on_embed
        self.recorded_messages: list[list[dict[str, Any]]] = []

    async def complete_chat(
        self,
        *,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        tool_choice: str | dict[str, Any] | None = None,
        reasoning_effort: str | None = "low",
        temperature: float | None = None,
        max_tokens: int = 2048,
    ) -> ChatCompletionResult:
        self.recorded_messages.append(json.loads(json.dumps(messages)))
        if self.raise_on_chat:
            raise self.raise_on_chat
        if self.scripted_turns:
            return self.scripted_turns.pop(0)
        return ChatCompletionResult(content=self.canned_text)

    async def stream_chat(
        self,
        *,
        messages: list[dict[str, Any]],
        reasoning_effort: str | None = None,
        temperature: float | None = None,
        max_tokens: int = 2048,
    ) -> AsyncIterator[str]:
        self.recorded_messages.append(json.loads(json.dumps(messages)))
        if self.raise_on_chat:
            raise self.raise_on_chat
        pieces = self.stream_chunks
        if pieces is None:
            if self.scripted_turns:
                turn = self.scripted_turns.pop(0)
                pieces = [turn.content]
            else:
                pieces = [self.canned_text]
        for piece in pieces:
            yield piece

    async def embed_texts(
        self, texts: list[str], *, timeout: float = 10.0
    ) -> list[list[float]]:
        if self.raise_on_embed:
            raise self.raise_on_embed
        out: list[list[float]] = []
        for idx, _ in enumerate(texts):
            vec = [0.0] * 768
            vec[idx % 768] = 1.0
            out.append(vec)
        return out
