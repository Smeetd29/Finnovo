from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from assistant import guided
from assistant.engines import EngineError, get_engine
from assistant.models import Conversation
from finance.services import demo


QUESTIONS = [
    ("Where did my money go this month?", "spending"),
    ("What was my revenue in 2019?", "spending"),
    ("Did I earn more than I spent last month?", "spending"),
    ("When does my cash fall below my floor?", "forecast"),
    ("Will I have enough cash for the next six weeks?", "forecast"),
    ("Which bills are due next week?", "forecast"),
    ("Who owes me money?", "forecast"),
    ("Which categories are over budget?", "budgets"),
    ("What should I reorder, and from whom?", "products"),
    ("Which of my prices should I change?", "products"),
    ("Am I running out of mugs?", "products"),
    ("How close am I to the delivery van goal?", "goals"),
    ("When are my busiest hours?", "customers"),
    ("Which sales channel brings the most orders?", "customers"),
    ("What happened in the markets today?", "news"),
    ("How much did I spend at Shell in November?", "transactions"),
    ("Add a 45.20 lunch at Corner Bakery today on the business card", "add_transaction"),
    ("Got 300 from Lakeview Hotels yesterday", "add_transaction"),
    ("Change the marketing budget to 1500", "set_budget"),
    ("Raise my Walnut Serving Board price to 41.50", "set_price"),
    ("I want to save 3000 for a laptop by June", "add_goal"),
    ("Remember that I pay suppliers on Fridays", "remember"),
    ("How are my finances looking?", "overall"),
    ("hello", "other"),
]


class Command(BaseCommand):
    help = "Check guided routing with an installed small local Ollama model and rolled-back demo data."

    def add_arguments(self, parser):
        parser.add_argument("--model", required=True)

    def handle(self, *args, model, **options):
        try:
            engine = get_engine(f"ollama:{model}")
        except EngineError as exc:
            raise CommandError(str(exc)) from exc
        if not engine.small or engine.cloud:
            raise CommandError("Choose an installed small local Ollama model.")

        score, earlier = 0, ""
        with transaction.atomic():
            user = get_user_model().objects.create_user(f"guided-check-{uuid4().hex}")
            demo.seed(user)
            for question, expected in QUESTIONS:
                actual = guided.route(user, engine, question, earlier)
                score += actual == expected
                self.stdout.write(f"{actual:>17}  {question}" + (f" (expected {expected})" if actual != expected else ""))
                earlier = question
            question = QUESTIONS[1][0]
            conversation = Conversation(user=user)
            answer = "".join(data[0] for kind, *data in guided.run(conversation, question, engine, []) if kind == "text")
            self.stdout.write(answer)
            transaction.set_rollback(True)
        self.stdout.write(f"{score}/{len(QUESTIONS)} routed correctly")
        if score < 23 or "no transactions for 2019" not in answer:
            raise CommandError("Guided check did not meet the routing or no-data criteria.")
