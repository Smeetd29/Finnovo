"""Runs one turn of a conversation: model, tools, model, … until it answers."""

import logging

from django.core.cache import cache

from . import guided, tools
from .engines import THINKING, EngineError
from .models import Conversation, Message
from .prompt import turn_context

log = logging.getLogger(__name__)

MAX_STEPS = 12
LOCK_SECONDS = 15 * 60


def describe_action(action) -> dict:
    return {
        "id": action.id,
        "kind": action.kind,
        "title": action.title,
        "details": action.details,
        "status": action.status,
    }


def reply(conversation: Conversation, text: str, engine):
    """Yields event dicts for the browser, and saves both sides of the turn."""
    lock = f"chat-{conversation.pk}"
    if not cache.add(lock, 1, LOCK_SECONDS):
        yield {"type": "error", "message": "Still answering your last message. Wait for it to finish."}
        return
    try:
        yield from _reply(conversation, text, engine)
    finally:
        cache.delete(lock)


def _reply(conversation, text, engine):
    last = conversation.messages.filter(role="user").last()
    context = turn_context(conversation.user, conversation, last.created_at if last else None)
    Message.objects.create(conversation=conversation, role="user", text=text, context=context)
    history = [] if engine.small else engine.history(conversation.messages.all())
    answer = Message.objects.create(conversation=conversation, role="assistant", engine=engine.id)
    conversation.save(update_fields=["updated_at"])

    written: list[str] = []
    turn: list[dict] = []
    complete = False
    try:
        yield {
            "type": "start",
            "conversation": {"id": conversation.id, "title": conversation.title},
            "message_id": answer.id,
        }
        if engine.small:
            yield from _guided(conversation, text, engine, answer, written)
            yield {"type": "done"}
            return
        for _ in range(MAX_STEPS):
            stream, fresh = engine.step(history + turn), True
            while True:
                try:
                    piece = next(stream)
                except StopIteration as done:
                    step = done.value
                    break
                if piece is THINKING:
                    yield {"type": "thinking"}
                    continue
                if fresh and written:
                    piece = "\n\n" + piece  # separate what was said before the tools ran
                fresh = False
                written.append(piece)
                yield {"type": "text", "text": piece}

            if step.stop == "refusal":
                answer.error = "The model declined to answer this one."
                break
            if step.stop == "length":
                answer.error = "The reply was cut off because it got too long."
                break
            turn.append(step.message)
            if not step.calls:
                complete = True
                if not "".join(written).strip():
                    answer.error = "The model returned an empty reply. Try again, or pick another model."
                    complete = False
                break

            outcomes = []
            for call in step.calls:
                tool = tools.TOOLS.get(call.name)
                index = len(answer.steps)
                label = tool.label if tool else call.name
                yield {"type": "step", "index": index, "label": label, "state": "running"}
                outcome = tools.run(conversation, call.name, call.arguments)
                state = "done" if outcome.ok else "failed"
                answer.steps.append({"label": label, "state": state})
                yield {"type": "step", "index": index, "label": label, "state": state}
                if outcome.action:
                    outcome.action.message = answer
                    outcome.action.save(update_fields=["message"])
                    yield {"type": "action", "action": describe_action(outcome.action)}
                outcomes.append((call, outcome))
            turn += engine.results(outcomes)
        else:
            answer.error = "That took too many steps, so I stopped. Try a narrower question."
    except EngineError as exc:
        answer.error = str(exc)
    except GeneratorExit:
        answer.error = "Stopped."
        raise
    except Exception:
        log.exception("assistant turn failed")
        answer.error = "Something went wrong on the server. Try again."
    finally:
        answer.text = "".join(written)
        # An unfinished exchange can't be replayed; its text still can.
        answer.raw = turn if complete else []
        answer.save()
    if answer.error:
        yield {"type": "error", "message": answer.error}
    yield {"type": "done"}


def _guided(conversation, text, engine, answer, written):
    """The small-model turn, as browser events."""
    before = [m for m in conversation.messages.filter(pk__lt=answer.pk) if m.text.strip()][:-1]
    history = [{"role": m.role, "content": m.text} for m in before]
    for kind, *data in guided.run(conversation, text, engine, history):
        if kind == "text":
            written.append(data[0])
            yield {"type": "text", "text": data[0]}
        elif kind == "step":
            step = {"label": data[0], "state": data[1]}
            if data[1] != "running":
                answer.steps = [step]
            yield {"type": "step", "index": 0, **step}
        elif kind == "action":
            data[0].message = answer
            data[0].save(update_fields=["message"])
            yield {"type": "action", "action": describe_action(data[0])}
        elif kind == "check":
            answer.unverified = data[0]
            yield {"type": "check", "figures": data[0]}
