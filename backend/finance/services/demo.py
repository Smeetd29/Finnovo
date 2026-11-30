"""Fills an account with a believable small-business owner's books.

Seeded from the user id, so the same user always gets the same data, and dated
relative to today, so it never goes stale.
"""

import random
from datetime import datetime, time, timedelta
from decimal import Decimal

from django.db import transaction as db
from django.db.models import F

from ..models import (
    Account,
    Bill,
    Category,
    Customer,
    Goal,
    Invoice,
    Order,
    Product,
    Transaction,
    VendorOffer,
)
from .account_data import clear_books
from .common import cents, profile_for, user_today, user_zone
from .forecast import add_months

DAYS = 190

# The amounts below are written in dollars. Rupee books use this sample rate, not a live one.
RUPEES = 85
AMOUNTS = {
    Account: ["opening_balance"],
    Category: ["monthly_budget"],
    Transaction: ["amount"],
    Order: ["amount"],
    Invoice: ["amount"],
    Bill: ["amount"],
    Goal: ["target_amount", "current_amount"],
    Product: ["price", "unit_cost", "market_price"],
}

CATEGORIES = [
    ("Income", 0),
    ("Housing & rent", 3100),
    ("Food & dining", 950),
    ("Utilities", 340),
    ("Transport", 300),
    ("Health & fitness", 200),
    ("Inventory", 10500),
    ("Marketing", 1300),
    ("Payroll", 4600),
    ("Subscriptions", 160),
    ("Taxes", 4300),
    ("Other", 400),
]

# payee, category, amount, day of month, account
MONTHLY = [
    ("City Property Mgmt", "Housing & rent", -2200, 1, "op"),
    ("Dockside Storage", "Housing & rent", -640, 2, "op"),
    ("Harbor Insurance", "Housing & rent", -185, 6, "op"),
    ("Metro Electric", "Utilities", -142, 9, "chk"),
    ("Northline Gas", "Utilities", -88, 12, "chk"),
    ("FiberOne Internet", "Utilities", -75, 15, "card"),
    ("Priya Shah (contractor)", "Payroll", -4500, 28, "op"),
    ("Pulse Gym", "Health & fitness", -45, 3, "card"),
    ("Cloudbooks", "Subscriptions", -49, 5, "card"),
    ("Studio Suite", "Subscriptions", -62, 18, "card"),
    ("Savings interest", "Income", 41, 27, "sav"),
]

# payee, category, low, high, average days between visits, account
CASUAL = [
    ("Whole Foods", "Food & dining", 48, 128, 5, "card"),
    ("Corner Bakery", "Food & dining", 7, 19, 3, "card"),
    ("Saffron Kitchen", "Food & dining", 28, 74, 9, "card"),
    ("Shell", "Transport", 34, 58, 10, "card"),
    ("City Parking", "Transport", 6, 18, 7, "card"),
    ("Greenleaf Pharmacy", "Health & fitness", 12, 46, 18, "chk"),
    ("Office Depot", "Other", 18, 95, 21, "card"),
    ("Hardware Hub", "Other", 14, 72, 26, "chk"),
]

# name, typical days late on past invoices, open invoices as (amount, due in n days)
CUSTOMERS = [
    ("Brightside Cafe", [6, 3, 5, 4, 7], [(6400, 8)]),
    ("Lakeview Hotels", [0, 2, -1, 3, 0], [(9200, 17)]),
    ("Orchid Events", [8, 5, 9, 6], [(4800, -4), (3900, 31)]),
    ("Fernway Offices", [-1, 0, 0, -2, 0], [(3600, 24)]),
    ("Tandem Studios", [4, 9, 2, 7], [(5200, 36)]),
]

# payee, kind, amount, due in n days
BILLS = [
    ("Prime Supplies", "Inventory", 14200, 6),
    ("Atlas Freight", "Vendor payments", 2650, 10),
    ("Metro Traders", "Inventory", 11600, 13),
    ("State Tax Office", "Taxes", 4300, 22),
    ("Prime Supplies", "Inventory", 6200, 33),
]

# name, sku, price, unit cost, market price, stock, sales per day, lead time, offers
PRODUCTS = [
    ("Ceramic Pour-Over Set", "CPS-01", 52, 31.5, 47.5, 46, 4.2, 6, [
        ("Acme Wholesale", 31, 0, 3.2, 1, 4.5, "Same-day delivery in the city"),
        ("Metro Traders", 29.8, 3, 6.8, 2, 4.2, "Minimum order of 40"),
        ("Prime Supplies", 32.5, 6, 11.4, 1, 4.7, "Best quality rating"),
    ]),
    ("Walnut Serving Board", "WSB-04", 38, 19, 41.5, 118, 2.6, 9, [
        ("BlueMart Distributors", 18.9, 2, 4.1, 1, 4.3, "Fast restocks"),
        ("Budget Bazaar", 17.8, 1, 9.5, 3, 4.0, "Good for bulk orders"),
    ]),
    ("Linen Table Runner", "LTR-02", 24, 14.5, 23.8, 61, 1.9, 12, [
        ("Prime Supplies", 14.6, 4, 5.9, 2, 4.6, "Stable supply"),
        ("Local Hub Vendors", 14.9, 0, 2.6, 1, 4.1, "Nearest option"),
    ]),
    ("Stoneware Mug (pair)", "SMP-07", 29, 12.5, 32, 34, 3.1, 7, [
        ("Seasonal Traders", 12.9, 5, 7.9, 4, 3.9, "Seasonal availability"),
        ("Metro Traders", 12.4, 3, 6.8, 3, 4.2, "Better pricing for bundles"),
    ]),
]

CHANNELS = [("Organic search", 42), ("Referrals", 26), ("Paid ads", 18), ("Marketplaces", 14)]


@db.atomic
def seed(user) -> None:
    rng = random.Random(4)  # fixed, so every demo shows the same dip, budget and stock story
    today, zone = user_today(user), user_zone(user)
    start = today - timedelta(days=DAYS)
    profile = profile_for(user)
    profile.low_cash_threshold = 42000
    profile.save(update_fields=["low_cash_threshold"])

    accounts = {
        "op": Account(user=user, name="Business Operating", institution="Harbor Bank", kind="checking", opening_balance=9000),
        "chk": Account(user=user, name="Everyday Checking", institution="Harbor Bank", kind="checking", opening_balance=3500),
        "sav": Account(user=user, name="High-Yield Savings", institution="Northstar", kind="savings", opening_balance=8000),
        "card": Account(user=user, name="Business Card", institution="Meridian Card", kind="credit", opening_balance=0),
    }
    Account.objects.bulk_create(accounts.values())
    categories = {n: Category(user=user, name=n, monthly_budget=b) for n, b in CATEGORIES}
    Category.objects.bulk_create(categories.values())

    ledger: list[Transaction] = []

    def post(day, payee, category, amount, account, transfer=False, notes=""):
        if start <= day <= today:
            ledger.append(
                Transaction(
                    user=user,
                    account=accounts[account],
                    category=categories.get(category),
                    date=day,
                    payee=payee,
                    amount=cents(amount),
                    is_transfer=transfer,
                    notes=notes,
                )
            )

    for payee, category, amount, dom, account in MONTHLY:
        for step in range(-(DAYS // 30) - 1, 1):
            wobble = rng.uniform(0.94, 1.06) if category == "Utilities" else 1
            post(add_months(today.replace(day=1), step, dom), payee, category, amount * wobble, account)

    day = start + timedelta(days=(4 - start.weekday()) % 7)  # first Friday
    fortnight = 0
    while day <= today:
        post(day - timedelta(days=3), "Adwell Media", "Marketing", -rng.uniform(235, 290), "card")
        if fortnight % 2 == 0:
            post(day, "Payroll deposit", "Income", 1600, "chk")
        fortnight += 1
        day += timedelta(days=7)

    for payee, category, low, high, every, account in CASUAL:
        day = start + timedelta(days=rng.randint(0, every))
        while day <= today:
            post(day, payee, category, -rng.uniform(low, high), account)
            day += timedelta(days=max(1, round(rng.gauss(every, every / 3))))

    # Storefront orders, paid out every Monday less 3% fees.
    orders = []
    regulars = [f"C{n:03d}" for n in range(1, 121)]
    walk_in = 1000
    weekday_pull = [0.8, 0.88, 0.95, 1.02, 0.98, 1.2, 1.1]
    hour_pull = [1 + 16 * max(0, 1 - abs(h - 19) / 5) + 8 * max(0, 1 - abs(h - 13) / 3) if 7 <= h <= 23 else 0.2 for h in range(24)]
    sales_by_payout: dict = {}
    day = start
    while day <= today:
        for _ in range(max(2, round(rng.gauss(9 * weekday_pull[day.weekday()], 1.8)))):
            if rng.random() < 0.62:
                ref = rng.choice(regulars)
            else:
                walk_in += 1
                ref = f"W{walk_in}"
            hour = rng.choices(range(24), hour_pull)[0]
            amount = cents(rng.choice([52, 38, 24, 29]) * rng.choice([1, 1, 1, 2]) + rng.uniform(0, 9))
            orders.append(
                Order(
                    user=user,
                    customer_ref=ref,
                    channel=rng.choices([c for c, _ in CHANNELS], [w for _, w in CHANNELS])[0],
                    amount=amount,
                    placed_at=datetime.combine(day, time(hour, rng.randint(0, 59)), tzinfo=zone),
                )
            )
            payout = day + timedelta(days=7 - day.weekday())
            sales_by_payout[payout] = sales_by_payout.get(payout, Decimal(0)) + amount
        day += timedelta(days=1)
    Order.objects.bulk_create(orders, batch_size=500)
    for payout_day, gross in sales_by_payout.items():
        if payout_day - start >= timedelta(days=7):  # skip the partial first week
            post(payout_day, "Storefront payout", "Income", gross * Decimal("0.97"), "op")

    # Past invoices give each customer a payment habit; open ones feed the forecast.
    invoices = []
    for index, (name, lateness, open_items) in enumerate(CUSTOMERS):
        customer = Customer.objects.create(user=user, name=name)
        for back, late in enumerate(lateness):
            due = today - timedelta(days=22 + back * 34 + index * 5)
            paid = due + timedelta(days=late)
            amount = cents(rng.randrange(1900, 4300, 50))
            invoices.append(Invoice(user=user, customer=customer, amount=amount, due_date=due, paid_on=paid))
            post(paid, name, "Income", amount, "op", notes="Invoice payment")
        for amount, due_in in open_items:
            invoices.append(Invoice(user=user, customer=customer, amount=amount, due_date=today + timedelta(days=due_in)))
    Invoice.objects.bulk_create(invoices)

    bills = [
        Bill(user=user, payee=p, kind=k, amount=a, due_date=today + timedelta(days=d))
        for p, k, a, d in BILLS
    ]
    for back in range(DAYS // 30):
        paid = today - timedelta(days=11 + back * 30)
        payee = ("Prime Supplies", "Metro Traders")[back % 2]
        amount = cents(rng.randrange(9800, 11900, 50))
        bills.append(Bill(user=user, payee=payee, kind="Inventory", amount=amount, due_date=paid, paid_on=paid))
        post(paid, payee, "Inventory", -amount, "op", notes="Stock purchase")
    for back in (18, 109):
        paid = today - timedelta(days=back)
        bills.append(Bill(user=user, payee="State Tax Office", kind="Taxes", amount=4150, due_date=paid, paid_on=paid))
        post(paid, "State Tax Office", "Taxes", -4150, "op", notes="Quarterly estimate")
    Bill.objects.bulk_create(bills)

    # Clear the card each month, and move some money to savings.
    owed: dict = {}
    for t in ledger:
        if t.account is accounts["card"]:
            settle = add_months(t.date.replace(day=1), 1, 4)
            owed[settle] = owed.get(settle, Decimal(0)) - t.amount
    for settle, amount in owed.items():
        post(settle, "Card payment", None, -amount, "chk", transfer=True)
        post(settle, "Card payment", None, amount, "card", transfer=True)
    Transaction.objects.bulk_create(ledger, batch_size=500)

    for name, sku, price, cost, market, stock, sales, lead, offers in PRODUCTS:
        product = Product.objects.create(
            user=user, name=name, sku=sku, price=price, unit_cost=cost, market_price=market,
            stock=stock, daily_sales=sales, lead_time_days=lead,
        )
        VendorOffer.objects.bulk_create(
            VendorOffer(
                product=product, vendor=v, list_price=lp, discount_pct=d, distance_km=km,
                delivery_days=dd, rating=r, notes=n,
            )
            for v, lp, d, km, dd, r, n in offers
        )

    Goal.objects.bulk_create(
        Goal(user=user, title=t, description=d, target_date=today + timedelta(days=n), target_amount=a, current_amount=c)
        for t, d, n, a, c in [
            ("Three-month cash cushion", "Hold enough in savings to cover three months of fixed costs.", 120, 25000, 8240),
            ("Holiday stock deposit", "Set aside the deposit before the busy season.", 12, 6000, 4350),
            ("Replace the delivery van", "Down payment on a used electric van.", 210, 9000, 1900),
            ("Clear slow-moving stock", "Bundle and discount low-turn items.", 30, 3000, 3000),
        ]
    )

    if profile.currency == "INR":
        to_rupees(user)


@db.atomic
def to_rupees(user) -> None:
    """Turn dollar-sized sample books into rupee-sized ones."""
    for model, fields in AMOUNTS.items():
        model.objects.filter(user=user).update(**{f: F(f) * RUPEES for f in fields})
    VendorOffer.objects.filter(product__user=user).update(list_price=F("list_price") * RUPEES)
    profile = profile_for(user)
    profile.currency = "INR"
    profile.low_cash_threshold *= RUPEES
    profile.save(update_fields=["currency", "low_cash_threshold"])


@db.atomic
def reset(user) -> None:
    """Replace the demo books, including their receipts."""
    clear_books(user)
    seed(user)
