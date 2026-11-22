from django.urls import path

from . import views

urlpatterns = [
    path("models", views.ModelsView.as_view()),
    path("conversations", views.ConversationsView.as_view()),
    path("conversations/<int:pk>", views.ConversationView.as_view()),
    path("reply", views.ReplyView.as_view()),
    path("actions/<int:pk>", views.ActionView.as_view()),
    path("memories", views.MemoriesView.as_view()),
    path("memories/<int:pk>", views.MemoryView.as_view()),
    path("scan-receipt", views.ScanReceiptView.as_view()),
]
