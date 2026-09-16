from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import patch

import httpx
from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import SimpleTestCase, TestCase

from finance.models import Account, Bill, Customer, Invoice, Product, Transaction, VendorOffer
from finance.services import forecast, market, pricing
from finance.services.common import profile_for, user_today


class RecurringTests(SimpleTestCase):
    today = date(2026, 6, 15)

    def find(self, rows):
        return forecast.detect_recurring(rows, self.today)

    def test_monthly_payment_keeps_its_day_through_short_months(self):
        rows = [(date(2026, m, d), "Rent", Decimal(-900)) for m, d in ((3, 31), (4, 30), (5, 31))]
        item = self.find(rows)[("rent", False)]
        self.assertEqual(item.every, "monthly")
        self.assertEqual(
            forecast.occurrences(item, self.today, date(2026, 8, 31)),
            [date(2026, 6, 30), date(2026, 7, 31), date(2026, 8, 31)],
        )

    def test_weekly(self):
        rows = [(self.today - timedelta(days=7 * i), "Payout", Decimal(500 + i)) for i in range(5)]
        self.assertEqual(self.find(rows)[("payout", True)].every, "weekly")

    def test_irregular_erratic_or_stopped_is_not_recurring(self):
        ago = lambda *days: [self.today - timedelta(days=d) for d in days]
        self.assertFalse(self.find([(d, "Cafe", Decimal(-5)) for d in ago(1, 4, 16, 18)]))
        amounts = [-5, -300, -20, -900]
        self.assertFalse(self.find([(d, "Shop", Decimal(a)) for d, a in zip(ago(0, 7, 14, 21), amounts)]))
        self.assertFalse(self.find([(d, "Gym", Decimal(-40)) for d in ago(100, 107, 114)]))


class ForecastTests(TestCase):
    def setUp(self):
        self.user = User.objects.create(username="u")
        self.today = user_today(self.user)
        self.account = Account.objects.create(user=self.user, name="A", opening_balance=1000)
        profile = profile_for(self.user)
        profile.low_cash_threshold = 200
        profile.save()

    def day(self, n):
        return self.today + timedelta(days=n)

    def test_bills_and_invoices_move_the_balance_on_their_days(self):
        customer = Customer.objects.create(user=self.user, name="Late Co")
        for due in (-100, -60):  # always ten days late
            Invoice.objects.create(user=self.user, customer=customer, amount=1, due_date=self.day(due), paid_on=self.day(due + 10))
        invoice = Invoice.objects.create(user=self.user, customer=customer, amount=500, due_date=self.day(5))
        bill = Bill.objects.create(user=self.user, payee="V", amount=900, due_date=self.day(8))
        f = forecast.build(self.user, 30)
        balance = [p["balance"] for p in f["points"]]
        self.assertEqual((balance[6], balance[7], balance[13], balance[14]), (1000, 100, 100, 600))
        self.assertEqual(f["first_shortfall"]["day"], 8)
        self.assertEqual(f["receivables"][0]["late_pct"], 75)
        for p in f["points"]:
            self.assertLessEqual(p["low"], p["balance"])
            self.assertGreaterEqual(p["high"], p["balance"])

        on_time = forecast.build(self.user, 30, [{"type": "collect", "id": invoice.id}])
        self.assertEqual(on_time["scenario"]["lowest"]["balance"], 600)
        delayed = forecast.build(self.user, 30, [{"type": "delay", "id": bill.id, "days": 10}])
        self.assertEqual(delayed["scenario"]["lowest"]["balance"], 600)
        best = f["suggestions"][0]
        self.assertEqual(best["raises_low_by"], 500)

    def test_open_bill_replaces_the_recurring_guess(self):
        for back in (90, 60, 30):
            Transaction.objects.create(user=self.user, account=self.account, payee="Rent Co", amount=-100, date=self.day(-back))
        with_guess = forecast.build(self.user, 20)
        rent = lambda f: sum(e["amount"] for p in f["points"] for e in p["events"])
        self.assertEqual(rent(with_guess), -100)
        Bill.objects.create(user=self.user, payee="rent co", amount=120, due_date=self.day(2))
        self.assertEqual(rent(forecast.build(self.user, 20)), -120)

    def test_everyday_spending_is_averaged_and_history_reconciles(self):
        Transaction.objects.create(user=self.user, account=self.account, payee="Shop", amount=-90, date=self.day(-89))
        f = forecast.build(self.user, 10)
        self.assertEqual(f["daily_spending"], 1)
        self.assertEqual(f["ending_balance"], 900)
        self.assertEqual(f["history"][-1]["balance"], 910)


class PricingTests(TestCase):
    def view(self, price, cost, market_price, **extra):
        user, _ = User.objects.get_or_create(username="p")
        product = Product.objects.create(user=user, name=f"{price}-{cost}-{market_price}", price=price, unit_cost=cost, market_price=market_price, **extra)
        return product

    def test_suggestions(self):
        check = lambda *a: (lambda v: (v["action"], v["suggested_price"]))(pricing.product_view(self.view(*map(Decimal, a))))
        self.assertEqual(check("100", "50", "102"), ("hold", 100))
        self.assertEqual(check("100", "50", "95"), ("lower", 95))
        self.assertEqual(check("100", "50", "60"), ("lower", 88))  # one step at most
        self.assertEqual(check("100", "85", "60"), ("lower", Decimal("93.5")))  # never near cost
        self.assertEqual(check("100", "95", "60"), ("hold", 100))
        self.assertEqual(check("100", "50", "200"), ("raise", 112))

    def test_stock_and_offers(self):
        product = self.view(Decimal(10), Decimal(6), Decimal(10), stock=20, daily_sales=Decimal(2), lead_time_days=5)
        VendorOffer.objects.create(product=product, vendor="A", list_price=6, discount_pct=0)
        VendorOffer.objects.create(product=product, vendor="B", list_price=Decimal("6.2"), discount_pct=10)
        v = pricing.product_view(product)
        self.assertTrue(v["needs_reorder"])
        self.assertEqual((v["days_of_stock"], v["reorder_point"], v["offers"][0]["vendor"]), (10, 24, "B"))
        self.assertEqual(v["best_offer_saving"], Decimal("0.42"))


FEED = b"""<rss><channel>
<item><title>Bank profits surge &amp; rally</title><link>https://x.test/1</link><pubDate>Fri, 25 Dec 2026 10:00:00 GMT</pubDate><description>&lt;b&gt;Up&lt;/b&gt;</description></item>
<item><title>Bad link</title><link>javascript:alert(1)</link><pubDate>Fri, 25 Dec 2026 10:00:00 GMT</pubDate></item>
</channel></rss>"""


class MarketTests(SimpleTestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)

    def test_feed_is_cleaned_and_unsafe_links_dropped(self):
        items = market.parse_feed(FEED, "X")
        self.assertEqual([(i["headline"], i["summary"]) for i in items], [("Bank profits surge & rally", "Up")])
        self.assertEqual(market.tone(items[0]["headline"]), ("positive", ["Financials"]))

    def test_offline_is_labelled_as_sample(self):
        with patch.object(httpx.Client, "get", side_effect=httpx.ConnectError("down")), self.assertLogs("finance.services.market"):
            data = market.load()
        self.assertFalse(data["news_live"])
        self.assertFalse(data["quotes_live"])
        self.assertTrue(all(n["url"] is None for n in data["news"]))

    def test_session_change_uses_the_previous_close(self):
        body = {"chart": {"result": [{"meta": {"regularMarketPrice": 110}, "indicators": {"quote": [{"close": [50, 100, 110]}]}}]}}
        client = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, json=body)))
        self.assertEqual(market.fetch_quote(client, ("SPY", "S"))["change_pct"], 10)
