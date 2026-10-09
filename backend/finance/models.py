from decimal import Decimal

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

ZERO = Decimal("0")


def money(**kwargs):
    return models.DecimalField(max_digits=14, decimal_places=2, **kwargs)


class Owned(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")

    class Meta:
        abstract = True


class Profile(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="profile"
    )
    display_name = models.CharField(max_length=80, blank=True)
    currency = models.CharField(max_length=3, default="USD")
    timezone = models.CharField(max_length=64, default="America/New_York")
    low_cash_threshold = money(default=Decimal("10000"))
    is_demo = models.BooleanField(default=False)


class Account(Owned):
    class Kind(models.TextChoices):
        CHECKING = "checking"
        SAVINGS = "savings"
        CREDIT = "credit"

    name = models.CharField(max_length=80)
    institution = models.CharField(max_length=80, blank=True)
    kind = models.CharField(max_length=10, choices=Kind, default=Kind.CHECKING)
    opening_balance = money(default=ZERO)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["user", "name"], name="account_name_per_user")
        ]

    def __str__(self):
        return self.name


class Category(Owned):
    name = models.CharField(max_length=60)
    monthly_budget = money(default=ZERO, validators=[MinValueValidator(ZERO)])

    class Meta:
        ordering = ["id"]
        verbose_name_plural = "categories"
        constraints = [
            models.UniqueConstraint(fields=["user", "name"], name="category_name_per_user")
        ]

    def __str__(self):
        return self.name


def receipt_path(instance, filename):
    # The original filename is user input, so only a random name is stored.
    from uuid import uuid4

    return f"receipts/{instance.user_id}/{uuid4().hex}"


class Transaction(Owned):
    account = models.ForeignKey(Account, on_delete=models.CASCADE, related_name="transactions")
    category = models.ForeignKey(
        Category, on_delete=models.SET_NULL, null=True, blank=True, related_name="transactions"
    )
    date = models.DateField()
    payee = models.CharField(max_length=120)
    # Positive is money in, negative is money out.
    amount = money()
    notes = models.CharField(max_length=300, blank=True)
    # Moves between the user's own accounts are neither income nor spending.
    is_transfer = models.BooleanField(default=False)
    receipt = models.ImageField(upload_to=receipt_path, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [models.Index(fields=["user", "date"])]


class CategoryRule(Owned):
    match_text = models.CharField(max_length=120)
    normalized_text = models.CharField(max_length=360, editable=False)
    category = models.ForeignKey(Category, on_delete=models.CASCADE, related_name="rules")

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["user", "normalized_text"], name="unique_category_rule_text"),
        ]

    def save(self, *args, **kwargs):
        self.match_text = self.match_text.strip()
        self.normalized_text = self.match_text.casefold()
        if kwargs.get("update_fields") is not None and "match_text" in kwargs["update_fields"]:
            kwargs["update_fields"] = {*kwargs["update_fields"], "normalized_text"}
        return super().save(*args, **kwargs)


class Goal(Owned):
    title = models.CharField(max_length=120)
    description = models.CharField(max_length=500, blank=True)
    target_date = models.DateField()
    target_amount = money(validators=[MinValueValidator(Decimal("0.01"))])
    current_amount = money(default=ZERO, validators=[MinValueValidator(ZERO)])
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["target_date", "id"]


class Customer(Owned):
    name = models.CharField(max_length=120)

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(fields=["user", "name"], name="customer_name_per_user")
        ]

    def __str__(self):
        return self.name


class Invoice(Owned):
    """Money a customer owes the user."""

    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name="invoices")
    amount = money(validators=[MinValueValidator(Decimal("0.01"))])
    due_date = models.DateField()
    paid_on = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ["due_date", "id"]


class Bill(Owned):
    """Money the user owes someone else."""

    payee = models.CharField(max_length=120)
    kind = models.CharField(max_length=60, default="Vendor payments")
    amount = money(validators=[MinValueValidator(Decimal("0.01"))])
    due_date = models.DateField()
    paid_on = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ["due_date", "id"]


class Product(Owned):
    name = models.CharField(max_length=80)
    sku = models.CharField(max_length=40, blank=True)
    price = money(validators=[MinValueValidator(Decimal("0.01"))])
    unit_cost = money(validators=[MinValueValidator(ZERO)])
    market_price = money(validators=[MinValueValidator(Decimal("0.01"))])
    stock = models.PositiveIntegerField(default=0)
    daily_sales = models.DecimalField(
        max_digits=8, decimal_places=2, default=ZERO, validators=[MinValueValidator(ZERO)]
    )
    lead_time_days = models.PositiveSmallIntegerField(
        default=7, validators=[MaxValueValidator(365)]
    )

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["user", "name"], name="product_name_per_user")
        ]

    def __str__(self):
        return self.name


class VendorOffer(models.Model):
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="offers")
    vendor = models.CharField(max_length=80)
    list_price = money(validators=[MinValueValidator(ZERO)])
    discount_pct = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO), MaxValueValidator(100)],
    )
    distance_km = models.DecimalField(max_digits=7, decimal_places=1, default=ZERO)
    delivery_days = models.PositiveSmallIntegerField(default=1)
    rating = models.DecimalField(
        max_digits=2, decimal_places=1, default=ZERO, validators=[MaxValueValidator(5)]
    )
    notes = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ["id"]


class Order(Owned):
    customer_ref = models.CharField(max_length=40)
    channel = models.CharField(max_length=40)
    amount = money()
    placed_at = models.DateTimeField()

    class Meta:
        ordering = ["-placed_at"]
        indexes = [models.Index(fields=["user", "placed_at"])]
