"""Fail-safe model and tool middleware stack for LangChain `create_agent` runs.

Modeled directly on Mokinjay's `agent_resilience.py`: transient provider/network
faults retry automatically, tool errors convert cleanly into `ToolMessage`s for
the model instead of crashing the stream, and tools exceeding the failure ceiling
are circuit-broken for the remainder of the turn.
"""

from __future__ import annotations

import asyncio
import logging
import re
from typing import Any

import httpx
import openai
from langchain.agents.middleware import (
    ModelRetryMiddleware,
    ToolErrorMiddleware,
    ToolRetryMiddleware,
)
from langchain.agents.middleware.types import AgentMiddleware, ToolCallRequest
from langchain_core.callbacks.manager import adispatch_custom_event
from langchain_core.messages import ToolMessage

logger = logging.getLogger("prodoc.ai.resilience")

MAX_TOOL_ROUNDS = 4
TOOL_MAX_RETRIES = 1
TOOL_RETRY_INITIAL_DELAY_S = 0.5
TOOL_RETRY_BACKOFF = 2.0
TOOL_RETRY_MAX_DELAY_S = 2.5
TOOL_FAILURE_LIMIT_PER_RUN = 3
MODEL_MAX_RETRIES_TRANSIENT = 1
MODEL_ATTEMPT_FAILED_EVENT = "model_attempt_failed"

TOOL_BLOCKED_MESSAGE = (
    "This tool is temporarily unavailable after repeated errors. Continue without it."
)

_TRANSIENT_STATUS = frozenset({429, 500, 502, 503, 504})
_MAX_MESSAGE_CHARS = 300
_URL_CREDENTIALS = re.compile(r"://[^@/\s]+@")


def run_config() -> dict[str, Any]:
    """LangGraph recursion limit: 2 steps per model-tool round + buffer."""
    return {"recursion_limit": 2 * MAX_TOOL_ROUNDS + 4}


def _status_code(exc: BaseException) -> int | None:
    code = getattr(exc, "status_code", None)
    if code is None:
        code = getattr(getattr(exc, "response", None), "status_code", None)
    return code if isinstance(code, int) else None


def is_transient(exc: BaseException) -> bool:
    if isinstance(
        exc,
        (
            TimeoutError,
            asyncio.TimeoutError,
            ConnectionError,
            httpx.TransportError,
            openai.APITimeoutError,
            openai.APIConnectionError,
            openai.RateLimitError,
            openai.InternalServerError,
        ),
    ):
        return True
    return _status_code(exc) in _TRANSIENT_STATUS


def short_message(exc: BaseException) -> str:
    text = _URL_CREDENTIALS.sub("://***@", " ".join(str(exc).split()))
    if len(text) > _MAX_MESSAGE_CHARS:
        text = text[: _MAX_MESSAGE_CHARS - 3] + "..."
    return text


def tool_error_message(exc: Exception, request: ToolCallRequest) -> str:
    name = request.tool.name if request.tool else request.tool_call["name"]
    message = short_message(exc)
    kind = type(exc).__name__
    logger.warning("Tool %s failed (%s): %s", name, kind, message)
    return f"`{name}` validation or execution notice ({kind}): {message}"


class ToolFailureLimitMiddleware(AgentMiddleware):
    def __init__(self) -> None:
        super().__init__()
        self.tools = []
        self._failures: dict[str, int] = {}

    @staticmethod
    def _name(request: ToolCallRequest) -> str:
        return request.tool.name if request.tool else request.tool_call["name"]

    def _blocked(self, request: ToolCallRequest) -> ToolMessage | None:
        name = self._name(request)
        if self._failures.get(name, 0) < TOOL_FAILURE_LIMIT_PER_RUN:
            return None
        return ToolMessage(
            content=TOOL_BLOCKED_MESSAGE,
            tool_call_id=request.tool_call["id"],
            name=name,
            status="error",
        )

    def _record(self, request: ToolCallRequest, result: Any) -> None:
        if isinstance(result, ToolMessage) and result.status == "error":
            name = self._name(request)
            self._failures[name] = self._failures.get(name, 0) + 1

    def wrap_tool_call(self, request: ToolCallRequest, handler: Any) -> Any:
        blocked = self._blocked(request)
        if blocked is not None:
            return blocked
        result = handler(request)
        self._record(request, result)
        return result

    async def awrap_tool_call(self, request: ToolCallRequest, handler: Any) -> Any:
        blocked = self._blocked(request)
        if blocked is not None:
            return blocked
        result = await handler(request)
        self._record(request, result)
        return result


class ModelAttemptNotifier(AgentMiddleware):
    def __init__(self) -> None:
        super().__init__()
        self.tools = []
        self._attempts = 0

    async def awrap_model_call(self, request: Any, handler: Any) -> Any:
        try:
            return await handler(request)
        except Exception as exc:
            self._attempts += 1
            logger.warning(
                "Model call failed (attempt %d): %s", self._attempts, type(exc).__name__
            )
            try:
                await adispatch_custom_event(MODEL_ATTEMPT_FAILED_EVENT, {})
            except RuntimeError:
                pass
            raise


def build_resilience_model_middleware() -> list[AgentMiddleware]:
    return [
        ModelRetryMiddleware(
            max_retries=MODEL_MAX_RETRIES_TRANSIENT,
            retry_on=is_transient,
            on_failure="error",
            backoff_factor=TOOL_RETRY_BACKOFF,
            initial_delay=TOOL_RETRY_INITIAL_DELAY_S,
            max_delay=TOOL_RETRY_MAX_DELAY_S,
            jitter=True,
        ),
        ModelAttemptNotifier(),
    ]


def build_resilience_tool_middleware() -> list[AgentMiddleware]:
    return [
        ToolFailureLimitMiddleware(),
        ToolErrorMiddleware(on_error=tool_error_message),
        ToolRetryMiddleware(
            max_retries=TOOL_MAX_RETRIES,
            retry_on=is_transient,
            on_failure="error",
            backoff_factor=TOOL_RETRY_BACKOFF,
            initial_delay=TOOL_RETRY_INITIAL_DELAY_S,
            max_delay=TOOL_RETRY_MAX_DELAY_S,
            jitter=True,
        ),
    ]
