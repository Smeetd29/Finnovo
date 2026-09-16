"""Plain-language things worth the user's attention right now, most urgent first."""

from ..models import Goal
from . import analytics, forecast, pricing
from .common import user_today

RANK = {"critical": 0, "warning": 1, "good": 2}


def build(user, projection: dict | None = None) -> list[dict]:
    today = user_today(user)
    projection = projection or forecast.build(user)
    out = []

    def add(level, title, detail, href, ask):
        out.append({"level": level, "title": title, "detail": detail, "href": href, "ask": ask})

    dip = projection["first_shortfall"]
    if dip:
        when = f"{dip['date']:%b} {dip['date'].day}"
        add(
            "critical",
            f"Cash dips below your floor on {when}",
            f"{dip['day']} days away at the current pace.",
            "/cash-flow-time-machine",
            f"Why does my cash dip below my floor around {when}, and what should I do about it?",
        )
    late = [r for r in projection["receivables"] if r["overdue_days"]]
    if late:
        names = ", ".join(dict.fromkeys(r["customer"] for r in late))
        add(
            "warning",
            f"{len(late)} invoice{'s' if len(late) > 1 else ''} overdue",
            f"Waiting on {names}.",
            "/cash-flow-time-machine",
            f"Draft a short, friendly payment reminder for my overdue invoices ({names}).",
        )
    month = analytics.budgets(user, today.year, today.month)
    over = [c for c in month["categories"] if c["budget"] and c["spent"] > c["budget"]]
    for c in sorted(over, key=lambda c: c["budget"] - c["spent"])[:2]:
        add(
            "warning",
            f"{c['name']} is over budget",
            f"{round(float(c['spent'] / c['budget'] * 100))}% of this month's budget used.",
            "/categories",
            f"What is driving my {c['name']} spending this month and how can I bring it down?",
        )
    low = [p for p in pricing.products(user) if p["needs_reorder"]]
    if low:
        first = min(low, key=lambda p: p["days_of_stock"])
        add(
            "warning",
            f"Reorder {first['name']}" + (f" and {len(low) - 1} more" if len(low) > 1 else ""),
            f"About {first['days_of_stock']:.0f} days of stock left; delivery takes {first['lead_time_days']}.",
            "/vendors",
            f"Which vendor should I reorder {first['name']} from, and how many units?",
        )
    for goal in Goal.objects.filter(user=user, target_date__gte=today):
        left = (goal.target_date - today).days
        if goal.current_amount < goal.target_amount and left <= 14:
            add(
                "warning",
                f"“{goal.title}” is due in {left} days",
                f"{round(float(goal.current_amount / goal.target_amount * 100))}% complete.",
                "/goals",
                f"Am I on track for my goal “{goal.title}”? What would it take to finish it?",
            )
    if not out:
        add("good", "Nothing needs your attention", "Cash, budgets and stock all look steady.", "/", "How are my finances looking overall?")
    return sorted(out, key=lambda a: RANK[a["level"]])[:5]
