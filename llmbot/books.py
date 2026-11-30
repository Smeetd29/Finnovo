"""The user's figures as plain sentences, one topic at a time, for small models."""

from datetime import date

from django.db.models import Q, Sum

from finance.models import Goal, Transaction
from finance.services import analytics, forecast, market, pricing
from finance.services.common import profile_for, show_money, user_today


class Books:
    def __init__(self, user):
        self.user, self.today = user, user_today(user)
        self.currency = profile_for(user).currency

    def money(self, value) -> str:
        return show_money(value, self.currency)

    def cash(self):
        accounts = list(analytics.accounts_with_balance(self.user))
        total = sum(a.balance for a in accounts)
        return [f"Cash today: {self.money(total)} in total."] + [f"- {a.name}: {self.money(a.balance)}" for a in accounts]

    def forecast(self):
        f, money = forecast.build(self.user, 45), self.money
        short, low = f["first_shortfall"], f["lowest"]
        lines = [
            f"Cash today: {money(f['starting_cash'])} in total.",
            f"Cash floor: {money(f['threshold'])}.",
            f"Cash is forecast to first fall below the floor on {short['date']}."
            if short
            else "Cash is forecast to stay above the floor for the next 45 days.",
            f"The lowest forecast cash is {money(low['balance'])} on {low['date']}.",
            f"Forecast cash in 45 days: {money(f['ending_balance'])}.",
        ]
        if f["suggestions"]:
            lines.append("Ways to raise the lowest point, best first:")
            lines += [f"- {s['title']}: adds {money(s['raises_low_by'])}" for s in f["suggestions"][:4]]
        lines.append("Unpaid customer invoices (money owed to the user):" if f["receivables"] else "No unpaid customer invoices.")
        for r in f["receivables"][:8]:
            late = f", {r['overdue_days']} days OVERDUE" if r["overdue_days"] else ""
            lines.append(f"- {r['customer']} owes {money(r['amount'])}, due {r['due_date']}{late}")
        lines.append("Bills the user must pay:" if f["payables"] else "No unpaid bills.")
        lines += [f"- {p['payee']}: {money(p['amount'])}, due {p['due_date']}" for p in f["payables"][:8]]
        return lines

    def budgets(self, period=None):
        day = period[0] if period else self.today
        b, money = analytics.budgets(self.user, day.year, day.month), self.money
        lines = [f"Budgets for {day:%B %Y}: spent {money(b['spent'])} of {money(b['budget'])} budgeted."]
        over = []
        for c in sorted(b["categories"], key=lambda c: -c["spent"]):
            gap = c["budget"] - c["spent"]
            if c["budget"] and gap < 0:
                over.append(c["name"])
                state = f"OVER BUDGET by {money(-gap)}"
            elif c["budget"]:
                state = f"{money(gap)} left"
            elif c["spent"]:
                state = "no budget set"
            else:
                continue
            lines.append(f"- {c['name']}: spent {money(c['spent'])}, budget {money(c['budget'])}, {state}")
        lines.append(f"Categories over budget: {', '.join(over) or 'none'}.")
        return lines

    def spending(self, period=None):
        start, end, label = period or (self.today.replace(day=1), self.today, f"this month so far ({self.today:%B %Y})")
        s, money = analytics.summary(self.user, start, end), self.money
        if not s["income"] and not s["expenses"]:
            first = Transaction.objects.filter(user=self.user).order_by("date").values_list("date", flat=True).first()
            since = f" The books start on {first}." if first else " The books are empty."
            return [f"There are no transactions for {label}.{since}"]
        lines = [
            f"Figures for {label}, {start} to {end}:",
            f"Income (revenue): {money(s['income'])}. Spending: {money(s['expenses'])}. Left over: {money(s['net'])}.",
        ]
        for key, name in (("income", "Income"), ("expenses", "Spending")):
            change = s["changes"][key]
            if change is not None:
                lines.append(f"{name} is {'up' if change >= 0 else 'down'} {abs(change)}% on the same length of time before.")
        lines.append("Spending by category, largest first:")
        lines += [f"- {c['name']}: {money(c['spent'])} ({c['share_pct']}%)" for c in s["categories"][:10]]
        return lines

    def transactions(self, period=None, query=None, category=None):
        start, end, label = period or (None, None, "all time")
        rows = Transaction.objects.filter(user=self.user, date__lte=end or self.today)
        if start:
            rows = rows.filter(date__gte=start)
        if query:
            rows = rows.filter(Q(payee__icontains=query) | Q(notes__icontains=query))
        elif category:
            rows = rows.filter(category__name__iexact=category)
        what = f"“{query}”" if query else f"category {category}" if category else "every payee"
        out = -(rows.filter(amount__lt=0, is_transfer=False).aggregate(t=Sum("amount"))["t"] or 0)
        came = rows.filter(amount__gt=0, is_transfer=False).aggregate(t=Sum("amount"))["t"] or 0
        lines = [f"Transactions for {what}, {label}: {rows.count()} found."]
        if out:
            lines.append(f"Total paid out: {self.money(out)}.")
        if came:
            lines.append(f"Total received: {self.money(came)}.")
        lines.append("Most recent:")
        for t in rows.select_related("category")[:8]:
            verb = "paid" if t.amount < 0 else "received from"
            lines.append(f"- {t.date}: {verb} {t.payee} {self.money(abs(t.amount))}{f' ({t.category.name})' if t.category else ''}")
        return lines if rows.exists() else lines[:1]

    def report(self, months):
        report = analytics.monthly_report(self.user, months)
        active = [row for row in report["months"] if row["income"] or row["spending"]]
        if not active:
            return [f"No income or spending in the last {months} months."]
        complete = [row for row in active if not row["incomplete"]]
        period_name = lambda row: date.fromisoformat(row["month"] + "-01").strftime("%B %Y")
        if complete:
            best = max(complete, key=lambda row: row["net"])
            lines = [f"Highest net among completed months with activity: {period_name(best)}, {self.money(best['net'])}."]
        else:
            lines = ["No completed month in this period has income or spending."]
        for row in reversed(active):
            status = " (incomplete)" if row["incomplete"] else ""
            lines.append(
                f"{period_name(row)}{status}: income {self.money(row['income'])}, "
                f"spending {self.money(row['spending'])}, net {self.money(row['net'])}."
            )
        return lines

    def goals(self):
        rows = Goal.objects.filter(user=self.user)[:12]
        lines = ["Goals:"] if rows else ["No goals yet."]
        for g in rows:
            left, days = g.target_amount - g.current_amount, (g.target_date - self.today).days
            state = "ACHIEVED" if left <= 0 else f"{self.money(left)} still to save, " + (f"{days} days left" if days >= 0 else "OVERDUE")
            share = int(g.current_amount / g.target_amount * 100)
            lines.append(f"- {g.title}: {self.money(g.current_amount)} of {self.money(g.target_amount)} ({share}%) by {g.target_date}, {state}")
        return lines

    def products(self):
        lines, money = [], self.money
        for p in pricing.products(self.user)[:12]:
            lines.append(f"- {p['name']}: {p['stock']} in stock. Sells at {money(p['price'])}, market price {money(p['market_price'])}.")
            if p["action"] == "hold":
                lines.append("  Price advice: keep it.")
            else:
                lines.append(f"  Price advice: {p['action'].upper()} the price to {money(p['suggested_price'])}.")
            if p["needs_reorder"]:
                offer = f" from {p['offers'][0]['vendor']} at {money(p['offers'][0]['net_price'])} each (cheapest)" if p["offers"] else ""
                lines.append(f"  Stock advice: REORDER {p['reorder_quantity']} units{offer}.")
            else:
                lines.append("  Stock advice: no reorder needed.")
        return ["Products:"] + lines if lines else ["No products yet."]

    def customers(self):
        c = analytics.customer_insights(self.user, 90)
        if not c["orders"]:
            return ["No customer orders in the last 90 days."]
        hour = c["peak_hour"]
        return [
            f"Last 90 days: {c['orders']} orders from {c['customers']} customers, revenue {self.money(c['revenue'])}, average order {self.money(c['average_order_value'])}.",
            f"Busiest hour: {hour % 12 or 12} {'am' if hour < 12 else 'pm'}. Best day: {c['peak_day']}. {c['repeat_rate_pct']}% of customers ordered more than once.",
            "Sales channels by share of orders: " + ", ".join(f"{ch['name']} {ch['share_pct']}%" for ch in c["channels"]) + ".",
        ]

    def news(self):
        data = market.load()
        lines = [] if data["news_live"] else ["Live news is unavailable; these are sample headlines."]
        lines += [f"{i['name']}: {i['price']:,.2f} ({i['change_pct']:+}% on the day)" for i in data["indices"] if i["price"] and i["change_pct"] is not None]
        return lines + ["Headlines:"] + [f"- {n['headline']} ({n['source']})" for n in data["news"][:8]]

    def overall(self):
        budgets = self.budgets()
        return self.forecast()[:5] + self.spending()[:4] + [budgets[0], budgets[-1]]

    def other(self):
        return self.forecast()[:5]
