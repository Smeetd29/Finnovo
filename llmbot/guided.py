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
    "report": "monthly reports, comparing months, best or worst month for net income",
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
    "report": "Reading your monthly report",
    "budgets": "Checking budgets", "forecast": "Projecting cash flow", "goals": "Looking at goals",
    "products": "Checking products and vendors", "customers": "Studying customer orders",
    "news": "Reading market news", "overall": "Reading your overview", "other": "Checking your cash",
}


class Ask(Exception):
    """Something is missing; the text asks the user for it."""


def names(queryset, field="name") -> list[str]:
    return list(queryset.order_by().values_list(field, flat=True).distinct())


def follow_up(text: str) -> bool:
    low = text.strip().lower()
    return bool(
        re.match(r"^(?:what|how) about\b", low)
        or re.match(r"^and\s+(?:last|this|next|in|for|at|from|yesterday|today|\d)\b", low)
        or re.match(r"^(?:please\s+)?(?:raise|lower|change|set|update)\s+(?:it|that)\b", low)
    )


def topics(user, text: str) -> dict[str, str]:
    """Only the topics this sentence could be about."""
    low = text.lower()
    question = language.is_question(text)
    if not question and re.match(r"\s*(?:please )?(?:remember|note)\b", low):
        return {"remember": WRITES["remember"]}
    goal = language.mentioned(text, names(Goal.objects.filter(user=user), "title"))
    if question or follow_up(text):
        options = dict(READS) | OTHER
        if re.search(r"\bstock markets?\b|\bmarkets? (?:today|news)\b|\bheadlines?\b", low):
            return {"news": READS["news"]}
        if re.search(r"\bmonthly reports?\b|\b(?:best|worst|most profitable|strongest|weakest) months?\b|\bwhich month\b.*\b(?:most|least|highest|lowest)\b|\bmonth[- ](?:by[- ]month|over[- ]month)\b", low):
            return {"report": READS["report"]}
        if re.search(r"\b(?:reorder\w*|restock\w*|vendors?|suppliers?|prices?|inventory)\b|\brunning out of\b|\bin stock\b", low):
            return {"products": READS["products"]}
        if re.search(r"\bbudgets?\b", low):
            return {"budgets": READS["budgets"]}
        if re.search(r"\b(?:cash|owe[sd]?|invoices?|bills?)\b", low):
            return {"forecast": READS["forecast"]}
        if re.search(r"\b(?:busiest|sales channels?|customers?|orders?)\b", low):
            return {"customers": READS["customers"]}
        if payee_in(user, text):
            return {"transactions": READS["transactions"]}
        if re.search(r"\b(?:revenue|income|earn(?:ed)?|profit|sav(?:e|ings?) rate)\b", low) and language.period(text, tools.user_today(user)):
            return {"spending": READS["spending"]}
        if re.search(r"\b(?:spend|spent|spending)\b|\bwhere did my money go\b", low):
            return {"spending": READS["spending"]}
        if goal and re.search(r"\bgoals?\b", low) or re.search(r"\bmy goals?\b", low):
            return {"goals": READS["goals"]}
        if re.search(r"\bfinanc(?:es|ially)\b|\bhow (?:am i|are things|is (?:my )?(?:business|money)) (?:doing|going|looking)\b", low):
            return {"overall": "how things are going overall"}
        return options
    money, options = language.amounts(text), dict(OTHER)
    if re.fullmatch(r"\s*(?:hi|hey|hello)[!.\s]*", low):
        return options
    product = language.mentioned(text, names(Product.objects.filter(user=user)))
    if re.search(r"\bprice\b", low) or product and re.search(r"\b(?:suggest\w*|raise|lower|sell)\b", low):
        return {"set_price": WRITES["set_price"]}
    if re.search(r"\bbudgets?\b", low):
        k = "set_budget" if re.search(r"\b(?:set|raise|lower|change|update|increase|decrease)\b", low) else "budgets"
        return {k: (WRITES | READS)[k]}
    if re.search(r"\b(?:save|saving) (?:up )?.*\bfor\b|\b(?:new|create|add) (?:a )?(?:savings )?goal\b", low):
        return {"add_goal": WRITES["add_goal"]}
    if goal and re.search(r"\b(?:saved|put|update|add|progress)\b", low):
        return {"goal_progress": WRITES["goal_progress"]}
    if re.search(r"\b(?:paid|received|spent|record|got|sold|deposit(?:ed)?)\b|\badd\s+(?:a\b|(?:[$€£₹]|rs\.?\s*)?\d)", low):
        return {"add_transaction": WRITES["add_transaction"]}
    if money:
        return options | {k: WRITES[k] for k in ("add_transaction", "add_goal")}
    return options | READS


def payee_in(user, text: str) -> str | None:
    low = f" {re.sub(r'[^a-z0-9& ]', ' ', text.lower())} "
    found = [p for p in names(Transaction.objects.filter(user=user), "payee") if len(p) > 2 and f" {re.sub(r'[^a-z0-9& ]', ' ', p.lower())} " in low]
    return max(found, key=len, default=None)


def route(user, engine, text: str, earlier: str = "") -> str:
    options = topics(user, text)
    if earlier and follow_up(text) and len(options) > 1:
        previous = topics(user, earlier)
        options = {k: v for k, v in previous.items() if k in READS} or options
    return choose_topic(engine, options, text, earlier)


def choose_topic(engine, options: dict, text: str, earlier: str = "") -> str:
    if len(options) == 1:
        return next(iter(options))
    system = "Pick the one topic that fits the user's message to a finance app.\n" + "\n".join(f"- {k}: {v}" for k, v in options.items())
    messages = [{"role": "system", "content": system}]
    for question, topic in EXAMPLES:
        if topic in options:
            messages += [{"role": "user", "content": question}, {"role": "assistant", "content": f'{{"topic": "{topic}"}}'}]
    asked = f"(Before this they asked: {earlier[:200]})\n{text}" if earlier and follow_up(text) else text
    messages.append({"role": "user", "content": asked[:1500]})
    schema = {"type": "object", "properties": {"topic": {"enum": list(options)}}, "required": ["topic"]}
    topic = engine.choose(messages, schema).get("topic")
    return topic if topic in options else next(iter(options))


# --- changes ------------------------------------------------------------------


def one_amount(text: str, what: str):
    found = language.amounts(text)
    if len(set(found)) != 1:
        raise Ask(f"What should the {what} be? Send it with a single amount, like 250.")
    if re.search(r"\bby\s+(?:[$€£₹]|rs\.?\s*)?\s?\d", text.lower()):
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
        },
        "required": ["payee", "direction"],
    }
    found = engine.choose(
        [
            {"role": "system", "content": "Fill in the payment the user describes. payee is the shop, person or company only, copied from the message."},
            {"role": "user", "content": "I paid 12.50 at City Parking today"},
            {"role": "assistant", "content": '{"payee": "City Parking", "direction": "paid"}'},
            {"role": "user", "content": text[:500]},
        ],
        schema,
    )
    payee = str(found.get("payee") or "").strip(" .\"'")
    if not payee or not re.search(rf"(?<!\w){re.escape(payee)}(?!\w)", text, re.I):
        raise Ask("Who was the payment to or from?")
    last = Transaction.objects.filter(user=user, payee__iexact=payee, is_transfer=False).select_related("account").first()
    received = bool(re.search(
        r"\b(?:received|got paid|paid me|refund(?:ed)?|deposit(?:ed)?|earned|sold)\b"
        r"|\bgot\s+(?:[$€£₹]|rs\.?\s*)?\s*\d.+\bfrom\b", text.lower()
    ))
    return {
        "payee": last.payee if last else payee,
        "amount": str(amount if received else -amount),
        "account": account or (last.account.name if last else accounts[0]),
        "category": category if category in categories else None,
        "day": language.past_day(text, tools.user_today(user)).isoformat(),
    }


def change(engine, conversation, topic: str, text: str, earlier: str = "") -> tuple[str, dict]:
    """The tool and arguments for a change the user asked for."""
    user = conversation.user
    if topic == "add_transaction":
        return "propose_transaction", transaction_args(engine, user, text)
    if topic == "set_budget":
        categories = names(Category.objects.filter(user=user))
        category = language.mentioned(text, categories) or language.mentioned(earlier, categories)
        if not category:
            raise Ask("Which category's budget should I change?")
        return "propose_budget", {"category": category, "monthly_budget": str(one_amount(text, "budget"))}
    if topic == "set_price":
        products = names(Product.objects.filter(user=user))
        product = language.mentioned(text, products) or language.mentioned(earlier, products)
        if not product:
            raise Ask("Which product's price should I change?")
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
    if re.fullmatch(r"(?:please\s+)?(?:remember|note)(?:\s+(?:this|that))?[.!]?", text.strip(), re.I):
        raise Ask("What should I remember?")
    return "remember", {"fact": fact[:1].upper() + fact[1:300]}


# --- the turn -----------------------------------------------------------------


def look_up(user, topic: str, text: str, earlier: str = "") -> list[str]:
    books = Books(user)
    earlier = earlier if follow_up(text) else ""
    period = language.period(text, books.today)
    if topic == "transactions":
        categories = names(Category.objects.filter(user=user))
        payee, category = payee_in(user, text), language.mentioned(text, categories)
        if not (payee or category) and earlier:
            payee = payee_in(user, earlier)
            category = language.mentioned(earlier, categories)
        return books.transactions(period or language.period(earlier, books.today), payee, category)
    if topic in ("spending", "budgets"):
        return getattr(books, topic)(period)
    if topic == "report":
        return books.report(6 if re.search(r"\b(?:6|six)\s+months\b", text, re.I) else 12)
    return getattr(books, topic)()


def run(conversation, text: str, engine, history: list[dict]):
    """Yields ("step", label, state), ("text", piece), ("action", action) and
    ("check", figures) as they happen."""
    user = conversation.user
    history = history[-4:] if follow_up(text) else []
    earlier = next((m["content"] for m in reversed(history) if m["role"] == "user"), "")
    if earlier and not language.is_question(text) and re.match(r"\s*(?:please\s+)?(?:raise|lower|change|set|update)\s+(?:it|that)\b", text, re.I):
        previous = topics(user, earlier)
        topic = next(iter(previous)) if len(previous) == 1 else None
    else:
        topic = None
    topic = topic if topic in WRITES else route(user, engine, text, earlier)

    if topic in WRITES:
        try:
            name, arguments = change(engine, conversation, topic, text, earlier)
        except Ask as question:
            yield "text", str(question)
            return
        label = tools.TOOLS[name].label
        outcome = tools.run(conversation, name, arguments)
        yield "step", label, "done" if outcome.ok else "failed"
        if outcome.action:
            yield "text", "Here's the change. Check the details, then confirm it."
            yield "action", outcome.action
        else:
            yield "text", f"I couldn't prepare that. {outcome.content}"
        return

    yield "step", LABELS[topic], "running"
    figures = "\n".join(look_up(user, topic, text, earlier))
    yield "step", LABELS[topic], "done"
    if topic == "spending" and figures.startswith("There are no transactions for "):
        yield "text", figures
        return
    written = []
    for piece in engine.write(history, text, figures):
        written.append(piece)
        yield "text", piece
    answer = "".join(written)
    if not answer.strip():
        raise EngineError("The model returned an empty reply. Try again, or pick another model.")
    if wrong := language.unsupported(answer, figures, text):
        yield "check", wrong
