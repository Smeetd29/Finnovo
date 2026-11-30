from datetime import date as date_type
from decimal import Decimal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.conf import settings
from django.db import IntegrityError, transaction as db
from rest_framework import serializers

from .models import (
    Account,
    Bill,
    Category,
    CategoryRule,
    Customer,
    Goal,
    Invoice,
    Order,
    Product,
    Profile,
    Transaction,
    VendorOffer,
)
from .services.categorizing import Categorizer
from .services.common import user_zone
from .services.csv_io import parse_datetime

CURRENCIES = ("INR", "USD", "EUR", "GBP", "CAD", "AUD", "JPY", "SGD", "AED")


class OwnedField(serializers.PrimaryKeyRelatedField):
    """A foreign key that can only point at the signed-in user's own rows."""

    def get_queryset(self):
        return super().get_queryset().filter(user=self.context["request"].user)


class UniqueNameMixin:
    def validate_name(self, value):
        value = value.strip()
        clash = self.Meta.model.objects.filter(
            user=self.context["request"].user, name__iexact=value
        )
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError("You already have one with this name.")
        return value


class ProfileSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(source="user.email", read_only=True)
    currency = serializers.ChoiceField(choices=CURRENCIES)

    class Meta:
        model = Profile
        fields = ["email", "display_name", "currency", "timezone", "low_cash_threshold", "is_demo"]
        read_only_fields = ["is_demo"]

    def validate_timezone(self, value):
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError, OSError):
            raise serializers.ValidationError("Not a known time zone.")
        return value


class AccountSerializer(UniqueNameMixin, serializers.ModelSerializer):
    balance = serializers.DecimalField(max_digits=16, decimal_places=2, read_only=True)

    class Meta:
        model = Account
        fields = ["id", "name", "institution", "kind", "opening_balance", "balance"]


class CategorySerializer(UniqueNameMixin, serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ["id", "name", "monthly_budget"]


class CategoryRuleSerializer(serializers.ModelSerializer):
    category = OwnedField(queryset=Category.objects.all())

    class Meta:
        model = CategoryRule
        fields = ["id", "match_text", "category"]

    def validate_match_text(self, value):
        rules = CategoryRule.objects.filter(user=self.context["request"].user, normalized_text=value.casefold())
        if self.instance:
            rules = rules.exclude(pk=self.instance.pk)
        if rules.exists():
            raise serializers.ValidationError("You already have a rule for this text.")
        return value

    def save(self, **kwargs):
        try:
            with db.atomic():
                return super().save(**kwargs)
        except IntegrityError:
            # Another request can create the same rule after validation.
            if self.validated_data.get("match_text"):
                self.validate_match_text(self.validated_data["match_text"])
            raise


class OrderDateTimeField(serializers.DateTimeField):
    def to_internal_value(self, value):
        if not isinstance(value, str) or len(value) > 50:
            raise serializers.ValidationError("Enter a date or date and time.")
        try:
            return parse_datetime(value, user_zone(self.context["request"].user))
        except (ValueError, OverflowError) as exc:
            raise serializers.ValidationError(str(exc)) from exc


class OrderSerializer(serializers.ModelSerializer):
    placed_at = OrderDateTimeField()
    customer = serializers.CharField(source="customer_ref", max_length=40)
    channel = serializers.CharField(max_length=40, default="Direct", allow_blank=True)

    class Meta:
        model = Order
        fields = ["id", "placed_at", "customer", "amount", "channel"]
        extra_kwargs = {"amount": {"min_value": Decimal("0.01")}}

    def validate_channel(self, value):
        return value or "Direct"


class TransactionSerializer(serializers.ModelSerializer):
    account = OwnedField(queryset=Account.objects.all())
    category = OwnedField(queryset=Category.objects.all(), allow_null=True, required=False)
    account_name = serializers.CharField(source="account.name", read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True, default=None)
    has_receipt = serializers.SerializerMethodField()

    class Meta:
        model = Transaction
        fields = [
            "id", "date", "payee", "amount", "notes", "is_transfer",
            "account", "account_name", "category", "category_name", "has_receipt",
        ]

    def get_has_receipt(self, obj) -> bool:
        return bool(obj.receipt)

    def create(self, validated_data):
        if not validated_data.get("category") and not validated_data.get("is_transfer"):
            category_id = Categorizer(validated_data["user"]).find(validated_data["payee"])
            validated_data.pop("category", None)
            validated_data["category_id"] = category_id
        return super().create(validated_data)

    def validate_amount(self, value):
        if value == 0:
            raise serializers.ValidationError("Amount can't be zero.")
        return value


class ReceiptSerializer(serializers.Serializer):
    receipt = serializers.ImageField()

    def validate_receipt(self, file):
        if file.size > settings.RECEIPT_MAX_BYTES:
            raise serializers.ValidationError("Receipts can be up to 5 MB.")
        if file.image.format not in {"PNG", "JPEG", "WEBP"}:
            raise serializers.ValidationError("Use a PNG, JPG or WebP image.")
        return file


class GoalSerializer(serializers.ModelSerializer):
    status = serializers.SerializerMethodField()

    class Meta:
        model = Goal
        fields = [
            "id", "title", "description", "target_date", "target_amount", "current_amount", "status",
        ]

    def get_status(self, goal) -> str:
        if goal.current_amount >= goal.target_amount:
            return "achieved"
        today: date_type = self.context["today"]
        return "overdue" if goal.target_date < today else "active"


class InvoiceSerializer(serializers.ModelSerializer):
    customer = serializers.CharField(source="customer.name", max_length=120)

    class Meta:
        model = Invoice
        fields = ["id", "customer", "amount", "due_date", "paid_on"]
        read_only_fields = ["paid_on"]

    def _customer(self, data):
        if "customer" in data:
            user = self.context["request"].user
            name = data.pop("customer")["name"].strip()
            data["customer"] = (
                Customer.objects.filter(user=user, name__iexact=name).first()
                or Customer.objects.create(user=user, name=name)
            )
        return data

    def create(self, validated_data):
        return super().create(self._customer(validated_data))

    def update(self, instance, validated_data):
        return super().update(instance, self._customer(validated_data))


class BillSerializer(serializers.ModelSerializer):
    class Meta:
        model = Bill
        fields = ["id", "payee", "kind", "amount", "due_date", "paid_on"]
        read_only_fields = ["paid_on"]


class SettleSerializer(serializers.Serializer):
    """Marking an invoice or bill paid also posts it to an account."""

    account = OwnedField(queryset=Account.objects.all())
    paid_on = serializers.DateField(required=False)

    def validate_paid_on(self, value):
        if value > self.context["today"]:
            raise serializers.ValidationError("The payment date can't be in the future.")
        return value


class ProductSerializer(UniqueNameMixin, serializers.ModelSerializer):
    class Meta:
        model = Product
        fields = [
            "id", "name", "sku", "price", "unit_cost", "market_price",
            "stock", "daily_sales", "lead_time_days",
        ]


class VendorOfferSerializer(serializers.ModelSerializer):
    product = OwnedField(queryset=Product.objects.all())

    class Meta:
        model = VendorOffer
        fields = [
            "id", "product", "vendor", "list_price", "discount_pct",
            "distance_km", "delivery_days", "rating", "notes",
        ]


class LeverSerializer(serializers.Serializer):
    type = serializers.ChoiceField(choices=["collect", "delay", "trim"])
    id = serializers.IntegerField(required=False)
    days = serializers.IntegerField(min_value=1, max_value=60, required=False)
    percent = serializers.IntegerField(min_value=1, max_value=100, required=False)

    def validate(self, data):
        needs = {"collect": ["id"], "delay": ["id", "days"], "trim": ["percent"]}[data["type"]]
        missing = [f for f in needs if f not in data]
        if missing:
            raise serializers.ValidationError({f: "Required." for f in missing})
        return data


class ForecastRequestSerializer(serializers.Serializer):
    days = serializers.IntegerField(min_value=7, max_value=180, default=45)
    levers = LeverSerializer(many=True, default=list)
