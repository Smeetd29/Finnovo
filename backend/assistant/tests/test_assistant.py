import json
import threading
from datetime import timedelta
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

from assistant import chat, engines, tools
from assistant.engines import Call, Step
from assistant.models import Conversation, Memory, Message, PendingAction
from finance.models import Account, Category, Transaction
from finance.services import demo, forecast
from finance.services.common import user_today


class ScriptedEngine:
    small = False
    """Plays back fixed steps and records what the model would have seen."""

    id = "test:scripted"

    def __init__(self, *steps):
        self.steps, self.seen = list(steps), []

    def history(self, messages):
        return [{"role": m.role, "text": m.text, "context": m.context} for m in messages]

    def step(self, messages):
        self.seen.append(list(messages))
        text, calls = self.steps.pop(0)
        if isinstance(text, Exception):
            raise text
        for word in text:
            yield word
        return Step({"role": "assistant", "content": "".join(text)}, calls, "tools" if calls else "end")

    def results(self, outcomes):
        return [{"role": "tool", "content": o.content} for _, o in outcomes]


class AssistantCase(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create(username="ana")
        self.account = Account.objects.create(user=self.user, name="Checking", opening_balance=100)
        self.food = Category.objects.create(user=self.user, name="Food", monthly_budget=300)
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def send(self, engine, message="Hi", **extra):
        with patch("assistant.views.get_engine", return_value=engine):
            r = self.client.post("/api/assistant/reply", {"message": message, **extra}, format="json")
            self.assertEqual(r.status_code, 200, getattr(r, "data", None))
            body = b"".join(r.streaming_content).decode()
        return [json.loads(line[6:]) for line in body.split("\n\n") if line]


class ChatTests(AssistantCase):
    def test_tool_result_reaches_the_model_and_the_turn_is_saved(self):
        engine = ScriptedEngine((["Looking."], [Call("1", "get_overview", {})]), (["You have ", "$100."], []))
        events = self.send(engine)
        self.assertEqual([e["type"] for e in events], ["start", "text", "step", "step", "text", "text", "done"])
        self.assertEqual(json.loads(engine.seen[1][-1]["content"])["balance"], 100)
        answer = Message.objects.get(role="assistant")
        self.assertEqual(answer.text, "Looking.\n\nYou have $100.")
        self.assertEqual(len(answer.raw), 3)
        self.assertEqual(answer.steps, [{"label": "Reading your overview", "state": "done"}])

    def test_proposal_changes_nothing_until_confirmed(self):
        call = Call("1", "propose_transaction", {"payee": "Cafe", "amount": -4.5, "account": "checking", "category": "food"})
        events = self.send(ScriptedEngine(([], [call]), (["Ready."], [])))
        action = next(e["action"] for e in events if e["type"] == "action")
        self.assertFalse(Transaction.objects.exists())
        url = f"/api/assistant/actions/{action['id']}"
        stranger = APIClient()
        stranger.force_authenticate(User.objects.create(username="bob"))
        self.assertEqual(stranger.post(url, {"confirm": True}, format="json").status_code, 404)
        self.assertEqual(self.client.post(url, {"confirm": True}, format="json").json()["status"], "confirmed")
        self.assertEqual(self.client.post(url, {"confirm": True}, format="json").status_code, 400)
        row = Transaction.objects.get()
        self.assertEqual((row.amount, row.category, row.user), (Decimal("-4.50"), self.food, self.user))

        engine = ScriptedEngine((["Ok"], []))
        self.send(engine, conversation=events[0]["conversation"]["id"])
        self.assertIn("The user confirmed your proposal: Add transaction: Cafe", engine.seen[0][-1]["context"] or engine.seen[0][-2]["context"])

    def test_every_proposal_kind_applies(self):
        from finance.models import Goal, Product

        goal = Goal.objects.create(user=self.user, title="Van", target_amount=10, target_date=user_today(self.user))
        product = Product.objects.create(user=self.user, name="Mug", price=5, unit_cost=2, market_price=6)
        chat = Conversation.objects.create(user=self.user, title="t")
        for name, args in [
            ("propose_goal", {"title": "Trip", "target_amount": 900, "target_date": "2030-01-01"}),
            ("propose_goal_progress", {"goal": "van", "current_amount": 7}),
            ("propose_budget", {"category": "Food", "monthly_budget": 250}),
            ("propose_price", {"product": "mug", "price": 5.5}),
        ]:
            outcome = tools.run(chat, name, args)
            self.assertTrue(outcome.ok, outcome.content)
            r = self.client.post(f"/api/assistant/actions/{outcome.action.id}", {"confirm": True}, format="json")
            self.assertEqual(r.status_code, 200, r.data)
        for row in (goal, product, self.food):
            row.refresh_from_db()
        self.assertEqual((goal.current_amount, product.price, self.food.monthly_budget), (7, Decimal("5.5"), 250))
        self.assertTrue(Goal.objects.filter(user=self.user, title="Trip").exists())

    def test_dismissed_proposal_does_nothing(self):
        chat = Conversation.objects.create(user=self.user, title="t")
        action = tools.run(chat, "propose_budget", {"category": "Food", "monthly_budget": 1}).action
        self.client.post(f"/api/assistant/actions/{action.id}", {"confirm": False}, format="json")
        self.food.refresh_from_db()
        self.assertEqual(self.food.monthly_budget, 300)

    def test_model_failure_is_reported_and_keeps_partial_text(self):
        events = self.send(ScriptedEngine((["Part"], [Call("1", "get_goals", {})]), (engines.EngineError("Rate limited."), [])))
        self.assertIn({"type": "error", "message": "Rate limited."}, events)
        answer = Message.objects.get(role="assistant")
        self.assertEqual((answer.text, answer.raw, answer.error), ("Part", [], "Rate limited."))

    def test_runaway_tool_use_stops(self):
        engine = ScriptedEngine(*[([], [Call("1", "get_goals", {})])] * 20)
        self.assertEqual(self.send(engine)[-2]["type"], "error")
        self.assertEqual(len(engine.seen), 12)

    def test_no_model_is_an_honest_error(self):
        with patch("assistant.engines.catalog", return_value={"models": [], "default": None}):
            r = self.client.post("/api/assistant/reply", {"message": "Hi"}, format="json")
        self.assertEqual(r.status_code, 503)
        self.assertFalse(Conversation.objects.exists())

    def test_conversations_and_memories_are_private(self):
        events = self.send(ScriptedEngine((["Hi"], [Call("1", "remember", {"fact": "Prefers short answers"})]), (["Done"], [])))
        action = next(e["action"] for e in events if e["type"] == "action")
        self.assertFalse(Memory.objects.exists())
        self.assertEqual(self.client.post(f"/api/assistant/actions/{action['id']}", {"confirm": True}).status_code, 200)
        chat = Conversation.objects.get()
        memory = Memory.objects.get()
        stranger = APIClient()
        stranger.force_authenticate(User.objects.create(username="bob"))
        self.assertEqual(stranger.get(f"/api/assistant/conversations/{chat.id}").status_code, 404)
        self.assertEqual(stranger.delete(f"/api/assistant/memories/{memory.id}").status_code, 404)
        self.assertEqual(stranger.get("/api/assistant/conversations").json(), [])
        engine = ScriptedEngine((["Hey"], []))
        self.send(engine)  # a new conversation still knows it
        self.assertIn("Prefers short answers", engine.seen[0][0]["context"])


class ToolTests(AssistantCase):
    def setUp(self):
        super().setUp()
        self.chat = Conversation.objects.create(user=self.user, title="t")

    def test_every_lookup_runs_on_real_shaped_data(self):
        user = User.objects.create(username="demo")
        demo.seed(user)
        chat = Conversation.objects.create(user=user, title="t")
        with patch("finance.services.market.load", return_value={"news_live": False, "indices": [], "news": []}):
            for name in tools.TOOLS:
                if name.startswith(("get_", "search_")):
                    outcome = tools.run(chat, name, {})
                    self.assertTrue(outcome.ok, f"{name}: {outcome.content}")
                    json.loads(outcome.content)

    def test_bad_arguments_come_back_as_readable_text(self):
        for name, args, expect in [
            ("nope", {}, "no tool"),
            ("search_transactions", {"limit": 9999}, "limit"),
            ("search_transactions", {"user_id": 1}, "user_id"),
            ("search_transactions", {"account": "Savings"}, "Available: Checking"),
            ("get_forecast", {"what_if": [{"type": "delay"}]}, "delay needs"),
            ("propose_transaction", {"payee": "X", "amount": 0, "account": "Checking"}, "zero"),
            ("get_overview", "garbage", "Invalid"),
        ]:
            outcome = tools.run(self.chat, name, args)
            self.assertFalse(outcome.ok, name)
            self.assertIn(expect, outcome.content)

    def test_search_is_scoped_to_the_owner(self):
        bob = User.objects.create(username="bob")
        theirs = Account.objects.create(user=bob, name="B")
        day = user_today(self.user) - timedelta(days=1)
        Transaction.objects.create(user=bob, account=theirs, payee="Secret", amount=-1, date=day)
        self.assertEqual(json.loads(tools.run(self.chat, "search_transactions", {}).content)["matching"], 0)


def sse(*events) -> bytes:
    return b"".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n".encode() for e in events)


def claude_reply(blocks, stop):
    events = [{"type": "message_start", "message": {
        "id": "msg_1", "type": "message", "role": "assistant", "model": "claude-opus-5-6", "content": [],
        "stop_reason": None, "stop_sequence": None, "usage": {"input_tokens": 1, "output_tokens": 1}}}]
    for i, (start, deltas) in enumerate(blocks):
        events.append({"type": "content_block_start", "index": i, "content_block": start})
        events += [{"type": "content_block_delta", "index": i, "delta": d} for d in deltas]
        events.append({"type": "content_block_stop", "index": i})
    events.append({"type": "message_delta", "delta": {"stop_reason": stop, "stop_sequence": None}, "usage": {"output_tokens": 5}})
    return sse(*events, {"type": "message_stop"})


THINK = ({"type": "thinking", "thinking": "", "signature": ""}, [{"type": "signature_delta", "signature": "sig=="}])
TEXT = lambda s: ({"type": "text", "text": ""}, [{"type": "text_delta", "text": s}])
TOOL = lambda name, *parts: (
    {"type": "tool_use", "id": "toolu_1", "name": name, "input": {}},
    [{"type": "input_json_delta", "partial_json": p} for p in parts],
)


class ClaudeEngineTests(AssistantCase):
    """The real SDK against a local stand-in for the Messages API."""

    def serve(self, *replies):
        requests, queue = [], list(replies)

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                requests.append((self.path, dict(self.headers), body))
                status, payload = queue.pop(0)
                self.send_response(status)
                self.send_header("Content-Type", "text/event-stream" if status == 200 else "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

            def log_message(self, *args):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        env = patch.dict("os.environ", {"ANTHROPIC_API_KEY": "test-key", "ANTHROPIC_BASE_URL": f"http://127.0.0.1:{server.server_port}"})
        env.start()
        self.addCleanup(env.stop)
        return requests

    def test_tool_loop_and_unchanged_replay(self):
        requests = self.serve(
            (200, claude_reply([THINK, TEXT("Checking."), TOOL("get_overview", '{"acc', 'ount": "Checking"}')], "tool_use")),
            (200, claude_reply([TEXT("You have $100.")], "end_turn")),
            (200, claude_reply([TEXT("Welcome.")], "end_turn")),
        )
        events = self.send(engines.ClaudeEngine("claude-opus-5-6"))
        self.assertEqual("".join(e["text"] for e in events if e["type"] == "text"), "Checking.\n\nYou have $100.")
        self.assertIn({"type": "thinking"}, events)
        first, second = requests[0][2], requests[1][2]
        self.assertEqual(first["model"], "claude-opus-5-6")
        self.assertTrue(first["stream"])
        self.assertEqual(second["messages"][0], first["messages"][0])
        assistant = second["messages"][1]["content"]
        self.assertEqual(assistant[0]["signature"], "sig==")
        self.assertEqual(assistant[2]["input"], {"account": "Checking"})
        self.assertNotIn("parsed_output", assistant[1])
        result = second["messages"][2]["content"][0]
        self.assertEqual((result["type"], result["tool_use_id"], result["is_error"]), ("tool_result", "toolu_1", False))
        self.assertEqual(json.loads(result["content"])["balance"], 100)

        # The next turn must resend everything before it exactly as it was.
        self.send(engines.ClaudeEngine("claude-opus-5-6"), "Thanks", conversation=events[0]["conversation"]["id"])
        third = requests[2][2]
        self.assertEqual(third["messages"][:3], second["messages"])
        self.assertEqual((third["system"], third["tools"]), (first["system"], first["tools"]))

    def test_truncated_tool_call_never_runs(self):
        self.serve((200, claude_reply([TOOL("propose_budget", '{"category": "Food", "monthly_budget": 1')], "max_tokens")))
        events = self.send(engines.ClaudeEngine("claude-opus-5-6"))
        self.assertIn("cut off", events[-2]["message"])
        self.assertFalse(PendingAction.objects.exists())

    def test_api_errors_are_explained_without_leaking_details(self):
        body = json.dumps({"type": "error", "error": {"type": "authentication_error", "message": "invalid x-api-key"}}).encode()
        self.serve((401, body))
        with self.assertLogs("assistant.engines"):
            events = self.send(engines.ClaudeEngine("claude-opus-5-6"))
        self.assertIn("rejected the credentials", events[-2]["message"])


class ModelChoiceTests(AssistantCase):
    local = {"id": "ollama:small", "name": "small", "where": "local", "vision": False, "size": 5}
    cloud = {"id": "ollama:big-cloud", "name": "big-cloud", "where": "ollama-cloud", "vision": True, "size": 0}

    def choose(self, models, **settings):
        env = {k: "" for k in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE")}
        env |= {k: settings.pop(k) for k in list(settings) if k in env}
        base = {"LLM_PROVIDER": "auto", "OLLAMA_MODEL": "", "ANTHROPIC_MODEL": "claude-opus-5-6"}
        with patch.dict("os.environ", env), patch.object(engines, "ollama_models", return_value=models), override_settings(**{**base, **settings}):
            return engines.catalog()

    def test_defaults(self):
        self.assertEqual(self.choose([self.local, self.cloud])["default"], "ollama:small")
        self.assertIsNone(self.choose([self.cloud])["default"])  # never cloud unless asked
        self.assertEqual(self.choose([self.local, self.cloud], OLLAMA_MODEL="big-cloud")["default"], "ollama:small")
        self.assertEqual(self.choose([self.local], ANTHROPIC_API_KEY="k")["default"], "anthropic:claude-opus-5-6")
        self.assertIsNone(self.choose([])["default"])


class WrittenCallTests(SimpleTestCase):
    """Small local models often print a tool call instead of making it."""

    def reply(self, *pieces):
        engine = engines.OllamaEngine("small")
        chunks = [{"message": {"content": p}} for p in pieces] + [{"done_reason": "stop"}]
        shown = []
        with patch.object(engine, "post", return_value=iter(chunks)):
            step = engine.step([])
            while True:
                try:
                    shown.append(next(step))
                except StopIteration as done:
                    return "".join(shown), done.value

    def test_printed_call_is_run_and_hidden(self):
        for text in (
            '```json\n{"function": "get_goals", "arguments": {}}\n```',
            '<tool_call>\n{"name": "get_goals", "arguments": {}}\n</tool_call>',
            '{"function": {"name": "get_goals", "parameters": {}}}',
        ):
            shown, step = self.reply(text[:9], text[9:])
            self.assertEqual((shown, step.stop, [c.name for c in step.calls]), ("", "tools", ["get_goals"]))

    def test_other_text_is_shown_unchanged(self):
        for text in ('{"name": "drop_tables", "arguments": {}}', '{"total": 4}', "[1, 2]", "`cash` is fine", "You have $5."):
            shown, step = self.reply(text[:4], text[4:])
            self.assertEqual((shown, step.stop, step.calls), (text, "end", []))


class SmallModelTests(TestCase):
    def test_sizes(self):
        for size, small in (("1.5B", True), ("500M", True), ("8.0B", False), ("", False), ("unknown", False)):
            self.assertEqual(engines.is_small(size), small, size)

    def test_gets_real_figures_and_no_tools(self):
        user = User.objects.create_user("small")
        demo.seed(user)
        conversation = Conversation.objects.create(user=user, title="t")
        engine = engines.OllamaEngine("tiny", small=True)
        sent = []

        def post(body):
            sent.append(body)
            return iter([{"message": {"content": "Fine."}, "done_reason": "stop"}])

        with patch.object(engine, "post", post):
            for _ in range(2):
                list(chat.reply(conversation, "When does my cash fall below my floor?", engine))
        self.assertNotIn("tools", sent[-1])
        # Only the newest question carries the summary.
        self.assertEqual(sum("</books>" in m["content"] for m in sent[-1]["messages"]), 1)
        first = forecast.build(user, 45)["first_shortfall"]["date"]
        self.assertIn(f"fall below the floor on {first}", sent[-1]["messages"][-1]["content"])
