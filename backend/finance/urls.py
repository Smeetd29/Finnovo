from django.urls import include, path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter(trailing_slash=False)
router.register("accounts", views.AccountViewSet, "account")
router.register("categories", views.CategoryViewSet, "category")
router.register("category-rules", views.CategoryRuleViewSet, "category-rule")
router.register("transactions", views.TransactionViewSet, "transaction")
router.register("orders", views.OrderViewSet, "order")
router.register("goals", views.GoalViewSet, "goal")
router.register("invoices", views.InvoiceViewSet, "invoice")
router.register("bills", views.BillViewSet, "bill")
router.register("customers", views.CustomerViewSet, "customer")
router.register("products", views.ProductViewSet, "product")
router.register("vendor-offers", views.VendorOfferViewSet, "vendor-offer")

urlpatterns = [
    path("health", views.HealthView.as_view()),
    path("auth/session", views.SessionView.as_view()),
    path("auth/register", views.RegisterView.as_view()),
    path("auth/login", views.LoginView.as_view()),
    path("auth/demo", views.DemoView.as_view()),
    path("auth/logout", views.LogoutView.as_view()),
    path("auth/password", views.ChangePasswordView.as_view()),
    path("auth/delete-account", views.DeleteAccountView.as_view()),
    path("account-data/export", views.ExportAccountView.as_view()),
    path("account-data/clear", views.ClearBooksView.as_view()),
    path("profile", views.ProfileView.as_view()),
    path("sample-data", views.SampleDataView.as_view()),
    path("summary", views.SummaryView.as_view()),
    path("reports/monthly", views.MonthlyReportView.as_view()),
    path("reports/monthly/export", views.MonthlyReportView.as_view(download=True)),
    path("budgets", views.BudgetView.as_view()),
    path("forecast", views.ForecastView.as_view()),
    path("alerts", views.AlertsView.as_view()),
    path("customer-insights", views.CustomerInsightsView.as_view()),
    path("market", views.MarketView.as_view()),
    path("", include(router.urls)),
]
