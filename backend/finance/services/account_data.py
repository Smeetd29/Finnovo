import csv
import io
import json
import shutil
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile

from django.contrib.auth import get_user_model
from django.db import transaction as db
from PIL import Image, UnidentifiedImageError

from assistant.models import Conversation, Memory, Message, PendingAction

from ..models import Account, Bill, Category, CategoryRule, Customer, Goal, Invoice, Order, Product, Profile, Transaction, VendorOffer
from .csv_io import safe


BOOKS = {
    "transactions": Transaction,
    "invoices": Invoice,
    "bills": Bill,
    "orders": Order,
    "goals": Goal,
    "products": Product,
    "customers": Customer,
    "category_rules": CategoryRule,
    "categories": Category,
    "accounts": Account,
}


@db.atomic
def clear_books(user):
    get_user_model().objects.select_for_update().get(pk=user.pk)
    for model in BOOKS.values():
        model.objects.filter(user=user).delete()


def _cell(value):
    if isinstance(value, (list, dict)):
        value = json.dumps(value, ensure_ascii=False)
    return safe(value) if isinstance(value, str) else value


def _write_csv(archive, name, rows, fields=None, receipts=None):
    fields = fields or tuple(field.attname for field in rows.model._meta.concrete_fields)
    with archive.open(f"{name}.csv", "w") as output:
        with io.TextIOWrapper(output, encoding="utf-8", newline="") as text:
            writer = csv.writer(text)
            writer.writerow(fields)
            for row in rows.order_by("pk").iterator():
                writer.writerow([
                    receipts.get(row.pk, "") if field == "receipt" else _cell(getattr(row, field))
                    for field in fields
                ])


def _copy_receipts(archive, transactions):
    receipts = {}
    for row in transactions.exclude(receipt="").only("receipt").iterator():
        try:
            source = row.receipt.storage.open(row.receipt.name, "rb")
        except FileNotFoundError:
            continue
        with source:
            try:
                with Image.open(source) as image:
                    extension = {"JPEG": "jpg", "PNG": "png", "WEBP": "webp"}.get(image.format, "bin")
            except UnidentifiedImageError:
                extension = "bin"
            source.seek(0)
            name = f"receipts/{row.pk}.{extension}"
            with archive.open(name, "w") as output:
                shutil.copyfileobj(source, output)
            receipts[row.pk] = name
    return receipts


def export_account(user):
    file = tempfile.SpooledTemporaryFile(max_size=8 * 1024 * 1024)
    try:
        with ZipFile(file, "w", compression=ZIP_DEFLATED) as archive:
            for name, model in BOOKS.items():
                rows = model.objects.filter(user=user)
                receipts = _copy_receipts(archive, rows) if model is Transaction else None
                _write_csv(archive, name, rows, receipts=receipts)
            _write_csv(archive, "vendor_offers", VendorOffer.objects.filter(product__user=user))
            _write_csv(archive, "profile", Profile.objects.filter(user=user))
            _write_csv(archive, "conversations", Conversation.objects.filter(user=user))
            _write_csv(archive, "messages", Message.objects.filter(conversation__user=user))
            _write_csv(archive, "pending_actions", PendingAction.objects.filter(conversation__user=user))
            _write_csv(archive, "memories", Memory.objects.filter(user=user))
            _write_csv(archive, "user", get_user_model().objects.filter(pk=user.pk), fields=(
                "id", "username", "email", "first_name", "last_name", "date_joined",
            ))
        file.seek(0)
        return file
    except Exception:
        file.close()
        raise
