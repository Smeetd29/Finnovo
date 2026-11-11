import io
import csv
import shutil
import tempfile
from datetime import UTC, datetime, time, timedelta
from decimal import Decimal
from unittest.mock import patch
from zipfile import ZipFile

from django.contrib.auth.models import User
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import transaction as db
from django.test import TestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from assistant.models import Conversation, Memory, Message, PendingAction
from finance.models import Account, Bill, Category, CategoryRule, Customer, Invoice, Order, Profile, Transaction
from finance.proxy import VisitorRateThrottle
from finance.services import account_data, demo
from finance.services.common import user_today

PASSWORD = "correct-horse-battery"


def png() -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (20, 20), "white").save(out, "PNG")
    return out.getvalue()


class SessionTests(TestCase):
    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)

    def token(self):
        self.client.get("/api/auth/session")
        return self.client.cookies["csrftoken"].value

    def post(self, path, data):
        return self.client.post(path, data, format="json", HTTP_X_CSRFTOKEN=self.token())

    def test_sign_up_out_and_in(self):
        r = self.post("/api/auth/register", {"email": "Ana@Example.com", "password": PASSWORD})
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["user"]["email"], "ana@example.com")
        self.assertEqual(self.client.get("/api/accounts").status_code, 200)
        self.assertEqual(self.post("/api/auth/logout", {}).status_code, 204)
        self.assertEqual(self.client.get("/api/accounts").status_code, 401)
        self.assertEqual(self.post("/api/auth/login", {"email": "ana@example.com", "password": "nope"}).status_code, 400)
        self.assertEqual(self.post("/api/auth/login", {"email": "ANA@example.com", "password": PASSWORD}).status_code, 200)

    def test_requests_without_csrf_token_are_refused(self):
        body = {"email": "a@example.com", "password": PASSWORD}
        for path in ("register", "login", "demo"):
            self.assertEqual(self.client.post(f"/api/auth/{path}", body, format="json").status_code, 403)
        self.post("/api/auth/register", body)
        r = self.client.post("/api/goals", {}, format="json")
        self.assertEqual(r.status_code, 403)

    def test_weak_and_duplicate_registrations(self):
        self.assertIn("password", self.post("/api/auth/register", {"email": "a@example.com", "password": "12345"}).data)
        self.post("/api/auth/register", {"email": "a@example.com", "password": PASSWORD})
        r = self.post("/api/auth/register", {"email": "A@example.com", "password": PASSWORD})
        self.assertEqual(r.status_code, 400)
        self.assertIn("email", r.data)

    def test_demo_account_is_private_and_can_be_turned_off(self):
        r = self.post("/api/auth/demo", {})
        self.assertEqual(r.status_code, 201)
        self.assertTrue(r.data["user"]["is_demo"])
        self.assertGreater(self.client.get("/api/transactions").json()["count"], 100)
        with override_settings(ALLOW_DEMO_ACCOUNTS=False):
            self.assertEqual(self.post("/api/auth/demo", {}).status_code, 403)


class ApiCase(TestCase):
    def setUp(self):
        self.user = User.objects.create_user("ana@example.com", password=PASSWORD)
        self.other = User.objects.create_user("bob@example.com", password=PASSWORD)
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.today = user_today(self.user)
        self.account = Account.objects.create(user=self.user, name="Checking", opening_balance=1000)
        self.food = Category.objects.create(user=self.user, name="Food", monthly_budget=300)

    def add(self, amount, days_ago=0, payee="Shop", **extra):
        return Transaction.objects.create(
            user=self.user, account=self.account, payee=payee, amount=Decimal(str(amount)),
            date=self.today - timedelta(days=days_ago), **extra,
        )


class RecordTests(ApiCase):
    def test_transaction_round_trip_updates_balance(self):
        r = self.client.post("/api/transactions", {
            "account": self.account.id, "category": self.food.id, "date": str(self.today),
            "payee": "Market", "amount": "-42.50"}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(self.client.get("/api/accounts").json()[0]["balance"], 957.5)
        pk = r.json()["id"]
        self.client.patch(f"/api/transactions/{pk}", {"amount": "-2.50"}, format="json")
        self.assertEqual(self.client.get("/api/accounts").json()[0]["balance"], 997.5)
        self.assertEqual(self.client.delete(f"/api/transactions/{pk}").status_code, 204)
        self.assertEqual(self.client.get("/api/accounts").json()[0]["balance"], 1000)

    def test_other_peoples_records_are_invisible_and_unusable(self):
        theirs = Account.objects.create(user=self.other, name="Secret")
        row = Transaction.objects.create(user=self.other, account=theirs, payee="X", amount=-5, date=self.today)
        customer = Customer.objects.create(user=self.other, name="C")
        invoice = Invoice.objects.create(user=self.other, customer=customer, amount=5, due_date=self.today)
        for path in (f"accounts/{theirs.id}", f"transactions/{row.id}", f"invoices/{invoice.id}"):
            self.assertEqual(self.client.get(f"/api/{path}").status_code, 404)
            self.assertEqual(self.client.delete(f"/api/{path}").status_code, 404)
        r = self.client.post("/api/transactions", {
            "account": theirs.id, "date": str(self.today), "payee": "Y", "amount": "1"}, format="json")
        self.assertIn("account", r.json())
        self.assertEqual(self.client.post("/api/transactions/bulk-delete", {"ids": [row.id]}, format="json").json(), {"deleted": 0})
        self.assertTrue(Transaction.objects.filter(pk=row.pk).exists())

    def test_filters(self):
        self.add(-10, 1, "Bakery", category=self.food)
        self.add(500, 2, "Client")
        self.add(-20, 60, "Bakery")
        get = lambda q: self.client.get(f"/api/transactions?{q}").json()
        self.assertEqual(get("q=bak")["count"], 2)
        self.assertEqual(get(f"q=bak&start={self.today - timedelta(days=5)}")["count"], 1)
        self.assertEqual(get("kind=in")["money_in"], 500)
        self.assertEqual(get("category=none")["count"], 2)
        self.assertEqual(get(f"category={self.food.id}")["count"], 1)
        self.assertEqual(self.client.get("/api/transactions?start=yesterday").status_code, 400)

    def test_duplicate_names_rejected(self):
        r = self.client.post("/api/categories", {"name": " food "}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_settling_a_bill_posts_once(self):
        bill = Bill.objects.create(user=self.user, payee="Vendor", amount=200, due_date=self.today)
        url = f"/api/bills/{bill.id}/settle"
        self.assertEqual(self.client.post(url, {"account": self.account.id}, format="json").status_code, 200)
        self.assertEqual(self.client.post(url, {"account": self.account.id}, format="json").status_code, 409)
        self.assertEqual(self.client.get("/api/accounts").json()[0]["balance"], 800)

    def test_invoice_creates_and_reuses_customer(self):
        for _ in range(2):
            r = self.client.post("/api/invoices", {"customer": "Acme", "amount": 50, "due_date": str(self.today)}, format="json")
            self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(Customer.objects.filter(user=self.user).count(), 1)
        r = self.client.post(f"/api/invoices/{r.json()['id']}/settle", {"account": self.account.id}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.client.get("/api/accounts").json()[0]["balance"], 1050)

    def test_profile_validation(self):
        self.assertEqual(self.client.patch("/api/profile", {"timezone": "Mars/Base"}, format="json").status_code, 400)
        self.assertEqual(self.client.patch("/api/profile", {"timezone": "../etc"}, format="json").status_code, 400)
        self.assertEqual(self.client.patch("/api/profile", {"timezone": "Asia/Kolkata", "currency": "INR"}, format="json").status_code, 200)

    def test_sample_data_never_touches_a_real_ledger(self):
        self.assertEqual(self.client.post("/api/sample-data").status_code, 409)
        self.assertEqual(Account.objects.filter(user=self.user).count(), 1)


class ReceiptStorageCase(ApiCase):
    def setUp(self):
        super().setUp()
        folder = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, folder, ignore_errors=True)
        override = override_settings(MEDIA_ROOT=folder)
        override.enable()
        self.addCleanup(override.disable)

    def attach(self, row):
        row.receipt.save("receipt.png", SimpleUploadedFile("receipt.png", png()))
        return row.receipt


class ReceiptTests(ReceiptStorageCase):
    def test_upload_view_and_remove(self):
        url = f"/api/transactions/{self.add(-5).id}/receipt"
        r = self.client.post(url, {"receipt": SimpleUploadedFile("a.png", png(), "image/png")}, format="multipart")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(r.json()["has_receipt"])
        image = self.client.get(url)
        self.assertEqual(image["Content-Type"], "image/png")
        self.assertEqual(b"".join(image.streaming_content), png())
        self.assertTrue(image.closed)
        stranger = APIClient()
        stranger.force_authenticate(self.other)
        self.assertEqual(stranger.get(url).status_code, 404)
        self.assertFalse(self.client.delete(url).json()["has_receipt"])

    def test_non_images_rejected(self):
        url = f"/api/transactions/{self.add(-5).id}/receipt"
        page = SimpleUploadedFile("a.png", b"<script>alert(1)</script>", "image/png")
        self.assertEqual(self.client.post(url, {"receipt": page}, format="multipart").status_code, 400)


class AccountDataTests(ReceiptStorageCase):
    def test_password_change_validates_and_keeps_this_session(self):
        client = APIClient(enforce_csrf_checks=True)
        self.assertTrue(client.login(username=self.user.username, password=PASSWORD))
        client.get("/api/auth/session")

        def change(current, new):
            return client.post("/api/auth/password", {"current_password": current, "new_password": new},
                               format="json", HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value)

        updated = "Bookkeeping-test-passphrase-924!"
        self.assertIn("current_password", change("wrong", updated).json())
        self.assertIn("new_password", change(PASSWORD, "12345").json())
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(PASSWORD))
        self.assertEqual(change(PASSWORD, updated).status_code, 204)
        self.assertEqual(client.get("/api/auth/session").json()["user"]["email"], self.user.email)
        self.assertEqual(client.get("/api/accounts").status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(updated))
        self.other.refresh_from_db()
        self.assertTrue(self.other.check_password(PASSWORD))

    def test_export_contains_records_and_receipts_without_other_accounts(self):
        row = self.add(-5, payee="=SUM(1)")
        self.attach(row)
        conversation = Conversation.objects.create(user=self.user, title="Mine")
        Message.objects.create(conversation=conversation, role="user", text="\t=SUM(1)")
        Memory.objects.create(user=self.user, text="Mine")
        Conversation.objects.create(user=self.other, title="Someone else's chat")
        Memory.objects.create(user=self.other, text="Private fact")
        response = self.client.get("/api/account-data/export")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/zip")
        body = b"".join(response.streaming_content)
        self.assertTrue(response.closed)
        with ZipFile(io.BytesIO(body)) as archive:
            self.assertIn("vendor_offers.csv", archive.namelist())
            self.assertIn("pending_actions.csv", archive.namelist())
            book = next(csv.DictReader(io.StringIO(archive.read("transactions.csv").decode())))
            self.assertEqual(book["payee"], "'=SUM(1)")
            self.assertEqual(archive.read(book["receipt"]), png())
            self.assertNotIn("password", archive.read("user.csv").decode().splitlines()[0])
            self.assertNotIn(b"Someone else's chat", archive.read("conversations.csv"))
            self.assertNotIn(b"Private fact", archive.read("memories.csv"))
            self.assertIn(b"'\t=SUM(1)", archive.read("messages.csv"))

    def test_clear_books_keeps_settings_and_conversations_and_removes_receipts(self):
        receipt = self.attach(self.add(-5))
        self.client.patch("/api/profile", {"currency": "INR"}, format="json")
        Conversation.objects.create(user=self.user, title="Keep")
        CategoryRule.objects.create(user=self.user, match_text="Shop", category=self.food)
        theirs = Account.objects.create(user=self.other, name="Keep")
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.client.post("/api/account-data/clear").status_code, 204)
            self.assertTrue(receipt.storage.exists(receipt.name))
        self.assertFalse(receipt.storage.exists(receipt.name))
        for model in account_data.BOOKS.values():
            self.assertFalse(model.objects.filter(user=self.user).exists())
        self.assertEqual(Profile.objects.get(user=self.user).currency, "INR")
        self.assertTrue(Conversation.objects.filter(user=self.user).exists())
        self.assertTrue(Account.objects.filter(pk=theirs.pk).exists())

    def test_account_delete_requires_password_and_removes_only_owned_data(self):
        receipt = self.attach(self.add(-5))
        other_account = Account.objects.create(user=self.other, name="Private")
        other_row = Transaction.objects.create(user=self.other, account=other_account, payee="Private", date=self.today, amount=-7)
        other_receipt = self.attach(other_row)
        conv = Conversation.objects.create(user=self.user, title="Mine")
        msg = Message.objects.create(conversation=conv, role="assistant", text="Hello")
        PendingAction.objects.create(conversation=conv, message=msg, kind="memory", title="Proposal", payload={})
        Memory.objects.create(user=self.user, text="Mine")
        url = "/api/auth/delete-account"
        self.assertIn("password", self.client.post(url, {"password": "wrong"}, format="json").json())
        self.assertTrue(User.objects.filter(pk=self.user.pk).exists())
        self.assertTrue(Transaction.objects.filter(user=self.user).exists())
        self.assertTrue(receipt.storage.exists(receipt.name))
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.client.post(url, {"password": PASSWORD}, format="json").status_code, 204)
            self.assertTrue(receipt.storage.exists(receipt.name))
        self.assertFalse(User.objects.filter(pk=self.user.pk).exists())
        self.assertFalse(Profile.objects.filter(user=self.user).exists())
        self.assertFalse(Conversation.objects.filter(user=self.user).exists())
        self.assertFalse(Message.objects.filter(pk=msg.pk).exists())
        self.assertFalse(Memory.objects.filter(user=self.user).exists())
        self.assertFalse(PendingAction.objects.filter(conversation=conv).exists())
        self.assertFalse(receipt.storage.exists(receipt.name))
        self.assertTrue(User.objects.filter(pk=self.other.pk).exists())
        self.assertTrue(Transaction.objects.filter(pk=other_row.pk).exists())
        self.assertTrue(other_receipt.storage.exists(other_receipt.name))

    def test_demo_reset_uses_cleanup_but_rollback_keeps_files(self):
        self.client.patch("/api/profile", {"display_name": "Throwaway"}, format="json")
        Profile.objects.filter(user=self.user).update(is_demo=True)
        row = self.add(-5)
        receipt = self.attach(row)
        with self.captureOnCommitCallbacks(execute=True):
            with self.assertRaisesRegex(RuntimeError, "roll back"):
                with db.atomic():
                    demo.reset(self.user)
                    raise RuntimeError("roll back")
        self.assertTrue(Transaction.objects.filter(pk=row.pk).exists())
        self.assertTrue(receipt.storage.exists(receipt.name))
        for path in ("account-data/clear", "auth/password", "auth/delete-account"):
            self.assertEqual(self.client.post(f"/api/{path}").status_code, 403)
        self.assertEqual(self.client.get("/api/account-data/export").status_code, 403)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.client.post("/api/sample-data").status_code, 204)
        self.assertFalse(receipt.storage.exists(receipt.name))
        self.assertGreater(Transaction.objects.filter(user=self.user).count(), 100)


class DeploymentTests(ReceiptStorageCase):
    @override_settings(TRUSTED_PROXY_IPS=frozenset({"127.0.0.1"}))
    def test_auth_limits_use_distinct_visitors_and_ignore_untrusted_headers(self):
        cache.clear()
        self.addCleanup(cache.clear)
        client = APIClient()

        def attempt(peer, visitor):
            return client.post(
                "/api/auth/login", {"email": "missing@example.test", "password": "throwaway"},
                format="json", REMOTE_ADDR=peer, HTTP_X_FINOVO_CLIENT_IP=visitor, HTTP_X_FORWARDED_FOR=visitor,
            ).status_code

        with patch.object(VisitorRateThrottle, "THROTTLE_RATES", {"auth": "1/min"}):
            self.assertEqual(attempt("127.0.0.1", "192.0.2.10"), 400)
            self.assertEqual(attempt("127.0.0.1", "192.0.2.10"), 429)
            self.assertEqual(attempt("127.0.0.1", "192.0.2.11"), 400)
            self.assertEqual(attempt("192.0.2.20", "192.0.2.30"), 400)
            self.assertEqual(attempt("192.0.2.20", "192.0.2.31"), 429)

    @override_settings(
        TRUSTED_PROXY_IPS=frozenset({"127.0.0.1"}),
        SECURE_SSL_REDIRECT=True,
        SECURE_PROXY_SSL_HEADER=("HTTP_X_FORWARDED_PROTO", "https"),
    )
    def test_forwarded_https_requires_a_trusted_peer(self):
        url = "/api/health"
        self.assertEqual(self.client.get(url, REMOTE_ADDR="192.0.2.1", HTTP_X_FORWARDED_PROTO="https").status_code, 301)
        self.assertEqual(self.client.get(url, REMOTE_ADDR="127.0.0.1", HTTP_X_FORWARDED_PROTO="https").status_code, 200)

    def test_expired_demo_cleanup_removes_receipts_and_keeps_other_accounts(self):
        now = timezone.now()
        old = now - timedelta(days=8)
        User.objects.filter(pk=self.user.pk).update(date_joined=old)
        Profile.objects.filter(user=self.user).update(is_demo=True)
        receipt = self.attach(self.add(-5))
        new_demo = User.objects.create_user("fresh-demo")
        Profile.objects.create(user=new_demo, is_demo=True)
        User.objects.filter(pk=self.other.pk).update(date_joined=old)
        output = io.StringIO()
        with self.captureOnCommitCallbacks(execute=True):
            call_command("delete_old_demos", days=7, stdout=output)
            self.assertTrue(receipt.storage.exists(receipt.name))
        self.assertEqual(output.getvalue().strip(), "Deleted 1 demo account.")
        self.assertFalse(User.objects.filter(pk=self.user.pk).exists())
        self.assertFalse(receipt.storage.exists(receipt.name))
        self.assertTrue(User.objects.filter(pk=new_demo.pk).exists())
        self.assertTrue(User.objects.filter(pk=self.other.pk).exists())
        with self.assertRaises(CommandError):
            call_command("delete_old_demos", days=0)


class CsvTests(ApiCase):
    def load(self, text):
        file = SimpleUploadedFile("t.csv", text.encode())
        return self.client.post("/api/transactions/import", {"account": self.account.id, "file": file}, format="multipart")

    def test_import_reports_bad_rows_and_skips_repeats(self):
        self.add(-3, 5, "Cafe", category=self.food)
        text = (
            "Date,Payee,Amount,Category\n2026-01-05,Cafe,-4.50,\n2026-01-05,Cafe,-4.50,\n"
            '2026-01-06,Client,"$1,200.00",Sales\nsoon,Cafe,1,\n2026-01-07,Cafe,abc,\n2026-01-08,Refund,(12.00),\n'
        )
        r = self.load(text).json()
        self.assertEqual((r["imported"], r["duplicates"], r["error_count"]), (4, 0, 2))
        self.assertEqual([e["line"] for e in r["errors"]], [5, 6])
        self.assertEqual(Transaction.objects.filter(payee="Cafe", category=self.food).count(), 3)
        self.assertEqual(Transaction.objects.get(payee="Refund").amount, Decimal("-12"))
        r = self.load(text).json()
        self.assertEqual((r["imported"], r["duplicates"]), (0, 4))

    def test_missing_columns(self):
        self.assertIn("file", self.load("when,who\n1,2\n").json())

    def test_export_neutralises_formulas(self):
        self.add(-1, payee="=HYPERLINK(1)")
        body = b"".join(self.client.get("/api/transactions/export").streaming_content).decode()
        self.assertIn("'=HYPERLINK(1)", body)
        self.assertIn("-1.00", body)


class OrderTests(ApiCase):
    def upload(self, text):
        file = SimpleUploadedFile("orders.csv", text.encode())
        return self.client.post("/api/orders/import", {"file": file}, format="multipart")

    def test_import_uses_user_timezone_and_deduplicates_rows(self):
        self.client.patch("/api/profile", {"timezone": "Asia/Kolkata"}, format="json")
        day = user_today(self.user)
        content = (
            f"Placed_at,Customer,Amount,Channel\n"
            f"{day},Acme,10.50,\n"
            f"{day} 10:30,Acme,20,Online\n"
            f"{day} 10:30,Acme,20,Online\n"
            f"soon,Other,15,\n"
            f"{day},,2,\n"
            f"{day},Other,-5,\n"
        )
        first = self.upload(content).json()
        self.assertEqual((first["imported"], first["duplicates"], first["error_count"]), (3, 0, 3))
        self.assertEqual([error["line"] for error in first["errors"]], [5, 6, 7])
        again = self.upload(content).json()
        self.assertEqual((again["imported"], again["duplicates"]), (0, 3))
        direct = Order.objects.get(channel="Direct")
        self.assertEqual(direct.placed_at, datetime.combine(day, time.min, tzinfo=UTC) - timedelta(hours=5, minutes=30))
        insights = self.client.get("/api/customer-insights").json()
        self.assertEqual((insights["orders"], insights["customers"], insights["revenue"], insights["peak_hour"]), (3, 1, 50.5, 10))
        self.assertFalse(Transaction.objects.exists())

    def test_create_list_and_delete_are_private(self):
        created = self.client.post("/api/orders", {
            "placed_at": f"{self.today}T12:00:00+00:00", "customer": "Acme", "amount": "25.60",
        }, format="json")
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.json()["channel"], "Direct")
        order = Order.objects.get()
        stranger = APIClient()
        stranger.force_authenticate(self.other)
        self.assertEqual(stranger.get("/api/orders").json()["results"], [])
        self.assertEqual(stranger.get("/api/customer-insights").json()["orders"], 0)
        self.assertEqual(stranger.delete(f"/api/orders/{order.pk}").status_code, 404)
        self.assertEqual(self.client.get("/api/orders?page_size=1").json()["results"][0]["customer"], "Acme")
        self.assertEqual(self.client.delete(f"/api/orders/{order.pk}").status_code, 204)
        self.assertEqual(self.client.get("/api/customer-insights").json()["orders"], 0)

    def test_errors_use_field_names(self):
        self.assertIn("file", self.upload("date,customer\n2025-01-02,Acme\n").json())
        self.assertIn("file", self.client.post("/api/orders/import", {}).json())
        self.client.patch("/api/profile", {"timezone": "America/New_York"}, format="json")
        response = self.client.post("/api/orders", {
            "placed_at": "2026-03-08T02:30", "customer": "Acme", "amount": "1",
        }, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("placed_at", response.json())


class CategorizationTests(ApiCase):
    def setUp(self):
        super().setUp()
        self.goods = Category.objects.create(user=self.user, name="Goods")
        self.office = Category.objects.create(user=self.user, name="Office")

    def create(self, payee, **fields):
        return self.client.post("/api/transactions", {
            "account": self.account.id, "date": self.today.isoformat(), "payee": payee, "amount": "-15", **fields,
        }, format="json")

    def rule(self, text, category):
        return self.client.post("/api/category-rules", {"match_text": text, "category": category.id}, format="json")

    def test_create_and_import_use_explicit_longest_rule_then_history(self):
        self.add(-10, 2, "Central Market", category=self.food)
        self.add(-10, 1, "Café", category=self.food)
        self.add(-10, 0, "CAFÉ", category=self.goods)
        self.add(-10, 0, "Café", category=self.office, is_transfer=True)
        self.assertEqual(self.rule("MARKET", self.goods).status_code, 201)
        self.assertEqual(self.rule("central market", self.office).status_code, 201)
        self.assertEqual(self.create("Central Market", category=self.food.id).json()["category"], self.food.id)
        self.assertEqual(self.create("CENTRAL Market").json()["category"], self.office.id)
        self.assertEqual(self.create("café", category=None).json()["category"], self.goods.id)
        self.assertIsNone(self.create("Central Market", is_transfer=True).json()["category"])
        raw = (
            f"date,payee,amount,category\n{self.today},Central Market,-1,Food\n"
            f"{self.today},Central Market,-2,\n{self.today},Other Market,-3,\n{self.today},cAFé,-4,\n"
        )
        file = SimpleUploadedFile("transactions.csv", raw.encode())
        response = self.client.post("/api/transactions/import", {"file": file, "account": self.account.id}, format="multipart")
        self.assertEqual(response.json()["imported"], 4)
        self.assertEqual(
            dict(Transaction.objects.filter(user=self.user, amount__in=[-1, -2, -3, -4]).values_list("amount", "category_id")),
            {-1: self.food.id, -2: self.office.id, -3: self.goods.id, -4: self.goods.id},
        )

    def test_categorize_does_not_overwrite_or_touch_transfers_or_other_owners(self):
        self.rule("Market", self.office)
        existing = self.add(-1, payee="Market", category=self.food)
        missing = self.add(-2, payee="Market")
        transfer = self.add(-3, payee="Market", is_transfer=True)
        self.add(-4, payee="Unknown")
        other = Account.objects.create(user=self.other, name="Checking")
        private = Transaction.objects.create(user=self.other, account=other, date=self.today, amount=-10, payee="Market")
        self.assertEqual(self.client.get("/api/transactions?q=market").json()["uncategorized"], 2)
        self.assertEqual(self.client.post("/api/transactions/categorize").json(), {"changed": 1, "remaining": 1})
        for row, category in [(existing, self.food.id), (missing, self.office.id), (transfer, None), (private, None)]:
            row.refresh_from_db()
            self.assertEqual(row.category_id, category)
        self.assertEqual(self.client.post("/api/transactions/categorize").json(), {"changed": 0, "remaining": 1})
        self.assertEqual(self.client.post("/api/transactions/bulk-categorize", {
            "ids": [missing.id, private.id, transfer.id], "category": self.goods.id,
        }, format="json").json(), {"changed": 1})
        private.refresh_from_db()
        transfer.refresh_from_db()
        self.assertIsNone(private.category_id)
        self.assertIsNone(transfer.category_id)

    def test_rules_are_unique_per_owner_and_foreign_categories_are_rejected(self):
        row = self.rule(" Straße ", self.office)
        self.assertEqual(row.status_code, 201)
        pk = row.json()["id"]
        self.assertIn("match_text", self.rule("STRASSE", self.goods).json())
        other_cat = Category.objects.create(user=self.other, name="Private")
        CategoryRule.objects.create(user=self.other, match_text="STRASSE", category=other_cat)
        self.assertEqual(len(self.client.get("/api/category-rules").json()), 1)
        other = APIClient()
        other.force_authenticate(self.other)
        self.assertEqual(other.get(f"/api/category-rules/{pk}").status_code, 404)
        self.assertEqual(other.delete(f"/api/category-rules/{pk}").status_code, 404)
        self.assertIn("category", self.rule("Foreign", other_cat).json())
        self.assertIn("category", self.create("Foreign", category=other_cat.id).json())
        row = self.add(-2)
        r = self.client.post("/api/transactions/bulk-categorize", {"ids": [row.id], "category": other_cat.id}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("category", r.json())
        self.assertEqual(self.client.patch(f"/api/category-rules/{pk}", {"category": self.goods.id}).status_code, 200)
        self.assertEqual(self.client.delete(f"/api/category-rules/{pk}").status_code, 204)


class ReportTests(ApiCase):
    def test_monthly_report_matches_summary_and_omits_transfers(self):
        last_month = self.today.replace(day=1) - timedelta(days=1)
        self.add(1000, category=self.food)
        self.add(-30, category=self.food)
        self.add(-45, (self.today - last_month).days)
        self.add(-900, is_transfer=True)
        self.add(111, -1)
        for months in (6, 12):
            with self.subTest(months=months):
                report = self.client.get(f"/api/reports/monthly?months={months}").json()
                start, end = report["range"]["from"], report["range"]["to"]
                summary = self.client.get(f"/api/summary?start={start}&end={end}").json()
                self.assertEqual(
                    report["totals"], {"income": summary["income"], "spending": summary["expenses"], "net": summary["net"]},
                )
                self.assertEqual(report["totals"], {"income": 1000, "spending": 75, "net": 925})
                self.assertEqual(len(report["months"]), months)
                self.assertTrue(report["months"][-1]["incomplete"])
                self.assertFalse(any(month["incomplete"] for month in report["months"][:-1]))
                self.assertEqual({r["name"]: r["total"] for r in report["categories"]}, {"Food": 30, "Uncategorized": 45})
        self.assertIn("months", self.client.get("/api/reports/monthly?months=7").json())

    def test_monthly_report_csv_is_safe_and_private(self):
        category = Category.objects.create(user=self.user, name="=SUM(1)")
        self.add(-1, category=category)
        body = self.client.get("/api/reports/monthly/export?months=6").content.decode()
        self.assertIn("'=SUM(1)", body)
        self.assertIn("Incomplete", body)
        self.client.force_authenticate(self.other)
        report = self.client.get("/api/reports/monthly?months=6").json()
        self.assertEqual(report["categories"], [])
        self.assertEqual(report["totals"]["spending"], 0)
        self.assertNotIn("SUM(1)", self.client.get("/api/reports/monthly/export?months=6").content.decode())

    def test_summary_matches_ledger_and_ignores_transfers(self):
        self.add(1000, 3)
        self.add(-250, 2, category=self.food)
        self.add(-999, 2, is_transfer=True)
        self.add(-100, 40, category=self.food)
        r = self.client.get("/api/summary").json()
        self.assertEqual((r["income"], r["expenses"], r["net"], r["savings_rate_pct"]), (1000, 250, 750, 75))
        self.assertEqual(r["changes"]["expenses"], 150)
        self.assertIsNone(r["changes"]["income"])
        self.assertEqual(len(r["days"]), 30)
        self.assertEqual(sum(d["expenses"] for d in r["days"]), 250)
        self.assertEqual(r["balance"], 1000 + 1000 - 250 - 999 - 100)

    def test_bad_ranges(self):
        for q in ("start=2026-02-01&end=2026-01-01", "start=1900-01-01&end=2026-01-01"):
            self.assertEqual(self.client.get(f"/api/summary?{q}").status_code, 400)
        self.assertEqual(self.client.get("/api/budgets?month=2026-13").status_code, 400)

    def test_every_report_works_when_empty(self):
        self.account.delete()
        for path in ("summary", "budgets", "alerts", "customer-insights", "products"):
            self.assertEqual(self.client.get(f"/api/{path}").status_code, 200, path)
        self.assertEqual(self.client.post("/api/forecast", {}, format="json").status_code, 200)

    def test_every_report_works_with_demo_data(self):
        demo.seed(self.other)
        self.client.force_authenticate(self.other)
        for path in ("summary", "budgets", "alerts", "customer-insights", "products", "goals", "invoices"):
            r = self.client.get(f"/api/{path}")
            self.assertEqual(r.status_code, 200, path)
            self.assertTrue(r.json(), path)
