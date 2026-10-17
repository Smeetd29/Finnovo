"""Reads that turn a user's ledger into the numbers the app and the assistant show."""

import calendar
from collections import Counter, defaultdict
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import DecimalField, F, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce, TruncMonth

from ..models import Account, Category, Order, Transaction
from .common import cents, pct_change, user_today, user_zone

ZERO = Decimal("0")
MONEY = DecimalField(max_digits=14, decimal_places=2)


def accounts_with_balance(user, on: date | None = None):
    on = on or user_today(user)
    posted = (
        Transaction.objects.filter(account=OuterRef("pk"), date__lte=on)
        .order_by()
        .values("account")
        .annotate(total=Sum("amount"))
        .values("total")
    )
    return Account.objects.filter(user=user).annotate(
        balance=F("opening_balance")
        + Coalesce(Subquery(posted, output_field=MONEY), Value(ZERO), output_field=MONEY)
    )


def net_cash(user) -> Decimal:
    return sum((a.balance for a in accounts_with_balance(user)), ZERO)


def flows(user, start: date, end: date, account_id: int | None = None):
    """Income and spending rows; transfers between own accounts are neither."""
    qs = Transaction.objects.filter(
        user=user, date__gte=start, date__lte=end, is_transfer=False
    )
    return qs.filter(account_id=account_id) if account_id else qs


def totals(qs) -> tuple[Decimal, Decimal]:
    row = qs.aggregate(
        income=Coalesce(Sum("amount", filter=Q(amount__gt=0)), Value(ZERO), output_field=MONEY),
        spent=Coalesce(Sum("amount", filter=Q(amount__lt=0)), Value(ZERO), output_field=MONEY),
    )
    return row["income"], -row["spent"]


def spending_by_category(qs) -> dict[int | None, Decimal]:
    rows = qs.filter(amount__lt=0).order_by().values("category_id").annotate(total=Sum("amount"))
    return {r["category_id"]: -r["total"] for r in rows}


def summary(user, start: date, end: date, account_id: int | None = None) -> dict:
    length = (end - start).days + 1
    prev_end = start - timedelta(days=1)
    prev_start = prev_end - timedelta(days=length - 1)

    current = flows(user, start, end, account_id)
    previous = flows(user, prev_start, prev_end, account_id)
    income, spent = totals(current)
    prev_income, prev_spent = totals(previous)

    by_day: dict[date, list[Decimal]] = defaultdict(lambda: [ZERO, ZERO])
    for row in current.order_by().values("date").annotate(
        inc=Sum("amount", filter=Q(amount__gt=0)), out=Sum("amount", filter=Q(amount__lt=0))
    ):
        by_day[row["date"]] = [row["inc"] or ZERO, -(row["out"] or ZERO)]

    names = dict(Category.objects.filter(user=user).values_list("id", "name"))
    now, before = spending_by_category(current), spending_by_category(previous)
    categories = sorted(
        (
            {
                "id": cid,
                "name": names.get(cid, "Uncategorized"),
                "spent": amount,
                "share_pct": round(float(amount / spent * 100), 1) if spent else 0,
                "change_pct": pct_change(amount, before.get(cid)),
            }
            for cid, amount in now.items()
        ),
        key=lambda c: -c["spent"],
    )

    balances = accounts_with_balance(user)
    if account_id:
        balances = balances.filter(pk=account_id)
    net = income - spent
    return {
        "range": {"from": start, "to": end, "days": length},
        "previous_range": {"from": prev_start, "to": prev_end},
        "balance": sum((a.balance for a in balances), ZERO),
        "income": income,
        "expenses": spent,
        "net": net,
        "savings_rate_pct": round(float(net / income * 100), 1) if income else None,
        "changes": {
            "income": pct_change(income, prev_income),
            "expenses": pct_change(spent, prev_spent),
            "net": pct_change(net, prev_income - prev_spent),
        },
        "days": [
            {"date": d, "income": by_day[d][0], "expenses": by_day[d][1]}
            for d in (start + timedelta(days=i) for i in range(length))
        ],
        "categories": categories,
    }


def month_bounds(year: int, month: int) -> tuple[date, date]:
    return date(year, month, 1), date(year, month, calendar.monthrange(year, month)[1])


def monthly_report(user, months: int) -> dict:
    today = user_today(user)
    dates, cursor = [], today.replace(day=1)
    for _ in range(months):
        dates.append(cursor)
        cursor = (cursor - timedelta(days=1)).replace(day=1)
    dates.reverse()
    flows_by_month = flows(user, dates[0], today).order_by().annotate(month=TruncMonth("date"))
    grouped = {
        row["month"]: (row["income"] or ZERO, -(row["spent"] or ZERO))
        for row in flows_by_month.values("month").annotate(
            income=Sum("amount", filter=Q(amount__gt=0)),
            spent=Sum("amount", filter=Q(amount__lt=0)),
        )
    }
    periods = []
    for month in dates:
        income, spending = grouped.get(month, (ZERO, ZERO))
        periods.append({
            "month": month.strftime("%Y-%m"), "income": income, "spending": spending,
            "net": income - spending, "incomplete": month == dates[-1],
        })

    amounts = defaultdict(dict)
    for row in flows_by_month.filter(amount__lt=0).values("category_id", "month").annotate(spent=Sum("amount")):
        amounts[row["category_id"]][row["month"].strftime("%Y-%m")] = -row["spent"]
    names = dict(Category.objects.filter(user=user).values_list("id", "name"))
    categories = sorted(
        (
            {"id": pk, "name": names.get(pk, "Uncategorized"), "months": values, "total": sum(values.values(), ZERO)}
            for pk, values in amounts.items()
        ),
        key=lambda row: (-row["total"], row["name"].casefold(), row["id"] or 0),
    )
    return {
        "range": {"from": dates[0], "to": today},
        "months": periods,
        "categories": categories,
        "totals": {key: sum((row[key] for row in periods), ZERO) for key in ("income", "spending", "net")},
    }


def budgets(user, year: int, month: int) -> dict:
    """Spending against each category's monthly budget for one calendar month."""
    start, end = month_bounds(year, month)
    prev_start, prev_end = month_bounds(*((year - 1, 12) if month == 1 else (year, month - 1)))
    today = user_today(user)
    if start <= today <= end:
        # Compare a part-finished month with the same stretch of the last one.
        prev_end = min(prev_end, prev_start + (today - start))

    current = flows(user, start, end)
    spent = spending_by_category(current)
    before = spending_by_category(flows(user, prev_start, prev_end))
    payees: dict[int | None, list] = defaultdict(list)
    for row in (
        current.filter(amount__lt=0)
        .order_by()
        .values("category_id", "payee")
        .annotate(total=Sum("amount"))
        .order_by("total")
    ):
        payees[row["category_id"]].append({"name": row["payee"], "value": -row["total"]})

    rows = []
    for category in Category.objects.filter(user=user):
        value = spent.pop(category.id, ZERO)
        rows.append(
            {
                "id": category.id,
                "name": category.name,
                "spent": value,
                "budget": category.monthly_budget,
                "change_pct": pct_change(value, before.get(category.id)),
                "top_payees": payees[category.id][:4],
            }
        )
    uncategorized = spent.pop(None, ZERO)
    return {
        "month": f"{year:04d}-{month:02d}",
        "spent": sum((r["spent"] for r in rows), ZERO) + uncategorized,
        "budget": sum((r["budget"] for r in rows), ZERO),
        "uncategorized": uncategorized,
        "elapsed_pct": round(
            min(max((today - start).days + 1, 0), (end - start).days + 1)
            / ((end - start).days + 1)
            * 100
        ),
        "categories": rows,
    }


def customer_insights(user, days: int = 90) -> dict:
    zone = user_zone(user)
    since = user_today(user) - timedelta(days=days - 1)
    hours, weekdays, channels, customers = Counter(), Counter(), Counter(), Counter()
    revenue, count = ZERO, 0
    rows = Order.objects.filter(user=user, placed_at__gte=_midnight(since, zone))
    for placed_at, channel, ref, amount in rows.values_list(
        "placed_at", "channel", "customer_ref", "amount"
    ):
        local = placed_at.astimezone(zone)
        hours[local.hour] += 1
        weekdays[local.weekday()] += 1
        channels[channel] += 1
        customers[ref] += 1
        revenue += amount
        count += 1
    repeat = sum(1 for n in customers.values() if n > 1)
    names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    return {
        "days": days,
        "orders": count,
        "revenue": revenue,
        "average_order_value": cents(revenue / count) if count else ZERO,
        "customers": len(customers),
        "repeat_rate_pct": round(repeat / len(customers) * 100, 1) if customers else 0,
        "peak_hour": hours.most_common(1)[0][0] if hours else None,
        "peak_day": names[weekdays.most_common(1)[0][0]] if weekdays else None,
        "by_hour": [{"hour": h, "orders": hours[h]} for h in range(24)],
        "by_weekday": [{"day": n, "orders": weekdays[i]} for i, n in enumerate(names)],
        "channels": [
            {"name": n, "orders": c, "share_pct": round(c / count * 100, 1)}
            for n, c in channels.most_common()
        ],
    }


def _midnight(day: date, zone):
    from datetime import datetime, time

    return datetime.combine(day, time.min, tzinfo=zone)
