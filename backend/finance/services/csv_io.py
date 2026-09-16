import csv
import io
from collections import Counter
from datetime import datetime
from decimal import Decimal, InvalidOperation

from django.db import transaction as db

from ..models import Account, Category, Transaction

MAX_ROWS = 5000
DATE_FORMATS = ("%Y-%m-%d", "%m/%d/%Y", "%d %b %Y", "%b %d, %Y")
COLUMNS = ["date", "payee", "amount", "category", "account", "notes"]


class CsvProblem(ValueError):
    pass


def safe(text: str) -> str:
    """Spreadsheets run cells starting with these characters as formulas."""
    return f"'{text}" if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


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


def parse_date(raw: str):
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(raw.strip(), fmt).date()
        except ValueError:
            continue
    raise ValueError(f"unreadable date “{raw}” (use YYYY-MM-DD)")


def parse_amount(raw: str) -> Decimal:
    text = raw.strip().replace(",", "").replace("$", "")
    if text.startswith("(") and text.endswith(")"):
        text = f"-{text[1:-1]}"
    try:
        value = Decimal(text)
    except InvalidOperation:
        raise ValueError(f"unreadable amount “{raw}”")
    if not value.is_finite() or value == 0 or abs(value) >= Decimal("1e12"):
        raise ValueError(f"amount “{raw}” is out of range")
    return value.quantize(Decimal("0.01"))


@db.atomic
def load(user, raw: bytes, account: Account) -> dict:
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1252", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    reader.fieldnames = [(h or "").strip().lower() for h in reader.fieldnames or []]
    missing = {"date", "payee", "amount"} - set(reader.fieldnames)
    if missing:
        raise CsvProblem(f"The file needs these columns: {', '.join(sorted(missing))}.")

    accounts = {a.name.lower(): a for a in Account.objects.filter(user=user)}
    categories = {c.name.lower(): c for c in Category.objects.filter(user=user)}
    # New rows without a category take the one last used for that payee.
    habits = {
        payee.lower(): cid
        for payee, cid in Transaction.objects.filter(user=user, category__isnull=False)
        .order_by("date", "id")
        .values_list("payee", "category_id")
    }
    existing = Counter(
        Transaction.objects.filter(user=user).order_by().values_list("date", "payee", "amount", "account_id")
    )
    rows, errors, duplicates = [], [], 0
    for line, row in enumerate(reader, start=2):
        if line > MAX_ROWS + 1:
            raise CsvProblem(f"Import up to {MAX_ROWS:,} rows at a time.")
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
                category_id=categories[name.lower()].id if name else habits.get(payee.lower()),
                notes=(row.get("notes") or "").strip()[:300],
            )
        )
    Transaction.objects.bulk_create(rows, batch_size=500)
    return {
        "imported": len(rows),
        "duplicates": duplicates,
        "errors": errors[:20],
        "error_count": len(errors),
    }
