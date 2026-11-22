"""The language models behind the assistant.

Two engines share one small interface so the chat loop doesn't care which is in
use: Claude through the Anthropic SDK, and any tool-capable model served by
Ollama. There is deliberately no scripted fallback: with no model available the
assistant says so.
"""

import base64
import json
import logging
import os
import re
from dataclasses import dataclass, field
from uuid import uuid4

import anthropic
import httpx
from django.conf import settings
from django.core.cache import cache

from .prompt import SMALL_SYSTEM, SYSTEM
from .tools import TOOLS, schema

log = logging.getLogger(__name__)

THINKING = object()  # yielded while a model reasons before it writes


class EngineError(Exception):
    """Carries a message that is safe and useful to show the user."""


@dataclass
class Call:
    id: str
    name: str
    arguments: object


@dataclass
class Step:
    """One finished model response."""

    message: dict
    calls: list[Call] = field(default_factory=list)
    # end | tools | length | refusal
    stop: str = "end"


class ClaudeEngine:
    small = False

    def __init__(self, model: str):
        self.model = model
        self.id = f"anthropic:{model}"
        # Reads ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN or an `ant auth login` profile.
        self.client = anthropic.Anthropic()

    def request(self) -> dict:
        thinking: dict = {"type": "adaptive"}
        extras: dict = {}
        if "haiku" not in self.model:
            # Reasoning blocks from another account or an edited history are
            # ignored rather than failing the whole conversation, and a safety
            # refusal is retried on a fallback model by the API.
            thinking["block_binding"] = {"prefix_mismatch_behavior": "drop_block"}
            extras = {
                "fallbacks": "default",
                "betas": ["server-side-fallback-2026-07-01", "thinking-binding-controls-2026-08-01"],
            }
        return {
            "model": self.model,
            "thinking": thinking,
            "output_config": {"effort": settings.ANTHROPIC_EFFORT},
            **extras,
        }

    def history(self, messages) -> list[dict]:
        out = []
        for m in messages:
            if m.role == "user":
                parts = [p for p in (m.context, m.text) if p]
                out.append({"role": "user", "content": [{"type": "text", "text": p} for p in parts]})
            elif m.raw and m.engine == self.id:
                out += m.raw
            elif m.text.strip():
                out.append({"role": "assistant", "content": [{"type": "text", "text": m.text}]})
        return out

    def step(self, messages):
        """Yields text as it arrives; returns the finished Step."""
        tools = [
            {
                "name": t.name,
                "description": t.description,
                "input_schema": schema(t),
                "eager_input_streaming": True,
            }
            for t in TOOLS.values()
        ]
        with claude_errors():
            with self.client.beta.messages.stream(
                **self.request(),
                max_tokens=32000,
                system=SYSTEM,
                tools=tools,
                messages=messages,
                cache_control={"type": "ephemeral"},
            ) as stream:
                for event in stream:
                    if event.type == "text":
                        yield event.text
                    elif event.type == "content_block_start" and event.content_block.type == "thinking":
                        yield THINKING
                final = stream.get_final_message()
        content = [block.to_dict(mode="json") for block in final.content]
        for block in content:
            block.pop("parsed_output", None)  # added by the SDK, not part of the API
        # Tool calls are only complete when the model stopped to make them.
        calls = [
            Call(b.id, b.name, b.input)
            for b in final.content
            if b.type == "tool_use" and final.stop_reason == "tool_use"
        ]
        stop = {"end_turn": "end", "stop_sequence": "end", "tool_use": "tools", "refusal": "refusal"}
        return Step(
            {"role": "assistant", "content": content}, calls, stop.get(final.stop_reason, "length")
        )

    def results(self, outcomes) -> list[dict]:
        return [
            {
                "role": "user",
                "content": [
                    {"type": "tool_result", "tool_use_id": c.id, "content": o.content, "is_error": not o.ok}
                    for c, o in outcomes
                ],
            }
        ]

    def read_image(self, image: bytes, mime: str, prompt: str, output: dict) -> str:
        source = {"type": "base64", "media_type": mime, "data": base64.b64encode(image).decode()}
        request = self.request()
        request["output_config"] |= {"format": {"type": "json_schema", "schema": output}}
        with claude_errors():
            with self.client.beta.messages.stream(
                **request,
                max_tokens=8000,
                messages=[
                    {"role": "user", "content": [{"type": "image", "source": source}, {"type": "text", "text": prompt}]}
                ],
            ) as stream:
                final = stream.get_final_message()
        if final.stop_reason != "end_turn":
            raise EngineError("The model couldn't read that image.")
        return "".join(b.text for b in final.content if b.type == "text")


class claude_errors:
    """Turns SDK failures into something a user can act on."""

    def __enter__(self):
        return self

    def __exit__(self, kind, exc, tb):
        if exc is None or not isinstance(exc, (anthropic.AnthropicError, ValueError, TypeError)):
            return False
        log.warning("Claude request failed: %s: %s", type(exc).__name__, exc)
        if isinstance(exc, (anthropic.AuthenticationError, anthropic.PermissionDeniedError)):
            text = "Claude rejected the credentials. Check ANTHROPIC_API_KEY in backend/.env."
        elif isinstance(exc, anthropic.NotFoundError):
            text = "That Claude model isn't available to this account. Check ANTHROPIC_MODEL in backend/.env."
        elif isinstance(exc, anthropic.RateLimitError):
            text = "Claude's rate limit was reached. Wait a moment and try again."
        elif isinstance(exc, anthropic.APIStatusError):
            text = (
                "Claude is having trouble right now. Try again shortly."
                if exc.status_code >= 500
                else f"Claude couldn't accept the request (error {exc.status_code}). The server log has details."
            )
        elif isinstance(exc, anthropic.APIConnectionError):
            text = "Couldn't reach Claude. Check the server's internet connection."
        elif isinstance(exc, (anthropic.AnthropicError, TypeError)):
            text = "Claude has no working credentials. Set ANTHROPIC_API_KEY in backend/.env."
        else:
            text = "Claude's reply was garbled. Try sending that again."
        raise EngineError(text) from exc


def written_calls(text: str) -> list[dict]:
    """Tool calls a small model typed out as JSON instead of making.

    Only a reply that is nothing but calls to tools that exist counts; anything
    else is left alone as ordinary text. The calls go through the same argument
    checks and confirmations as any other.
    """
    body = re.sub(r"</?tool_call>|```(?:json)?", "\n", text).strip()
    decoder, found = json.JSONDecoder(), []
    while body:
        try:
            value, end = decoder.raw_decode(body)
        except ValueError:
            return []
        found += value if isinstance(value, list) else [value]
        body = body[end:].lstrip(" \r\n\t,;")
    calls = []
    for item in found:
        if not isinstance(item, dict):
            return []
        inner = item.get("function")
        if isinstance(inner, dict):
            item = inner
        name = item.get("name") or item.get("function")
        arguments = item.get("arguments", item.get("parameters", {}))
        if not isinstance(name, str) or name not in TOOLS or not isinstance(arguments, dict):
            return []
        calls.append({"function": {"name": name, "arguments": arguments}})
    return calls


class OllamaEngine:
    def __init__(self, model: str, cloud: bool = False, small: bool = False):
        # Small models misuse tools and then make figures up, so guided.py
        # drives them through choose() and write() instead of step().
        self.model, self.cloud, self.small = model, cloud, small
        self.id = f"ollama:{model}"

    def history(self, messages) -> list[dict]:
        out = [{"role": "system", "content": SYSTEM}]
        for m in messages:
            if m.role == "user":
                out.append({"role": "user", "content": "\n\n".join(p for p in (m.context, m.text) if p)})
            elif m.raw and m.engine == self.id:
                out += m.raw
            elif m.text.strip():
                out.append({"role": "assistant", "content": m.text})
        return out

    def post(self, body: dict):
        """Yields decoded chunks from /api/chat."""
        if not self.cloud:
            # Ollama's small default window would silently drop the tool results.
            window = 8192 if self.small else 16384
            body = {**body, "options": {"num_ctx": window, **body.get("options", {})}}
        try:
            timeout = httpx.Timeout(600, connect=5)
            with httpx.stream(
                "POST", f"{settings.OLLAMA_URL}/api/chat", json={"model": self.model, **body}, timeout=timeout
            ) as response:
                if response.status_code != 200:
                    detail = response.read().decode(errors="replace")[:500]
                    log.warning("Ollama %s for %s: %s", response.status_code, self.model, detail)
                    hint = {
                        401: " Run “ollama signin” to use its cloud models.",
                        402: " Its cloud models need credits on your Ollama account. Add some at ollama.com or pick another model.",
                        403: " Run “ollama signin” to use its cloud models.",
                    }.get(response.status_code, "")
                    raise EngineError(f"Ollama couldn't run {self.model} (error {response.status_code}).{hint}")
                for line in response.iter_lines():
                    if line:
                        chunk = json.loads(line)
                        if "error" in chunk:
                            log.warning("Ollama stream error for %s: %s", self.model, chunk["error"])
                            raise EngineError(f"{self.model} stopped with an error. Try again.")
                        yield chunk
        except (httpx.HTTPError, json.JSONDecodeError) as exc:
            log.warning("Ollama request failed: %s", exc)
            raise EngineError("Lost the connection to Ollama. Check that it's running.") from exc

    def step(self, messages):
        tools = [
            {"type": "function", "function": {"name": t.name, "description": t.description, "parameters": schema(t)}}
            for t in TOOLS.values()
        ]
        text, thinking, raw_calls, reason, announced = [], [], [], "stop", False
        held = True  # until the reply is clearly prose rather than a typed-out call
        for chunk in self.post({"messages": messages, "tools": tools, "stream": True}):
            message = chunk.get("message") or {}
            if message.get("thinking"):
                thinking.append(message["thinking"])
                if not announced:
                    announced = True
                    yield THINKING
            if message.get("content"):
                text.append(message["content"])
                if not held:
                    yield message["content"]
                elif (so_far := "".join(text).lstrip()) and so_far[0] not in "{[<`":
                    held = False
                    yield so_far
            raw_calls += message.get("tool_calls") or []
            reason = chunk.get("done_reason") or reason
        written = "".join(text)
        if held and written.strip():
            raw_calls = raw_calls or written_calls(written)
            if raw_calls:
                written = ""
            else:
                yield written
        reply = {"role": "assistant", "content": written}
        if thinking and raw_calls:
            reply["thinking"] = "".join(thinking)  # needed to continue after a tool call
        if raw_calls:
            reply["tool_calls"] = raw_calls
        calls = [
            Call(c.get("id") or uuid4().hex, c["function"]["name"], c["function"].get("arguments") or {})
            for c in raw_calls
        ]
        return Step(reply, calls, "tools" if calls else "length" if reason == "length" else "end")

    def choose(self, messages: list[dict], output: dict) -> dict:
        """An answer forced into a JSON schema. {} if the model still broke it."""
        body = {"messages": messages, "format": output, "think": False, "stream": True}
        body["options"] = {"temperature": 0, "num_predict": 200}
        text = "".join((c.get("message") or {}).get("content") or "" for c in self.post(body))
        try:
            value = json.loads(text)
        except ValueError:
            return {}
        return value if isinstance(value, dict) else {}

    def write(self, history: list[dict], question: str, figures: str):
        """A short prose answer drawn from the figures given."""
        asked = f"<books>\n{figures}\n</books>\n\nQuestion: {question}"
        messages = [{"role": "system", "content": SMALL_SYSTEM}, *history, {"role": "user", "content": asked}]
        # Reasoning would take minutes on a CPU, for no better answer.
        body = {"messages": messages, "think": False, "stream": True}
        body["options"] = {"temperature": 0.2, "num_predict": 400}
        for chunk in self.post(body):
            if piece := (chunk.get("message") or {}).get("content"):
                yield piece

    def results(self, outcomes) -> list[dict]:
        return [
            {"role": "tool", "tool_name": c.name, "tool_call_id": c.id, "content": o.content}
            for c, o in outcomes
        ]

    def read_image(self, image: bytes, mime: str, prompt: str, output: dict) -> str:
        message = {"role": "user", "content": prompt, "images": [base64.b64encode(image).decode()]}
        chunks = self.post({"messages": [message], "format": output, "stream": True})
        return "".join((c.get("message") or {}).get("content") or "" for c in chunks)


# --- choosing a model ---------------------------------------------------------


def claude_configured() -> bool:
    return settings.LLM_PROVIDER == "anthropic" or any(
        os.environ.get(name) for name in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE")
    )


def is_small(size: str) -> bool:
    """Whether Ollama's "1.5B" / "500M" style size is too small to trust with tools."""
    match = re.fullmatch(r"([\d.]+)\s*([KMB])", (size or "").strip().upper())
    return bool(match) and float(match[1]) * {"K": 1e-6, "M": 1e-3, "B": 1}[match[2]] < 3.5


def ollama_models() -> list[dict]:
    cached = cache.get("ollama-models")
    if cached is not None:
        return cached
    found = []
    try:
        response = httpx.get(f"{settings.OLLAMA_URL}/api/tags", timeout=httpx.Timeout(8, connect=1.5))
        response.raise_for_status()
        for m in response.json().get("models", []):
            capabilities = m.get("capabilities") or []
            if "tools" not in capabilities:
                continue
            cloud = bool(m.get("remote_host")) or m["name"].endswith("cloud")
            found.append(
                {
                    "id": f"ollama:{m['name']}",
                    "name": m["name"],
                    "where": "ollama-cloud" if cloud else "local",
                    "vision": "vision" in capabilities,
                    "small": not cloud and is_small((m.get("details") or {}).get("parameter_size", "")),
                    "size": m.get("size", 0),
                    "slow": "thinking" in capabilities,
                }
            )
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        log.info("Ollama not available: %s", exc)
        # A busy moment isn't an uninstall: keep offering what was there before.
        return cache.get("ollama-models-last", [])
    # Best default first: local, large, and among small ones those that answer directly.
    found.sort(key=lambda m: (m["where"] != "local", m["small"], m["small"] and m["slow"], -m["size"], m["name"]))
    cache.set("ollama-models", found, 20)
    cache.set("ollama-models-last", found, 120)
    return found


def catalog() -> dict:
    """Every model that can answer now, and the one used unless the user picks."""
    models = []
    if claude_configured() and settings.LLM_PROVIDER != "ollama":
        name = settings.ANTHROPIC_MODEL
        models.append({"id": f"anthropic:{name}", "name": name, "where": "anthropic", "vision": True, "small": False})
    if settings.LLM_PROVIDER != "anthropic":
        models += [{k: v for k, v in m.items() if k not in ("size", "slow")} for m in ollama_models()]

    default = None
    wanted = f"ollama:{settings.OLLAMA_MODEL}"
    if models and models[0]["where"] == "anthropic":
        default = models[0]["id"]
    elif any(m["id"] == wanted and m["where"] == "local" for m in models):
        default = wanted
    else:
        # Never choose a cloud-hosted model unasked: these are someone's books.
        default = next((m["id"] for m in models if m["where"] == "local"), None)
    return {"models": models, "default": default}


def get_engine(model_id: str | None = None, vision: bool = False):
    available = catalog()
    by_id = {m["id"]: m for m in available["models"]}
    chosen = by_id.get(model_id or available["default"])
    if model_id and chosen is None:
        raise EngineError("That model isn't available any more. Pick another one.")
    if vision and not (chosen and chosen["vision"]):
        raise EngineError("Reading receipts needs a model that can see images, such as Claude.")
    if chosen is None:
        raise EngineError(
            "Pick a model to start."
            if by_id
            else "No AI model is connected. Add ANTHROPIC_API_KEY to backend/.env, or start Ollama with a tool-capable model."
        )
    if chosen["where"] == "anthropic":
        return ClaudeEngine(chosen["name"])
    return OllamaEngine(chosen["name"], cloud=chosen["where"] == "ollama-cloud", small=chosen.get("small", False))
