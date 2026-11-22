from django.apps import AppConfig


class LlmbotConfig(AppConfig):
    name = "llmbot"
    label = "assistant"  # Existing tables and migrations use this name.
