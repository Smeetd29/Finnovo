"""What the assistant can look up and propose.

Each tool is a pydantic model (its schema is what the LLM sees, and its
validation is what guards us from bad arguments) plus a function that takes the
conversation and the validated input. Every query is scoped to the
conversation's owner; the model never supplies a user id.
"""

import json
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal

from django.core.serializers.json import DjangoJSONEncoder
from django.db.models import Q, Sum
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from finance.models import Category, Goal, Transaction
from finance.services import analytics, categorizing, forecast, market, pricing
from finance.services.common import profile_for, show_money, user_today

from . import actions


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Period(Input):
    start: date | None = Field(None, description="First day, YYYY-MM-DD. Default: 30 days ending today.")
    end: date | None = Field(None, description="Last day, YYYY-MM-DD. Default: today.")
    account: str | None = Field(None, description="Account name. Default: all accounts.")


class SearchTransactions(Period):
    query: str | None = Field(None, description="Text to find in the payee or notes.")
    category: str | None = Field(None, description="Category name.")
    direction: Literal["in", "out"] | None = Field(None, description="Only money in, or only money out.")
    sort: Literal["newest", "largest"] = "newest"
    limit: int = Field(20, ge=1, le=50)


class Budgets(Input):
    month: str | None = Field(None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$", description="YYYY-MM. Default: this month.")


class MonthlyReport(Input):
    months: Literal[6, 12] = 12


class Nothing(Input):
    pass


class Lever(Input):
    type: Literal["collect", "delay", "trim"] = Field(
        description="collect = an invoice is paid on time; delay = a bill is paid later; trim = cut everyday spending."
    )
    id: int | None = Field(None, description="Invoice id for collect, bill id for delay.")
    days: int | None = Field(None, ge=1, le=60, description="For delay.")
    percent: int | None = Field(None, ge=1, le=100, description="For trim.")


class Forecast(Input):
    days: int = Field(45, ge=7, le=180)
    what_if: list[Lever] = Field(default_factory=list, description="Changes to test together against the baseline.")


class Insights(Input):
    days: Literal[30, 90, 180] = 90


class Remember(Input):
    fact: str = Field(min_length=3, max_length=300, description="One lasting fact or preference, as a short sentence.")


class NewTransaction(Input):
    payee: str = Field(min_length=1, max_length=120)
    amount: Decimal = Field(description="Negative for money out, positive for money in.")
    account: str = Field(description="Account name.")
    category: str | None = Field(None, description="Category name.")
    day: date | None = Field(None, description="YYYY-MM-DD. Default: today.")
    notes: str = Field("", max_length=300)


class NewGoal(Input):
    title: str = Field(min_length=1, max_length=120)
    target_amount: Decimal = Field(gt=0)
    target_date: date
    current_amount: Decimal = Field(Decimal(0), ge=0)
    description: str = Field("", max_length=500)


class GoalProgress(Input):
    goal: str = Field(description="Goal title.")
    current_amount: Decimal = Field(ge=0, description="The new total saved so far, not the increase.")


class SetBudget(Input):
    category: str
    monthly_budget: Decimal = Field(ge=0)


class SetPrice(Input):
    product: str
    price: Decimal = Field(gt=0)


def window(user, args: Period):
    end = args.end or user_today(user)
    start = args.start or end - timedelta(days=29)
    if start > end or (end - start).days > 1100:
        raise actions.Problem("start must be on or before end, and within three years of it.")
    account = actions.account_named(user, args.account) if args.account else None
    return start, end, account


def get_overview(chat, args: Period):
    start, end, account = window(chat.user, args)
    data = analytics.summary(chat.user, start, end, account.id if account else None)
    del data["days"]
    data["accounts"] = [
        {"name": a.name, "kind": a.kind, "institution": a.institution, "balance": a.balance}
        for a in analytics.accounts_with_balance(chat.user)
    ]
    return data


def get_monthly_report(chat, args: MonthlyReport):
    return analytics.monthly_report(chat.user, args.months)


def search_transactions(chat, args: SearchTransactions):
    start, end, account = window(chat.user, args)
    rows = Transaction.objects.filter(user=chat.user, date__gte=start, date__lte=end)
    if account:
        rows = rows.filter(account=account)
    if args.category:
        rows = rows.filter(category=actions.category_named(chat.user, args.category))
    if args.query:
        rows = rows.filter(Q(payee__icontains=args.query) | Q(notes__icontains=args.query))
    if args.direction:
        rows = rows.filter(amount__gt=0) if args.direction == "in" else rows.filter(amount__lt=0)
    flows = rows.filter(is_transfer=False)
    order = ["-date", "-id"]
    if args.sort == "largest":
        order = ["amount"] if args.direction != "in" else ["-amount"]
    return {
        "from": start,
        "to": end,
        "matching": rows.count(),
        "money_in": flows.filter(amount__gt=0).aggregate(t=Sum("amount"))["t"] or 0,
        "money_out": -(flows.filter(amount__lt=0).aggregate(t=Sum("amount"))["t"] or 0),
        "note": "Totals cover every match and leave out transfers; transactions lists the first few.",
        "transactions": [
            {
                "date": t.date,
                "payee": t.payee,
                "amount": t.amount,
                "category": t.category.name if t.category else None,
                "account": t.account.name,
                **({"transfer": True} if t.is_transfer else {}),
                **({"notes": t.notes} if t.notes else {}),
            }
            for t in rows.select_related("account", "category").order_by(*order)[: args.limit]
        ],
    }


def get_budgets(chat, args: Budgets):
    today = user_today(chat.user)
    year, month = map(int, args.month.split("-")) if args.month else (today.year, today.month)
    return analytics.budgets(chat.user, year, month)


def get_forecast(chat, args: Forecast):
    levers = [lever.model_dump(exclude_none=True) for lever in args.what_if]
    for lever in levers:
        needs = {"collect": ["id"], "delay": ["id", "days"], "trim": ["percent"]}[lever["type"]]
        if any(n not in lever for n in needs):
            raise actions.Problem(f"{lever['type']} needs: {', '.join(needs)}.")
    data = forecast.build(chat.user, args.days, levers)
    scenario = data["scenario"]
    return {
        **{
            k: data[k]
            for k in (
                "today", "starting_cash", "threshold", "daily_spending", "lowest",
                "ending_balance", "first_shortfall", "recurring", "receivables", "payables",
                "suggestions",
            )
        },
        "weekly_balance": [
            {"date": p["date"], "balance": p["balance"], "low": p["low"], "high": p["high"]}
            for p in data["points"][6::7]
        ],
        "what_if": {k: scenario[k] for k in ("lowest", "ending_balance")} if scenario else None,
        "method": "Open invoices land when each customer usually pays, bills on their due date, "
        "repeating payees on rhythm, other spending at its 90-day average. low/high is an 80% band.",
    }


def get_goals(chat, args):
    today = user_today(chat.user)
    return [
        {
            "title": g.title,
            "description": g.description,
            "target_amount": g.target_amount,
            "current_amount": g.current_amount,
            "target_date": g.target_date,
            "days_left": (g.target_date - today).days,
        }
        for g in Goal.objects.filter(user=chat.user)
    ]


def get_products(chat, args):
    return pricing.products(chat.user)


def get_customer_insights(chat, args: Insights):
    return analytics.customer_insights(chat.user, args.days)


def get_market_news(chat, args):
    data = market.load()
    return {
        "live": data["news_live"],
        "indices": [{k: i[k] for k in ("symbol", "name", "price", "change_pct")} for i in data["indices"]],
        "headlines": [
            {"headline": n["headline"], "summary": n["summary"][:200], "source": n["source"], "url": n["url"]}
            for n in data["news"][:10]
        ],
    }


def remember(chat, args: Remember):
    return Proposed(actions.propose(chat, "memory", "Save to memory", [["Memory", args.fact]], {"text": args.fact}))


class Proposed(dict):
    """Marks a result that should show the user a confirmation card."""

    def __init__(self, action):
        super().__init__(
            status="awaiting_confirmation",
            note="A card with Confirm and Dismiss is on the user's screen. Nothing has changed yet.",
        )
        self.action = action


def shown(chat, value: Decimal) -> str:
    return show_money(value, profile_for(chat.user).currency)


def propose_transaction(chat, args: NewTransaction):
    account = actions.account_named(chat.user, args.account)
    category = actions.category_named(chat.user, args.category) if args.category else None
    if category is None:
        inferred = categorizing.Categorizer(chat.user).find(args.payee)
        category = Category.objects.filter(user=chat.user, pk=inferred).first() if inferred else None
    day = args.day or user_today(chat.user)
    return Proposed(
        actions.propose(
            chat, "transaction", f"Add transaction: {args.payee}",
            [["Amount", shown(chat, args.amount)], ["Account", account.name],
             ["Category", category.name if category else "None"], ["Date", day.isoformat()]]
            + ([["Notes", args.notes]] if args.notes else []),
            {"payee": args.payee, "amount": str(args.amount), "account": account.id,
             "category": category.id if category else None, "date": day.isoformat(), "notes": args.notes},
        )
    )


def propose_goal(chat, args: NewGoal):
    return Proposed(
        actions.propose(
            chat, "goal", f"Create goal: {args.title}",
            [["Target", shown(chat, args.target_amount)], ["Saved so far", shown(chat, args.current_amount)],
             ["Due", args.target_date.isoformat()]],
            args.model_dump(mode="json"),
        )
    )


def propose_goal_progress(chat, args: GoalProgress):
    goal = actions.goal_titled(chat.user, args.goal)
    return Proposed(
        actions.propose(
            chat, "goal_progress", f"Update goal: {goal.title}",
            [["Now", shown(chat, goal.current_amount)], ["Change to", shown(chat, args.current_amount)]],
            {"id": goal.id, "current_amount": str(args.current_amount)},
        )
    )


def propose_budget(chat, args: SetBudget):
    category = actions.category_named(chat.user, args.category)
    return Proposed(
        actions.propose(
            chat, "budget", f"Change {category.name} budget",
            [["Now", shown(chat, category.monthly_budget)], ["Change to", shown(chat, args.monthly_budget)]],
            {"id": category.id, "monthly_budget": str(args.monthly_budget)},
        )
    )


def propose_price(chat, args: SetPrice):
    product = actions.product_named(chat.user, args.product)
    return Proposed(
        actions.propose(
            chat, "price", f"Change price of {product.name}",
            [["Now", shown(chat, product.price)], ["Change to", shown(chat, args.price)],
             ["Unit cost", shown(chat, product.unit_cost)]],
            {"id": product.id, "price": str(args.price)},
        )
    )


@dataclass(frozen=True)
class Tool:
    run: Callable
    input: type[Input]
    label: str  # shown to the user while it runs
    description: str

    @property
    def name(self) -> str:
        return self.run.__name__


TOOLS = {
    t.name: t
    for t in [
        Tool(get_overview, Period, "Reading your overview",
             "Income, spending, net, savings rate, change against the previous period, spending by category, and every account balance. Start here for general questions."),
        Tool(get_monthly_report, MonthlyReport, "Reading your monthly report",
             "Compare income, spending and net by month, with spending by category and totals. The current month is marked incomplete."),
        Tool(search_transactions, SearchTransactions, "Searching transactions",
             "Find individual transactions, with totals across all matches. Use for questions about a payee, a category or a specific purchase."),
        Tool(get_budgets, Budgets, "Checking budgets",
             "Spending against each category's monthly budget for a calendar month, with the biggest payees in each."),
        Tool(get_forecast, Forecast, "Projecting cash flow",
             "Projected net cash day by day: lowest point, shortfalls, open invoices with each customer's lateness, unpaid bills, recurring payments and scored suggestions. Pass what_if to test changes."),
        Tool(get_goals, Nothing, "Looking at goals", "All savings and business goals with progress."),
        Tool(get_products, Nothing, "Checking products and vendors",
             "Every product's price, cost, margin, market price, stock level, reorder point, suggested price and vendor offers."),
        Tool(get_customer_insights, Insights, "Studying customer orders",
             "Order counts, revenue, average order value, repeat rate, busiest hours and days, and sales channels."),
        Tool(get_market_news, Nothing, "Reading market news", "Index prices and recent business headlines."),
        Tool(remember, Remember, "Preparing a memory",
             "Propose remembering a lasting fact or preference the user states about themselves or their business."),
        Tool(propose_transaction, NewTransaction, "Preparing a transaction", "Propose recording a transaction."),
        Tool(propose_goal, NewGoal, "Preparing a goal", "Propose a new goal."),
        Tool(propose_goal_progress, GoalProgress, "Preparing a goal update", "Propose a new saved amount for an existing goal."),
        Tool(propose_budget, SetBudget, "Preparing a budget change", "Propose a new monthly budget for a category."),
        Tool(propose_price, SetPrice, "Preparing a price change", "Propose a new selling price for a product."),
    ]
}


class Encoder(DjangoJSONEncoder):
    def default(self, value):
        return float(value) if isinstance(value, Decimal) else super().default(value)


def schema(tool: Tool) -> dict:
    return tool.input.model_json_schema()


@dataclass
class Outcome:
    content: str
    ok: bool
    action: object = None


def run(chat, name: str, arguments) -> Outcome:
    """Validate and execute one tool call. Mistakes come back as text the model can fix."""
    tool = TOOLS.get(name)
    if tool is None:
        return Outcome(f"There is no tool called {name}.", False)
    try:
        result = tool.run(chat, tool.input.model_validate(arguments))
    except ValidationError as exc:
        problems = "; ".join(
            f"{'.'.join(map(str, e['loc'])) or 'input'}: {e['msg']}" for e in exc.errors()
        )
        return Outcome(f"Invalid arguments. {problems}", False)
    except actions.Problem as exc:
        return Outcome(str(exc), False)
    return Outcome(
        json.dumps(result, cls=Encoder, ensure_ascii=False), True, getattr(result, "action", None)
    )
