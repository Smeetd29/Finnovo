from django.conf import settings
from django.db import models


class Conversation(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="conversations"
    )
    title = models.CharField(max_length=80)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]


class Message(models.Model):
    class Role(models.TextChoices):
        USER = "user"
        ASSISTANT = "assistant"

    conversation = models.ForeignKey(
        Conversation, on_delete=models.CASCADE, related_name="messages"
    )
    role = models.CharField(max_length=10, choices=Role)
    text = models.TextField(blank=True)
    # User turns: the date, preferences and memories the model was given. Kept
    # so replaying the conversation sends exactly what was sent the first time.
    context = models.TextField(blank=True)
    # Assistant turns: which model answered, and its complete native messages
    # (tool calls, results, thinking) for replay to that same model.
    engine = models.CharField(max_length=120, blank=True)
    raw = models.JSONField(default=list, blank=True)
    steps = models.JSONField(default=list, blank=True)
    # Figures in the text that weren't in anything the model was shown.
    unverified = models.JSONField(default=list, blank=True)
    # Set when the reply was cut short.
    error = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]


class PendingAction(models.Model):
    """A change the assistant proposed. Nothing happens until the user confirms."""

    class Status(models.TextChoices):
        PENDING = "pending"
        CONFIRMED = "confirmed"
        DISMISSED = "dismissed"

    conversation = models.ForeignKey(
        Conversation, on_delete=models.CASCADE, related_name="actions"
    )
    message = models.ForeignKey(
        Message, on_delete=models.CASCADE, null=True, related_name="actions"
    )
    kind = models.CharField(max_length=30)
    title = models.CharField(max_length=200)
    details = models.JSONField(default=list)  # [[label, value], …] for display
    payload = models.JSONField()
    status = models.CharField(max_length=10, choices=Status, default=Status.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True)

    class Meta:
        ordering = ["id"]


class Memory(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="memories"
    )
    text = models.CharField(max_length=300)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]
