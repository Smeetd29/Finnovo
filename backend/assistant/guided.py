"""One turn for a small local model.

Models of a billion or so parameters can't run an open-ended tool loop: they
print calls as text, or skip them and invent figures. So the work is split. The
app rules out topics that can't apply, the model picks one from what is left,
the app looks the figures up (or prepares the change), and the model writes the
answer from those figures alone. Afterwards the app checks the answer's numbers.
"""

import re

from finance.models import Account, Category, Goal, Product, Transaction
from finance.services import pricing

from . import language, tools
from .books import Books
from .engines import EngineError

READS = {
    "spending": "income, revenue, profit, or where money went over a period",
    "transactions": "payments to or from one shop, person or category",
    "budgets": "budget limits, over or under budget",
    "forecast": "future cash, cash floor, bills to pay, invoices owed by customers",
    "goals": "progress on savings goals",
    "products": "stock, reordering, vendors, product prices and margins",
    "customers": "orders, busy hours, sales channels, repeat customers",
    "news": "stock market or business headlines",
}
WRITES = {
    "add_transaction": "record a payment the user made or received",
    "set_budget": "change a category's monthly budget",
    "set_price": "change a product's selling price",
    "add_goal": "create a new savings goal",
    "goal_progress": "update how much is saved for an existing goal",
    "remember": "a lasting fact about the user to remember",
}
OTHER = {"other": "a greeting or anything else"}
EXAMPLES = [
    ("How much did I spend last month?", "spending"),
    ("I paid 12.50 for parking today", "add_transaction"),
    ("What did I pay Whole Foods?", "transactions"),
    ("Set the food budget to 900", "set_budget"),
    ("Who still owes me money?", "forecast"),
    ("Please remember I close on Mondays", "remember"),
    ("Which items are running out?", "products"),
]
LABELS = {
    "spending": "Reading your income and spending", "transactions": "Searching transactions",
    "budgets": "Checking budgets", "forecast": "Projecting cash flow", "goals": "Looking at goals",
    "products": "Checking products and vendors", "customers": "Studying customer orders",
    "news": "Reading market news", "overall": "Reading your overview", "other": "Checking your cash",
}


class Ask(Exception):
    """Something is missing; the text asks the user for it."""


def names(queryset, field="name") -> list[str]:
    return list(queryset.order_by().values_list(field, flat=True).distinct())


def topics(user, text: str) -> dict[str, str]:
    """Only the topics this sentence could be about."""
    low = text.lower()
    if re.search(r"\b(?:remember|note) (?:that|this|i|we|my)\b", low):
        return {"remember": WRITES["remember"]}
    goal = language.mentioned(text, names(Goal.objects.filter(user=user), "title"))
    if language.is_question(text):
        options = dict(READS) | OTHER
        if re.search(r"\b(?:revenue|income|earn(?:ed)?|profit|sav(?:e|ings?) rate)\b", low) and language.period(text, tools.user_today(user)):
            return {"spending": READS["spending"]}
        if goal and re.search(r"\bgoals?\b", low) or re.search(r"\bmy goals?\b", low):
            return {"goals": READS["goals"]}
        if re.search(r"\bowe[sd]?\b|\binvoices?\b|\bbills?\b", low):
            return {"forecast": READS["forecast"]}
        if re.search(r"\bfinanc(?:es|ially)\b|\bhow (?:am i|are things|is (?:my )?(?:business|money)) (?:doing|going|looking)\b", low):
            return {"overall": "how things are going overall"}
        if payee_in(user, text):
            return {k: options[k] for k in ("transactions", "forecast")}
        return options
    money, options = language.amounts(text), dict(OTHER) | {"remember": WRITES["remember"]}
    product = language.mentioned(text, names(Product.objects.filter(user=user)))
    if product and re.search(r"\b(?:price|suggest\w*|raise|lower|sell)\b", low):
        return {"set_price": WRITES["set_price"]}
    if "budget" in low:
        return {"set_budget": WRITES["set_budget"], "budgets": READS["budgets"]}
    if money:
        options |= {k: WRITES[k] for k in ("add_transaction", "add_goal")}
        if re.search(r"\b(?:save|saving) (?:up )?.*\bfor\b|\b(?:new|create|add) (?:a )?(?:savings )?goal\b", low):
            return {"add_goal": WRITES["add_goal"]}
        if goal:
            options["goal_progress"] = WRITES["goal_progress"]
        return options
    return options | READS


def payee_in(user, text: str) -> str | None:
    low = f" {re.sub(r'[^a-z0-9& ]', ' ', text.lower())} "
    found = [p for p in names(Transaction.objects.filter(user=user), "payee") if len(p) > 2 and f" {re.sub(r'[^a-z0-9& ]', ' ', p.lower())} " in low]
    return max(found, key=len, default=None)


def choose_topic(engine, options: dict, text: str, earlier: str) -> str:
    if len(options) == 1:
        return next(iter(options))
    system = "Pick the one topic that fits the user's message to a finance app.\n" + "\n".join(f"- {k}: {v}" for k, v in options.items())
    messages = [{"role": "system", "content": system}]
    for question, topic in EXAMPLES:
        if topic in options:
            messages += [{"role": "user", "content": question}, {"role": "assistant", "content": f'{{"topic": "{topic}"}}'}]
    asked = f"(Before this they asked: {earlier[:200]})\n{text}" if earlier else text
    messages.append({"role": "user", "content": asked[:1500]})
    schema = {"type": "object", "properties": {"topic": {"enum": list(options)}}, "required": ["topic"]}
    topic = engine.choose(messages, schema).get("topic")
    return topic if topic in options else next(iter(options))


# --- changes ------------------------------------------------------------------


def one_amount(text: str, what: str):
    found = language.amounts(text)
    if len(set(found)) != 1:
        raise Ask(f"What should the {what} be? Send it with a single amount, like 250.")
    if re.search(r"\bby\s+[$€£₹]?\s?\d", text.lower()):
        raise Ask(f"Tell me the new total for the {what}, rather than how much to change it by.")
    return found[0]


def transaction_args(engine, user, text: str) -> dict:
    accounts = names(Account.objects.filter(user=user))
    if not accounts:
        raise Ask("Add an account first, on the Accounts page. Then I can record payments in it.")
    amount, categories = one_amount(text, "amount"), names(Category.objects.filter(user=user))
    account = language.mentioned(text, accounts)
    category = language.mentioned(text, categories)
    schema = {
        "type": "object",
        "properties": {
            "payee": {"type": "string", "maxLength": 60},
            "direction": {"enum": ["paid", "received"]},
            "category": {"enum": [*categories, "None"]},
        },
        "required": ["payee", "direction", "category"],
    }
    found = engine.choose(
        [
            {"role": "system", "content": "Fill in the payment the user describes. payee is the shop, person or company only, copied from the message."},
            {"role": "user", "content": "I paid 12.50 at City Parking today"},
            {"role": "assistant", "content": '{"payee": "City Parking", "direction": "paid", "category": "None"}'},
            {"role": "user", "content": text[:500]},
        ],
        schema,
    )
    payee = str(found.get("payee") or "").strip(" .\"'")
    if not payee or payee.lower() not in text.lower():
        raise Ask("Who was the payment to or from?")
    # What this payee was filed under last time beats a guess.
    last = Transaction.objects.filter(user=user, payee__iexact=payee, category__isnull=False).select_related("category", "account").first()
    category = category or (last.category.name if last else found.get("category"))
    received = bool(re.search(r"\b(?:received|got paid|paid me|refund(?:ed)?|deposit(?:ed)?|earned|sold)\b", text.lower()))
    return {
        "payee": last.payee if last else payee,
        "amount": str(amount if received else -amount),
        "account": account or (last.account.name if last else accounts[0]),
        "category": category if category in categories else None,
        "day": language.past_day(text, tools.user_today(user)).isoformat(),
    }


def change(engine, conversation, topic: str, text: str) -> tuple[str, dict]:
    """The tool and arguments for a change the user asked for."""
    user = conversation.user
    if topic == "add_transaction":
        return "propose_transaction", transaction_args(engine, user, text)
    if topic == "set_budget":
        category = language.mentioned(text, names(Category.objects.filter(user=user)))
        if not category:
            raise Ask("Which category's budget should I change?")
        return "propose_budget", {"category": category, "monthly_budget": str(one_amount(text, "budget"))}
    if topic == "set_price":
        product = language.mentioned(text, names(Product.objects.filter(user=user)))
        if not language.amounts(text) and re.search(r"\b(?:suggest\w*|recommend\w*|market)\b", text.lower()):
            view = next(p for p in pricing.products(user) if p["name"] == product)
            price = view["market_price"] if "market" in text.lower() else view["suggested_price"]
        else:
            price = one_amount(text, "price")
        return "propose_price", {"product": product, "price": str(price)}
    if topic == "goal_progress":
        goal = language.mentioned(text, names(Goal.objects.filter(user=user), "title"))
        amount = one_amount(text, "amount saved")
        if re.search(r"\b(?:add|put|saved another|more)\b", text.lower()):
            amount += Goal.objects.get(user=user, title=goal).current_amount
        return "propose_goal_progress", {"goal": goal, "current_amount": str(amount)}
    if topic == "add_goal":
        amount, due = one_amount(text, "target"), language.deadline(text, tools.user_today(user))
        if not due:
            raise Ask("When do you want to reach it? For example, “by June” or “in 6 months”.")
        m = re.search(r"\bfor (?:a |an |the |my |our )?(.+?)(?=\s+(?:by|before|in|within|until)\b|[.,!]|$)", text, re.I)
        title = (m[1] if m else "Savings").strip()
        return "propose_goal", {"title": title[:1].upper() + title[1:120], "target_amount": str(amount), "target_date": due.isoformat()}
    fact = re.sub(r"^\s*(?:please\s+)?(?:remember|note)\s+(?:this:?\s+|that\s+)?", "", text, flags=re.I).strip()
    return "remember", {"fact": fact[:1].upper() + fact[1:300]}


# --- the turn -----------------------------------------------------------------


def look_up(user, topic: str, text: str, earlier: str) -> list[str]:
    books = Books(user)
    period = language.period(text, books.today)
    if topic == "transactions":
        category = language.mentioned(text, names(Category.objects.filter(user=user)))
        return books.transactions(period, payee_in(user, text) or (None if category else payee_in(user, earlier)), category)
    if topic in ("spending", "budgets"):
        return getattr(books, topic)(period)
    return getattr(books, topic)()


def run(conversation, text: str, engine, history: list[dict]):
    """Yields ("step", label, state), ("text", piece), ("action", action) and
    ("check", figures) as they happen."""
    user = conversation.user
    earlier = next((m["content"] for m in reversed(history) if m["role"] == "user"), "")
    topic = choose_topic(engine, topics(user, text), text, earlier)

    if topic in WRITES:
        try:
            name, arguments = change(engine, conversation, topic, text)
        except Ask as question:
            yield "text", str(question)
            return
        label = tools.TOOLS[name].label
        outcome = tools.run(conversation, name, arguments)
        yield "step", label, "done" if outcome.ok else "failed"
        if outcome.action:
            yield "text", "Here's the change. Check the details, then confirm it."
            yield "action", outcome.action
        elif outcome.ok:
            yield "text", "I'll remember that. You can see or remove it in Settings."
        else:
            yield "text", f"I couldn't prepare that. {outcome.content}"
        return

    yield "step", LABELS[topic], "running"
    figures = "\n".join(look_up(user, topic, text, earlier))
    yield "step", LABELS[topic], "done"
    written = []
    for piece in engine.write(history[-4:], text, figures):
        written.append(piece)
        yield "text", piece
    answer = "".join(written)
    if not answer.strip():
        raise EngineError("The model returned an empty reply. Try again, or pick another model.")
    if wrong := language.unsupported(answer, figures, text):
        yield "check", wrong
