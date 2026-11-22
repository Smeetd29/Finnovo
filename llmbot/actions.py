"""Changes the assistant can propose, and what confirming one does."""

from types import SimpleNamespace

from django.contrib.auth import get_user_model
from django.db import transaction as db
from django.http import Http404
from django.utils import timezone
from rest_framework import serializers

from finance import serializers as fs
from finance.models import Account, Category, Goal, Product
from finance.services.common import user_today

from .models import Memory, PendingAction


class Problem(ValueError):
    """A message the model can read and act on."""


class MemorySerializer(serializers.Serializer):
    text = serializers.CharField(min_length=3, max_length=300)

    def create(self, validated_data):
        user = get_user_model().objects.select_for_update().get(pk=validated_data["user"].pk)
        memories = Memory.objects.filter(user=user)
        existing = memories.filter(text__iexact=validated_data["text"]).first()
        if existing:
            return existing
        if memories.count() >= 50:
            raise serializers.ValidationError({"text": "Memory is full. Remove an entry in Settings first."})
        return memories.create(**validated_data)


def context(user):
    return {"request": SimpleNamespace(user=user), "today": user_today(user)}


def pick(queryset, name: str, what: str):
    row = queryset.filter(name__iexact=name.strip()).first()
    if row is None:
        options = ", ".join(queryset.values_list("name", flat=True)[:40]) or "none yet"
        raise Problem(f"No {what} called “{name}”. Available: {options}.")
    return row


def build(user, kind: str, payload: dict):
    """The serializer that validates a proposal and, on confirm, saves it."""
    ctx = context(user)
    if kind == "transaction":
        return fs.TransactionSerializer(data=payload, context=ctx)
    if kind == "goal":
        return fs.GoalSerializer(data=payload, context=ctx)
    if kind == "memory":
        return MemorySerializer(data=payload)
    if kind == "budget":
        row = Category.objects.filter(user=user, pk=payload["id"]).first()
        fields, cls = {"monthly_budget": payload["monthly_budget"]}, fs.CategorySerializer
    elif kind == "price":
        row = Product.objects.filter(user=user, pk=payload["id"]).first()
        fields, cls = {"price": payload["price"]}, fs.ProductSerializer
    elif kind == "goal_progress":
        row = Goal.objects.filter(user=user, pk=payload["id"]).first()
        fields, cls = {"current_amount": payload["current_amount"]}, fs.GoalSerializer
    else:
        raise Problem("Unknown action.")
    if row is None:
        raise Problem("That record no longer exists.")
    return cls(row, data=fields, partial=True, context=ctx)


def flatten(errors) -> str:
    if isinstance(errors, dict):
        return "; ".join(f"{k}: {flatten(v)}" for k, v in errors.items())
    if isinstance(errors, list):
        return " ".join(flatten(e) for e in errors)
    return str(errors)


def propose(conversation, kind: str, title: str, details: list, payload: dict) -> PendingAction:
    form = build(conversation.user, kind, payload)
    if not form.is_valid():
        raise Problem(flatten(form.errors))
    return PendingAction.objects.create(
        conversation=conversation, kind=kind, title=title[:200], details=details, payload=payload
    )


@db.atomic
def resolve(user, action_id: int, confirm: bool) -> PendingAction:
    action = (
        PendingAction.objects.select_for_update(of=("self",))
        .filter(conversation__user=user, pk=action_id)
        .first()
    )
    if action is None:
        raise Http404("That suggestion no longer exists.")
    if action.status != PendingAction.Status.PENDING:
        raise serializers.ValidationError({"detail": f"Already {action.status}."})
    if confirm:
        try:
            form = build(user, action.kind, action.payload)
        except Problem as exc:
            raise serializers.ValidationError({"detail": str(exc)})
        form.is_valid(raise_exception=True)
        # Updates keep their owner; only new rows need one.
        form.save(**({} if form.instance else {"user": user}))
    action.status = (
        PendingAction.Status.CONFIRMED if confirm else PendingAction.Status.DISMISSED
    )
    action.resolved_at = timezone.now()
    action.save(update_fields=["status", "resolved_at"])
    return action


def account_named(user, name: str) -> Account:
    return pick(Account.objects.filter(user=user), name, "account")


def category_named(user, name: str) -> Category:
    return pick(Category.objects.filter(user=user), name, "category")


def product_named(user, name: str) -> Product:
    return pick(Product.objects.filter(user=user), name, "product")


def goal_titled(user, title: str) -> Goal:
    goals = Goal.objects.filter(user=user)
    row = goals.filter(title__iexact=title.strip()).first()
    if row is None:
        options = ", ".join(goals.values_list("title", flat=True)[:40]) or "none yet"
        raise Problem(f"No goal called “{title}”. Available: {options}.")
    return row
