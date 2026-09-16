"""Day-by-day projection of net cash.

Four things move the balance:
  1. open invoices, on the date each customer is likely to pay (their own
     payment history decides how late);
  2. open bills, on their due date;
  3. payees that repeat on a weekly, two-weekly or monthly rhythm;
  4. everything else you spend, spread evenly at its recent daily average.

One-off income is never extrapolated, so the projection leans cautious.

The low/high band comes from replaying the period many times with each customer's
past delays, each repeating payee's past amounts and past daily spending drawn at
random, then taking the 10th and 90th percentile of every day's balance.
"""

import calendar
import random
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from statistics import mean, median, pstdev

from ..models import Bill, Invoice, Transaction
from .analytics import net_cash
from .common import cents, profile_for, user_today

LOOKBACK_DAYS = 120
BURN_DAYS = 90
HISTORY_DAYS = 30
RUNS = 300
LATE_RISK_PCT = 50


@dataclass(frozen=True)
class Event:
    day: date
    label: str
    amount: float
    source: str  # invoice | bill | recurring | planned
    ref: int | None = None


@dataclass(frozen=True)
class Recurring:
    payee: str
    amount: float
    every: str  # weekly | fortnightly | monthly
    last: date
    amounts: tuple[float, ...] = ()


def add_months(day: date, count: int, anchor: int) -> date:
    index = day.year * 12 + day.month - 1 + count
    year, month = divmod(index, 12)
    month += 1
    return date(year, month, min(anchor, calendar.monthrange(year, month)[1]))


def detect_recurring(rows, today: date) -> dict[tuple[str, bool], Recurring]:
    """rows: (date, payee, amount). Keyed by (lower-case payee, is income)."""
    groups = defaultdict(list)
    for day, payee, amount in rows:
        groups[(payee.strip().lower(), amount > 0)].append((day, float(amount), payee))

    found = {}
    for key, items in groups.items():
        items.sort()
        days = [d for d, _, _ in items]
        if len(set(days)) < 3 or len(set(days)) != len(days):
            continue
        gaps = [(b - a).days for a, b in zip(days, days[1:])]
        typical = median(gaps)
        for every, low, high, slack in (
            ("weekly", 6, 8, 2),
            ("fortnightly", 13, 15, 3),
            ("monthly", 27, 32, 5),
        ):
            if low <= typical <= high and all(abs(g - typical) <= slack for g in gaps):
                break
        else:
            continue
        amounts = [a for _, a, _ in items]
        if pstdev(amounts) > 0.3 * abs(mean(amounts)):
            continue
        if (today - days[-1]).days > typical * 1.5:
            continue  # it has stopped
        found[key] = Recurring(items[-1][2], mean(amounts[-3:]), every, days[-1], tuple(amounts))
    return found


def occurrences(item: Recurring, today: date, end: date) -> list[date]:
    out, step = [], 1
    while True:
        if item.every == "monthly":
            day = add_months(item.last, step, item.last.day)
        else:
            day = item.last + timedelta(days=step * (7 if item.every == "weekly" else 14))
        if day > end:
            return out
        # Something due but not yet seen is assumed to land tomorrow.
        out.append(max(day, today + timedelta(days=1)))
        step += 1


def customer_habits(user) -> dict[int, dict]:
    habits = defaultdict(list)
    for cid, due, paid in Invoice.objects.filter(user=user, paid_on__isnull=False).values_list(
        "customer_id", "due_date", "paid_on"
    ):
        habits[cid].append((paid - due).days)
    return {
        cid: {
            "paid_invoices": len(late),
            # Smoothed so one late invoice does not read as "always late".
            "late_pct": round((sum(d > 0 for d in late) + 1) / (len(late) + 2) * 100),
            "typical_delay_days": max(0, round(mean(late))),
            "delays": late,
        }
        for cid, late in habits.items()
    }


UNKNOWN_HABIT = {"paid_invoices": 0, "late_pct": 50, "typical_delay_days": 0, "delays": []}


def receivables(user, today: date) -> list[dict]:
    habits = customer_habits(user)
    out = []
    for inv in Invoice.objects.filter(user=user, paid_on__isnull=True).select_related("customer"):
        habit = habits.get(inv.customer_id, UNKNOWN_HABIT)
        expected = inv.due_date + timedelta(days=habit["typical_delay_days"])
        out.append(
            {
                "id": inv.id,
                "customer": inv.customer.name,
                "amount": inv.amount,
                "due_date": inv.due_date,
                "overdue_days": max(0, (today - inv.due_date).days),
                "expected_date": max(expected, today + timedelta(days=3))
                if inv.due_date <= today
                else expected,
                **habit,
            }
        )
    return sorted(out, key=lambda r: (r["expected_date"], r["id"]))


def payables(user, today: date) -> list[dict]:
    return [
        {
            "id": b.id,
            "payee": b.payee,
            "kind": b.kind,
            "amount": b.amount,
            "due_date": b.due_date,
            "overdue_days": max(0, (today - b.due_date).days),
        }
        for b in Bill.objects.filter(user=user, paid_on__isnull=True)
    ]


def simulate(start_cash: float, today: date, days: int, events: list[Event], burn: float):
    by_day = defaultdict(list)
    for event in events:
        by_day[event.day].append(event)
    balance, out = start_cash, []
    for offset in range(1, days + 1):
        day = today + timedelta(days=offset)
        todays = by_day.get(day, [])
        incoming = sum(e.amount for e in todays if e.amount > 0)
        outgoing = -sum(e.amount for e in todays if e.amount < 0)
        balance += incoming - outgoing - burn
        out.append(
            {
                "day": offset,
                "date": day,
                "balance": round(balance, 2),
                "incoming": round(incoming, 2),
                "outgoing": round(outgoing + burn, 2),
                "events": [
                    {"label": e.label, "amount": round(e.amount, 2), "source": e.source}
                    for e in todays
                ],
            }
        )
    return out


def apply_levers(events, burn, levers, invoices, today):
    """What-if changes: collect an invoice on time, delay a bill, trim spending."""
    due = {r["id"]: r["due_date"] for r in invoices}
    for lever in levers:
        kind, ref = lever["type"], lever.get("id")
        if kind == "trim":
            burn *= 1 - lever["percent"] / 100
        elif kind == "collect" and ref in due:
            target = max(due[ref], today + timedelta(days=3))
            events = [
                Event(min(e.day, target), e.label, e.amount, e.source, e.ref)
                if e.source == "invoice" and e.ref == ref
                else e
                for e in events
            ]
        elif kind == "delay":
            events = [
                Event(e.day + timedelta(days=lever["days"]), e.label, e.amount, e.source, e.ref)
                if e.source == "bill" and e.ref == ref
                else e
                for e in events
            ]
    return events, burn


def build(user, days: int = 45, levers: list[dict] | None = None) -> dict:
    today = user_today(user)
    end = today + timedelta(days=days)
    threshold = float(profile_for(user).low_cash_threshold)
    start_cash = float(net_cash(user))
    invoices, bills = receivables(user, today), payables(user, today)

    ledger = list(
        Transaction.objects.filter(
            user=user, is_transfer=False, date__gt=today - timedelta(days=LOOKBACK_DAYS)
        ).values_list("date", "payee", "amount")
    )
    past = [r for r in ledger if r[0] <= today]
    recurring = detect_recurring(past, today)
    bill_payees = {
        p.strip().lower() for p in Bill.objects.filter(user=user).values_list("payee", flat=True)
    }
    open_bills = defaultdict(list)
    for b in bills:
        open_bills[b["payee"].strip().lower()].append(b["due_date"])

    events = [
        Event(r["expected_date"], r["customer"], float(r["amount"]), "invoice", r["id"])
        for r in invoices
    ]
    events += [
        Event(max(b["due_date"], today + timedelta(days=1)), b["payee"], -float(b["amount"]), "bill", b["id"])
        for b in bills
    ]
    events += [Event(d, payee, float(a), "planned") for d, payee, a in ledger if d > today]
    for (payee, _), item in recurring.items():
        for day in occurrences(item, today, end):
            # A bill already entered for this payment replaces the guess.
            if not any(abs((day - due).days) <= 7 for due in open_bills.get(payee, [])):
                events.append(Event(day, item.payee, item.amount, "recurring"))

    first = min((r[0] for r in past), default=today)
    window = max(1, min(BURN_DAYS, (today - first).days + 1))
    since = today - timedelta(days=window - 1)
    daily = defaultdict(float)
    for day, payee, amount in past:
        key = payee.strip().lower()
        if amount < 0 and day >= since and (key, False) not in recurring and key not in bill_payees:
            daily[day] -= float(amount)
    series = [daily.get(since + timedelta(days=i), 0.0) for i in range(window)]
    burn = mean(series)

    def run(active):
        ev, b = apply_levers(events, burn, active, invoices, today)
        return simulate(start_cash, today, days, ev, b)

    baseline = run([])
    low = min(baseline, key=lambda p: p["balance"])
    band = uncertainty(start_cash, today, days, events, series, invoices, recurring)
    for point, (lower, upper) in zip(baseline, band):
        # The central line is a plan, not a median; keep it inside its own band.
        point["low"] = round(min(lower, point["balance"]), 2)
        point["high"] = round(max(upper, point["balance"]), 2)
    for r in invoices:
        del r["delays"]

    result = {
        "today": today,
        "days": days,
        "starting_cash": round(start_cash, 2),
        "threshold": threshold,
        "daily_spending": round(burn, 2),
        "history": history(user, today, start_cash),
        "points": baseline,
        "lowest": {k: low[k] for k in ("day", "date", "balance")},
        "ending_balance": baseline[-1]["balance"],
        "first_shortfall": next(
            ({k: p[k] for k in ("day", "date", "balance")} for p in baseline if p["balance"] < threshold),
            None,
        ),
        "recurring": sorted(
            (
                {"payee": r.payee, "amount": cents(r.amount), "every": r.every, "last": r.last}
                for r in recurring.values()
            ),
            key=lambda r: r["amount"],
        ),
        "receivables": invoices,
        "payables": bills,
        "suggestions": suggestions(run, low, invoices, bills, burn),
        "scenario": None,
    }
    if levers:
        scenario = run(levers)
        dip = min(scenario, key=lambda p: p["balance"])
        result["scenario"] = {
            "points": [{"date": p["date"], "balance": p["balance"]} for p in scenario],
            "lowest": {k: dip[k] for k in ("day", "date", "balance")},
            "ending_balance": scenario[-1]["balance"],
        }
    return result


def uncertainty(start_cash, today, days, events, series, invoices, recurring):
    """10th and 90th percentile balance for each day, from repeated random replays."""
    rng = random.Random(today.toordinal())  # the same day always draws the same band
    delays = {r["id"]: (r["due_date"], r["delays"]) for r in invoices}
    past = {r.payee: r.amounts for r in recurring.values()}
    columns = [[] for _ in range(days)]
    for _ in range(RUNS):
        moves = [-x for x in rng.choices(series, k=days)]
        for e in events:
            day, amount = e.day, e.amount
            if e.source == "invoice" and delays[e.ref][1]:
                due, seen = delays[e.ref]
                day = max(due + timedelta(days=rng.choice(seen)), today + timedelta(days=1))
                if due <= today:  # already late, so past punctuality says little
                    day = today + timedelta(days=rng.randint(1, 14))
            elif e.source == "recurring" and past.get(e.label):
                amount = rng.choice(past[e.label])
            offset = (day - today).days
            if 1 <= offset <= days:
                moves[offset - 1] += amount
        balance = start_cash
        for column, move in zip(columns, moves):
            balance += move
            column.append(balance)
    cut = RUNS // 10
    return [(c[cut], c[-cut - 1]) for c in map(sorted, columns)]


def suggestions(run, low, invoices, bills, burn) -> list[dict]:
    """Candidate actions, each scored by re-running the projection with it applied."""
    candidates = []
    for r in invoices:
        if r["late_pct"] >= LATE_RISK_PCT or r["overdue_days"]:
            detail = (
                f"{r['overdue_days']} days overdue."
                if r["overdue_days"]
                else f"{r['late_pct']}% chance of paying late, typically by {r['typical_delay_days']} days."
            )
            candidates.append(
                (f"Follow up with {r['customer']}", detail, {"type": "collect", "id": r["id"]})
            )
    before_low = [b for b in bills if b["due_date"] <= low["date"]]
    for b in sorted(before_low, key=lambda b: -b["amount"])[:3]:
        candidates.append(
            (
                f"Ask {b['payee']} for 10 more days",
                f"Due {b['due_date']:%b} {b['due_date'].day}, before the lowest point.",
                {"type": "delay", "id": b["id"], "days": 10},
            )
        )
    if burn > 1:
        candidates.append(
            (
                "Trim everyday spending by 15%",
                "Applies to non-recurring purchases only.",
                {"type": "trim", "percent": 15},
            )
        )
    scored = []
    for title, detail, lever in candidates:
        gain = min(p["balance"] for p in run([lever])) - low["balance"]
        if gain >= 1:
            scored.append(
                {
                    "key": f"{lever['type']}-{lever.get('id', 'all')}",
                    "title": title,
                    "detail": detail,
                    "lever": lever,
                    "raises_low_by": round(gain, 2),
                }
            )
    return sorted(scored, key=lambda s: -s["raises_low_by"])[:4]


def history(user, today: date, cash_today: float) -> list[dict]:
    """Actual net cash for the last month, walked back from today's balance."""
    moves = defaultdict(float)
    start = today - timedelta(days=HISTORY_DAYS)
    for day, amount in Transaction.objects.filter(
        user=user, date__gt=start, date__lte=today
    ).values_list("date", "amount"):
        moves[day] += float(amount)
    balance, out = cash_today, []
    for offset in range(HISTORY_DAYS + 1):
        day = today - timedelta(days=offset)
        out.append({"date": day, "balance": round(balance, 2)})
        balance -= moves.get(day, 0.0)
    return out[::-1]
