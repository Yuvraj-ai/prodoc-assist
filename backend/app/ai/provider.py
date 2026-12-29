from __future__ import annotations

import asyncio
from functools import lru_cache
import json
from collections.abc import AsyncIterator, Iterator, Sequence
from typing import Any

from langchain_core.callbacks import (
    AsyncCallbackManagerForLLMRun,
    CallbackManagerForLLMRun,
)
from langchain_core.embeddings import Embeddings
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import (
    AIMessage,
    AIMessageChunk,
    BaseMessage,
    HumanMessage,
    SystemMessage,
    ToolMessage,
)
from langchain_core.outputs import ChatGeneration, ChatGenerationChunk, ChatResult
from langchain_core.runnables import Runnable
from langchain_openai import ChatOpenAI, OpenAIEmbeddings
from pydantic import BaseModel, ConfigDict, Field

from backend.app.core.config import Settings, get_settings
from backend.app.core.errors import AppError


class ToolCallItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    name: str
    arguments_json: str


class ChatCompletionResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: str = ""
    tool_calls: list[ToolCallItem] = Field(default_factory=list)
    finish_reason: str = "stop"


def _loop_key() -> int:
    try:
        return id(asyncio.get_running_loop())
    except RuntimeError:
        return 0


@lru_cache(maxsize=32)
def _cached_sarvam_chat_model(
    loop_id: int,
    model_id: str,
    api_key: str,
    base_url: str,
    reasoning_effort: str | None,
    streaming: bool,
    temperature: float | None,
    max_tokens: int,
    timeout: float,
) -> ChatOpenAI:
    kwargs: dict[str, Any] = {
        "model": model_id,
        "api_key": api_key,
        "base_url": base_url,
        "default_headers": {"api-subscription-key": api_key},
        "max_tokens": max_tokens,
        "streaming": streaming,
        "timeout": timeout,
        "max_retries": 0,
        "extra_body": {"reasoning_effort": reasoning_effort},
    }
    if temperature is not None:
        kwargs["temperature"] = temperature
    return ChatOpenAI(**kwargs)


def build_sarvam_chat_model(
    settings: Settings | None = None,
    *,
    reasoning_effort: str | None = "low",
    streaming: bool = True,
    temperature: float | None = None,
    max_tokens: int = 2048,
    timeout: float = 30.0,
) -> ChatOpenAI:
    cfg = settings or get_settings()
    if not cfg.sarvam_api_key:
        raise AppError(
            "UPSTREAM_AI_UNAVAILABLE",
            "AI service credentials are not configured.",
            status_code=503,
        )
    return _cached_sarvam_chat_model(
        _loop_key(),
        cfg.sarvam_chat_model,
        cfg.sarvam_api_key,
        cfg.sarvam_base_url,
        reasoning_effort,
        streaming,
        temperature,
        max_tokens,
        timeout,
    )


@lru_cache(maxsize=16)
def _cached_sarvam_embeddings(
    loop_id: int, model_id: str, api_key: str, base_url: str, timeout: float
) -> OpenAIEmbeddings:
    return OpenAIEmbeddings(
        model=model_id,
        api_key=api_key,
        base_url=base_url,
        default_headers={"api-subscription-key": api_key},
        check_embedding_ctx_length=False,
        timeout=timeout,
        max_retries=1,
    )


def build_sarvam_embeddings(
    settings: Settings | None = None,
    *,
    timeout: float = 10.0,
) -> OpenAIEmbeddings:
    cfg = settings or get_settings()
    if not cfg.sarvam_api_key:
        raise AppError(
            "UPSTREAM_AI_UNAVAILABLE",
            "AI service credentials are not configured.",
            status_code=503,
        )
    return _cached_sarvam_embeddings(
        _loop_key(),
        cfg.sarvam_embedding_model,
        cfg.sarvam_api_key,
        cfg.sarvam_base_url,
        timeout,
    )


def _lc_messages_to_dicts(messages: Sequence[BaseMessage]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for m in messages:
        role = m.type
        if role == "human":
            role = "user"
        elif role == "ai":
            role = "assistant"
        entry: dict[str, Any] = {"role": role, "content": m.content}
        if isinstance(m, AIMessage) and m.tool_calls:
            entry["tool_calls"] = m.tool_calls
        if isinstance(m, ToolMessage):
            entry["tool_call_id"] = m.tool_call_id
        out.append(entry)
    return out


def _dicts_to_lc_messages(messages: list[dict[str, Any]]) -> list[BaseMessage]:
    lc: list[BaseMessage] = []
    for m in messages:
        role = m.get("role", "user")
        content = str(m.get("content") or "")
        if role == "system":
            lc.append(SystemMessage(content=content))
        elif role == "assistant":
            raw_tcs = m.get("tool_calls") or []
            parsed_tcs = []
            for tc in raw_tcs:
                fn = tc.get("function") or {}
                try:
                    args_dict = json.loads(fn.get("arguments") or "{}")
                except Exception:
                    args_dict = {}
                parsed_tcs.append(
                    {
                        "id": tc.get("id") or "call_0",
                        "name": fn.get("name") or tc.get("name") or "",
                        "args": args_dict if isinstance(args_dict, dict) else {},
                        "type": "tool_call",
                    }
                )
            lc.append(AIMessage(content=content, tool_calls=parsed_tcs))
        elif role == "tool":
            lc.append(
                ToolMessage(
                    content=content,
                    tool_call_id=str(m.get("tool_call_id") or "call_0"),
                )
            )
        else:
            lc.append(HumanMessage(content=content))
    return lc


class ScriptedChatModel(BaseChatModel):
    """Native LangChain BaseChatModel test double used inside `create_agent` for deterministic unit tests."""

    model_config = ConfigDict(arbitrary_types_allowed=True)

    provider_ref: Any

    @property
    def _llm_type(self) -> str:
        return "prodoc-scripted-chat"

    def bind_tools(
        self,
        tools: Sequence[Any],
        *,
        tool_choice: str | None = None,
        **kwargs: Any,
    ) -> Runnable[Any, AIMessage]:
        return self

    def _next_ai_message(self, messages: list[BaseMessage]) -> tuple[AIMessage, list[str] | None]:
        p: FakeProvider = self.provider_ref
        p.recorded_messages.append(_lc_messages_to_dicts(messages))
        if p.raise_on_chat is not None:
            raise p.raise_on_chat

        if p.scripted_turns:
            turn = p.scripted_turns.pop(0)
            if turn.tool_calls:
                lc_tcs: list[dict[str, Any]] = []
                invalid_tcs: list[dict[str, Any]] = []
                for tc in turn.tool_calls:
                    try:
                        parsed = json.loads(tc.arguments_json or "{}")
                        if isinstance(parsed, dict):
                            lc_tcs.append(
                                {
                                    "id": tc.id,
                                    "name": tc.name,
                                    "args": parsed,
                                    "type": "tool_call",
                                }
                            )
                        else:
                            invalid_tcs.append(
                                {
                                    "id": tc.id,
                                    "name": tc.name,
                                    "args": tc.arguments_json,
                                    "error": "Arguments must be JSON object",
                                    "type": "invalid_tool_call",
                                }
                            )
                    except Exception as exc:
                        invalid_tcs.append(
                            {
                                "id": tc.id,
                                "name": tc.name,
                                "args": tc.arguments_json,
                                "error": str(exc),
                                "type": "invalid_tool_call",
                            }
                        )
                return (
                    AIMessage(
                        content=turn.content,
                        tool_calls=lc_tcs,
                        invalid_tool_calls=invalid_tcs,
                    ),
                    None,
                )
            if turn.content:
                return AIMessage(content=turn.content), [turn.content]

        if p.stream_chunks is not None and not p._consumed_stream_chunks:
            p._consumed_stream_chunks = True
            chunks = list(p.stream_chunks)
            return AIMessage(content="".join(chunks)), chunks

        return AIMessage(content=p.canned_text), [p.canned_text]

    def _generate(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: CallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> ChatResult:
        ai_msg, _ = self._next_ai_message(messages)
        return ChatResult(generations=[ChatGeneration(message=ai_msg)])

    async def _agenerate(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: AsyncCallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> ChatResult:
        ai_msg, _ = self._next_ai_message(messages)
        return ChatResult(generations=[ChatGeneration(message=ai_msg)])

    def _stream(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: CallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> Iterator[ChatGenerationChunk]:
        ai_msg, pieces = self._next_ai_message(messages)
        if ai_msg.tool_calls or ai_msg.invalid_tool_calls:
            yield ChatGenerationChunk(
                message=AIMessageChunk(
                    content=ai_msg.content,
                    tool_call_chunks=[
                        {
                            "name": tc["name"],
                            "args": json.dumps(tc["args"]),
                            "id": tc["id"],
                            "index": i,
                            "type": "tool_call_chunk",
                        }
                        for i, tc in enumerate(ai_msg.tool_calls)
                    ],
                )
            )
            return
        for piece in pieces or [str(ai_msg.content)]:
            yield ChatGenerationChunk(message=AIMessageChunk(content=piece))

    async def _astream(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: AsyncCallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> AsyncIterator[ChatGenerationChunk]:
        ai_msg, pieces = self._next_ai_message(messages)
        if ai_msg.tool_calls or ai_msg.invalid_tool_calls:
            yield ChatGenerationChunk(
                message=AIMessageChunk(
                    content=ai_msg.content,
                    tool_call_chunks=[
                        {
                            "name": tc["name"],
                            "args": json.dumps(tc["args"]),
                            "id": tc["id"],
                            "index": i,
                            "type": "tool_call_chunk",
                        }
                        for i, tc in enumerate(ai_msg.tool_calls)
                    ],
                )
            )
            return
        for piece in pieces or [str(ai_msg.content)]:
            if run_manager:
                await run_manager.on_llm_new_token(piece)
            yield ChatGenerationChunk(message=AIMessageChunk(content=piece))


class DeterministicEmbeddings(Embeddings):
    def __init__(self, raise_on_embed: Exception | None = None) -> None:
        self.raise_on_embed = raise_on_embed

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        if self.raise_on_embed is not None:
            raise self.raise_on_embed
        out: list[list[float]] = []
        for idx, _ in enumerate(texts):
            vec = [0.0] * 768
            vec[idx % 768] = 1.0
            out.append(vec)
        return out

    def embed_query(self, text: str) -> list[float]:
        return self.embed_documents([text])[0]


class SarvamProvider:
    """Production LangChain provider factory wrapping `ChatOpenAI` + `OpenAIEmbeddings` on Sarvam V2."""

    def __init__(self, settings: Settings | None = None, *, timeout: float = 30.0) -> None:
        self._settings = settings or get_settings()
        self._timeout = timeout

    def chat_model(
        self,
        *,
        reasoning_effort: str | None = "low",
        streaming: bool = True,
        temperature: float | None = None,
        max_tokens: int = 2048,
    ) -> BaseChatModel:
        return build_sarvam_chat_model(
            self._settings,
            reasoning_effort=reasoning_effort,
            streaming=streaming,
            temperature=temperature,
            max_tokens=max_tokens,
            timeout=self._timeout,
        )

    def embeddings_model(self, *, timeout: float = 10.0) -> Embeddings:
        return build_sarvam_embeddings(self._settings, timeout=timeout)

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
        llm: Runnable[Any, Any] = self.chat_model(
            reasoning_effort=reasoning_effort,
            streaming=False,
            temperature=temperature,
            max_tokens=max_tokens,
        )
        if tools:
            llm = llm.bind_tools(tools, tool_choice=tool_choice or "auto")
        ai_msg: AIMessage = await llm.ainvoke(_dicts_to_lc_messages(messages))
        tcs = [
            ToolCallItem(
                id=str(tc.get("id") or f"call_{i}"),
                name=str(tc.get("name") or ""),
                arguments_json=json.dumps(tc.get("args") or {}),
            )
            for i, tc in enumerate(ai_msg.tool_calls or [])
        ]
        return ChatCompletionResult(
            content=str(ai_msg.content or ""),
            tool_calls=tcs,
            finish_reason="tool_calls" if tcs else "stop",
        )

    async def stream_chat(
        self,
        *,
        messages: list[dict[str, Any]],
        reasoning_effort: str | None = None,
        temperature: float | None = None,
        max_tokens: int = 2048,
    ) -> AsyncIterator[str]:
        llm = self.chat_model(
            reasoning_effort=reasoning_effort,
            streaming=True,
            temperature=temperature,
            max_tokens=max_tokens,
        )
        async for chunk in llm.astream(_dicts_to_lc_messages(messages)):
            if chunk.content:
                yield str(chunk.content)

    async def embed_texts(
        self, texts: list[str], *, timeout: float = 10.0
    ) -> list[list[float]]:
        if not texts:
            return []
        emb = self.embeddings_model(timeout=timeout)
        return await emb.aembed_documents(texts)


class FakeProvider:
    """LangChain-native test provider exposing `ScriptedChatModel` & `DeterministicEmbeddings` to `create_agent`."""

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
        self._consumed_stream_chunks = False
        self.raise_on_chat = raise_on_chat
        self.raise_on_embed = raise_on_embed
        self.recorded_messages: list[list[dict[str, Any]]] = []

    def chat_model(
        self,
        *,
        reasoning_effort: str | None = "low",
        streaming: bool = True,
        temperature: float | None = None,
        max_tokens: int = 2048,
    ) -> BaseChatModel:
        return ScriptedChatModel(provider_ref=self)

    def embeddings_model(self, *, timeout: float = 10.0) -> Embeddings:
        return DeterministicEmbeddings(raise_on_embed=self.raise_on_embed)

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
        if self.raise_on_chat is not None:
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
        if self.raise_on_chat is not None:
            raise self.raise_on_chat
        pieces = self.stream_chunks or [self.canned_text]
        for p in pieces:
            yield p

    async def embed_texts(
        self, texts: list[str], *, timeout: float = 10.0
    ) -> list[list[float]]:
        return await self.embeddings_model().aembed_documents(texts)


LLMProvider = SarvamProvider | FakeProvider
