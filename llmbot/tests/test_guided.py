from datetime import date, timedelta
from decimal import Decimal

from django.test import SimpleTestCase

from llmbot import guided, language
from llmbot.models import Memory
from finance.models import Goal, Product, Transaction
from finance.services.common import show_money, user_today

from .test_assistant import AssistantCase


class LanguageTests(SimpleTestCase):
    def test_periods(self):
        today = date(2024, 5, 24)
        for text, start, end in (
            ("last month", date(2024, 4, 1), date(2024, 4, 30)),
            ("last 3 months", date(2024, 2, 25), today),
            ("in November", date(2023, 11, 1), date(2023, 11, 30)),
            ("revenue in 2019", date(2019, 1, 1), date(2019, 12, 31)),
        ):
            with self.subTest(text=text):
                self.assertEqual(language.period(text, today)[:2], (start, end))
        self.assertEqual(language.period("last month", date(2024, 1, 3))[:2], (date(2023, 12, 1), date(2023, 12, 31)))
        self.assertEqual(language.period("in February 2024", today)[1], date(2024, 2, 29))

    def test_dates(self):
        self.assertEqual(language.past_day("on Feb 29", date(2025, 3, 1)), date(2024, 2, 29))
        self.assertEqual(language.deadline("by Feb 29", date(2025, 3, 1)), date(2028, 2, 29))
        self.assertEqual(language.deadline("by June", date(2024, 12, 1)), date(2025, 6, 30))

    def test_amounts(self):
        self.assertEqual(
            language.amounts("$1,200.50 and 2k over 6 weeks at 12.75% and 5 percent"),
            [Decimal("1200.50"), Decimal("2000")],
        )

    def test_rupees(self):
        self.assertEqual(show_money(Decimal("-2450000.5"), "INR"), "-₹24,50,000.50")
        self.assertEqual(show_money(Decimal("950"), "INR"), "₹950.00")
        self.assertEqual(language.amounts("Rs. 1,50,000 and 2.5 lakh and ₹1 crore"), [Decimal(150000), Decimal(250000), Decimal(10000000)])
        books = "Cash today: ₹24,50,000.50. Rent: ₹1,87,000.00."
        self.assertEqual(language.unsupported("You have ₹24.5 lakh, Rs 1,87,000 rent and ₹9,00,000 spare.", books), ["₹9,00,000"])

    def test_unsupported(self):
        self.assertEqual(
            language.unsupported("About $1.2k, $1,201, 13%, $900 and 8k.", "Income: 1,200.50 USD. Increase: 12.75%."),
            ["$900", "8k"],
        )


class FakeEngine:
    id = "test:guided"
    small = True

    def __init__(self, payee="Corner Bakery", answer="Here are the figures."):
        self.payee = payee
        self.answer = answer
        self.writes = []

    def choose(self, messages, schema):
        props = schema["properties"]
        if "payee" in props:
            return {"payee": self.payee, "direction": "paid", "category": "Food"}
        return {"topic": props["topic"]["enum"][0]}

    def write(self, history, question, figures):
        self.writes.append((history, question, figures))
        yield self.answer


class GuidedTests(AssistantCase):
    def setUp(self):
        super().setUp()
        self.day = user_today(self.user)
        self.goal = Goal.objects.create(user=self.user, title="Delivery van", target_amount=100, target_date=self.day)
        self.mug = Product.objects.create(user=self.user, name="Mug", price=5, unit_cost=2, market_price=6)

    def test_every_change_needs_confirmation(self):
        for question, kind in [
            ("Add a 45.20 lunch at Corner Bakery today", "transaction"),
            ("Got 300 from Corner Bakery yesterday", "transaction"),
            ("Change the food budget to 400", "budget"),
            ("Raise the Mug price to 8", "price"),
            ("I want to save 3000 for a laptop by June", "goal"),
            ("I put 80 toward my Delivery van", "goal_progress"),
            ("Remember that I pay suppliers on Fridays", "memory"),
        ]:
            with self.subTest(question=question):
                events = self.send(FakeEngine(), question)
                action = next(e["action"] for e in events if e["type"] == "action")
                self.assertEqual((action["kind"], action["status"]), (kind, "pending"))
                if kind == "memory":
                    self.assertFalse(Memory.objects.exists())
                self.assertEqual(self.client.post(f"/api/assistant/actions/{action['id']}", {"confirm": True}).status_code, 200)
        self.assertCountEqual(Transaction.objects.values_list("amount", flat=True), [Decimal("-45.20"), Decimal("300")])
        self.food.refresh_from_db()
        self.mug.refresh_from_db()
        self.goal.refresh_from_db()
        self.assertEqual((self.food.monthly_budget, self.mug.price, self.goal.current_amount), (400, 8, 80))
        self.assertTrue(Goal.objects.filter(user=self.user, title="Laptop").exists())
        self.assertEqual(Memory.objects.get().text, "I pay suppliers on Fridays")

    def test_missing_details_and_questions_never_propose(self):
        for text, expected in [
            ("Change the budget to 200", "Which category"),
            ("I want to save 3000 for a laptop", "When do you"),
            ("Add a transaction at Corner Bakery", "single amount"),
            ("Add a 4.50 coffee at a cafe", "Who was the payment"),
            ("What should I change my Food budget to?", "Here are the figures"),
            ("Should I raise the Mug price to 9?", "Here are the figures"),
        ]:
            with self.subTest(text=text):
                events = self.send(FakeEngine(), text)
                self.assertFalse(any(e["type"] == "action" for e in events))
                self.assertIn(expected, "".join(e["text"] for e in events if e["type"] == "text"))

    def test_follow_up_with_relative_amount_asks_for_total(self):
        prompt = self.send(FakeEngine(), "Change the Food budget")
        follow_up = self.send(FakeEngine(), "raise it by 200", conversation=prompt[0]["conversation"]["id"])
        self.assertIn("new total", next(e["text"] for e in follow_up if e["type"] == "text"))
        self.assertFalse(any(e["type"] == "action" for e in follow_up))

    def test_only_follow_ups_get_history_or_inherit_payee(self):
        Transaction.objects.create(user=self.user, account=self.account, amount=-10, payee="Shell", date=self.day)
        engine = FakeEngine()
        first = self.send(engine, "How much did I spend at Shell?")
        conv = first[0]["conversation"]["id"]
        self.send(engine, "and last month?", conversation=conv)
        history, _, figures = engine.writes[-1]
        self.assertEqual(history[0]["content"], "How much did I spend at Shell?")
        self.assertIn("“Shell”, last month", figures)
        self.send(engine, "Which categories are over budget?", conversation=conv)
        self.send(engine, "What should I reorder, and from whom?", conversation=conv)
        history, _, figures = engine.writes[-1]
        self.assertEqual(history, [])
        self.assertIn("Products:", figures)
        self.assertEqual(guided.route(self.user, engine, "What about the stock market?"), "news")
        self.assertIn("every payee", guided.look_up(self.user, "transactions", "List transactions", "What did I spend at Shell?")[0])

    def test_no_data_and_streamed_check_is_saved(self):
        engine = FakeEngine(answer="You have $900,000.")
        events = self.send(engine, "What was my revenue in 2019?")
        self.assertIn("no transactions for 2019", next(e["text"] for e in events if e["type"] == "text"))
        self.assertEqual(engine.writes, [])
        events = self.send(engine, "Which categories are over budget?")
        self.assertIn({"type": "check", "figures": ["$900,000"]}, events)
        path = f"/api/assistant/conversations/{events[0]['conversation']['id']}"
        self.assertEqual(self.client.get(path).json()["messages"][-1]["unverified"], ["$900,000"])

    def test_best_month_uses_completed_months_with_activity(self):
        month = self.day.replace(day=1) - timedelta(days=1)
        Transaction.objects.create(user=self.user, account=self.account, payee="Owner", amount=123, date=month)
        Transaction.objects.create(user=self.user, account=self.account, payee="Owner", amount=999, date=self.day)
        engine = FakeEngine()
        events = self.send(engine, "What was my best month?")
        self.assertEqual(next(e["label"] for e in events if e["type"] == "step"), "Reading your monthly report")
        self.assertIn(f"Highest net among completed months with activity: {month:%B %Y}, ₹123.00", engine.writes[0][2])
        self.assertIn(f"{self.day:%B %Y} (incomplete)", engine.writes[0][2])
