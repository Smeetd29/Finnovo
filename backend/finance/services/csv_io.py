import csv
import io
import re
from collections import Counter
from datetime import UTC, datetime, time
from decimal import Decimal, InvalidOperation

from django.contrib.auth import get_user_model
from django.db import transaction as db

from ..models import Account, Category, Order, Transaction
from .categorizing import Categorizer
from .common import user_zone

MAX_ROWS = 5000
DATE_FORMATS = ("%Y-%m-%d", "%m/%d/%Y", "%d %b %Y", "%b %d, %Y")
COLUMNS = ["date", "payee", "amount", "category", "account", "notes"]


class CsvProblem(ValueError):
    pass


def safe(text: str) -> str:
    """Spreadsheets run cells starting with these characters as formulas."""
    formula = text.lstrip().startswith(("=", "+", "-", "@", "＝", "＋", "－", "＠"))
    return f"'{text}" if formula or text.startswith(("\t", "\r", "\n")) else text


def export(queryset):
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(COLUMNS)
    for t in queryset.select_related("account", "category").iterator():
        writer.writerow(
            [t.date.isoformat(), safe(t.payee), t.amount, safe(t.category.name if t.category else ""), safe(t.account.name), safe(t.notes)]
        )
        yield buffer.getvalue()
        buffer.seek(0)
        buffer.truncate()
    yield buffer.getvalue()


def monthly_report_csv(report: dict) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["Month", "Income", "Spending", "Net", "Incomplete"])
    months = report["months"]
    for row in months:
        writer.writerow([row["month"], row["income"], row["spending"], row["net"], "Yes" if row["incomplete"] else "No"])
    totals = report["totals"]
    writer.writerow(["Total", totals["income"], totals["spending"], totals["net"]])
    writer.writerow([])
    writer.writerow(["Spending category", *(row["month"] for row in months), "Total"])
    for category in report["categories"]:
        writer.writerow([
            safe(category["name"]), *(category["months"].get(row["month"], 0) for row in months), category["total"],
        ])
    return buffer.getvalue()


def parse_date(raw: str):
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(raw.strip(), fmt).date()
        except ValueError:
            continue
    raise ValueError(f"unreadable date “{raw}” (use YYYY-MM-DD)")


def parse_amount(raw: str) -> Decimal:
    text = re.sub(r"[$₹,]|\b(?:rs\.?|inr)\s*", "", raw.strip(), flags=re.I).strip()
    if text.startswith("(") and text.endswith(")"):
        text = f"-{text[1:-1]}"
    try:
        value = Decimal(text)
    except InvalidOperation:
        raise ValueError(f"unreadable amount “{raw}”")
    if not value.is_finite() or value == 0 or abs(value) >= Decimal("1e12"):
        raise ValueError(f"amount “{raw}” is out of range")
    value = value.quantize(Decimal("0.01"))
    if value == 0 or abs(value) >= Decimal("1e12"):
        raise ValueError(f"amount “{raw}” is out of range")
    return value


def parse_datetime(raw: str, zone) -> datetime:
    try:
        value = datetime.fromisoformat(raw.strip())
    except ValueError:
        value = datetime.combine(parse_date(raw), time.min)
    if value.tzinfo is None:
        local = value.replace(tzinfo=zone)
        if local.astimezone(UTC).astimezone(zone).replace(tzinfo=None) != value:
            raise ValueError("That time does not exist in your time zone.")
        value = local
    return value.astimezone(UTC)


def read_rows(raw: bytes, required: set[str]):
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1252", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    reader.fieldnames = [(h or "").strip().lower() for h in reader.fieldnames or []]
    missing = required - set(reader.fieldnames)
    if missing:
        raise CsvProblem(f"The file needs these columns: {', '.join(sorted(missing))}.")
    for line, row in enumerate(reader, start=2):
        if line > MAX_ROWS + 1:
            raise CsvProblem(f"Import up to {MAX_ROWS:,} rows at a time.")
        yield line, row


@db.atomic
def load(user, raw: bytes, account: Account) -> dict:
    accounts = {a.name.lower(): a for a in Account.objects.filter(user=user)}
    categories = {c.name.lower(): c for c in Category.objects.filter(user=user)}
    matcher = Categorizer(user)
    existing = Counter(
        Transaction.objects.filter(user=user).order_by().values_list("date", "payee", "amount", "account_id")
    )
    rows, errors, duplicates = [], [], 0
    for line, row in read_rows(raw, {"date", "payee", "amount"}):
        try:
            day, amount = parse_date(row["date"] or ""), parse_amount(row["amount"] or "")
            payee = (row["payee"] or "").strip()[:120]
            if not payee:
                raise ValueError("payee is empty")
        except ValueError as exc:
            errors.append({"line": line, "problem": str(exc)})
            continue
        target = accounts.get((row.get("account") or "").strip().lower(), account)
        key = (day, payee, amount, target.id)
        if existing[key] > 0:  # already imported; each stored row cancels one
            existing[key] -= 1
            duplicates += 1
            continue
        name = (row.get("category") or "").strip()[:60]
        if name and name.lower() not in categories:
            categories[name.lower()] = Category.objects.create(user=user, name=name)
        rows.append(
            Transaction(
                user=user, account=target, date=day, payee=payee, amount=amount,
                category_id=categories[name.lower()].id if name else matcher.find(payee),
                notes=(row.get("notes") or "").strip()[:300],
            )
        )
    Transaction.objects.bulk_create(rows, batch_size=500)
    return result(rows, errors, duplicates)


@db.atomic
def load_orders(user, raw: bytes) -> dict:
    zone = user_zone(user)
    # Serialize imports for one owner so concurrent uploads see the same duplicates.
    get_user_model().objects.select_for_update().get(pk=user.pk)
    existing = Counter(
        Order.objects.filter(user=user).order_by().values_list("placed_at", "customer_ref", "amount", "channel")
    )
    rows, errors, duplicates = [], [], 0
    for line, row in read_rows(raw, {"placed_at", "customer", "amount"}):
        try:
            placed_at = parse_datetime(row["placed_at"] or "", zone)
            amount = parse_amount(row["amount"] or "")
            customer = (row["customer"] or "").strip()
            channel = (row.get("channel") or "").strip() or "Direct"
            if not customer or len(customer) > 40:
                raise ValueError("Customer must be 1–40 characters.")
            if len(channel) > 40:
                raise ValueError("Channel can be up to 40 characters.")
            if amount <= 0:
                raise ValueError("Amount must be greater than zero.")
        except (ValueError, OverflowError) as exc:
            errors.append({"line": line, "problem": str(exc)})
            continue
        key = placed_at, customer, amount, channel
        if existing[key]:
            existing[key] -= 1
            duplicates += 1
        else:
            rows.append(Order(user=user, placed_at=placed_at, customer_ref=customer, amount=amount, channel=channel))
    Order.objects.bulk_create(rows, batch_size=500)
    return result(rows, errors, duplicates)


def result(rows, errors, duplicates):
    return {
        "imported": len(rows),
        "duplicates": duplicates,
        "errors": errors[:20],
        "error_count": len(errors),
    }
