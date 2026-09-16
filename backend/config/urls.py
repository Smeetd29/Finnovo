from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("django-admin/", admin.site.urls),
    path("api/", include("finance.urls")),
    path("api/assistant/", include("assistant.urls")),
]
