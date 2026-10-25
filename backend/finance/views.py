from datetime import date, timedelta

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, login, logout, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction as db
from django.db.models import Q, Sum
from django.http import FileResponse, HttpResponse, StreamingHttpResponse
from django.shortcuts import get_object_or_404
from django.utils.crypto import get_random_string
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from . import serializers as s
from .models import Bill, Category, CategoryRule, Customer, Goal, Invoice, Order, Product, Profile, Transaction, VendorOffer
from .services import account_data, alerts, analytics, categorizing, csv_io, demo, forecast, market, pricing, receipts
from .services.common import profile_for, user_today

User = get_user_model()


# --- session -----------------------------------------------------------------


def me(user) -> dict:
    return s.ProfileSerializer(profile_for(user)).data


@method_decorator(ensure_csrf_cookie, name="dispatch")
class SessionView(APIView):
    """Who is signed in. Also hands the browser its CSRF cookie."""

    permission_classes = [AllowAny]

    def get(self, request):
        return Response(
            {
                "user": me(request.user) if request.user.is_authenticated else None,
                "demo_enabled": settings.ALLOW_DEMO_ACCOUNTS,
            }
        )


# DRF only enforces CSRF for signed-in requests; signing in needs it too, or
# another site could log a visitor into an account of its choosing.
@method_decorator(csrf_protect, name="dispatch")
class PublicAuthView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"


class RegisterView(PublicAuthView):
    class Input(serializers.Serializer):
        email = serializers.EmailField(max_length=150)
        password = serializers.CharField(max_length=128, trim_whitespace=False)
        display_name = serializers.CharField(max_length=80, required=False, allow_blank=True)
        sample_data = serializers.BooleanField(default=False)

    def post(self, request):
        data = self.Input(data=request.data)
        data.is_valid(raise_exception=True)
        email = data.validated_data["email"].lower()
        user = User(username=email, email=email)
        try:
            validate_password(data.validated_data["password"], user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": exc.messages})
        user.set_password(data.validated_data["password"])
        try:
            with db.atomic():
                user.save()
                profile = profile_for(user)
                profile.display_name = data.validated_data.get("display_name") or email.split("@")[0]
                profile.save()
                if data.validated_data["sample_data"]:
                    demo.seed(user)
        except IntegrityError:
            raise serializers.ValidationError({"email": ["An account with this email already exists."]})
        login(request, user)
        return Response({"user": me(user)}, status=status.HTTP_201_CREATED)


class LoginView(PublicAuthView):
    class Input(serializers.Serializer):
        email = serializers.EmailField()
        password = serializers.CharField(trim_whitespace=False)

    def post(self, request):
        data = self.Input(data=request.data)
        data.is_valid(raise_exception=True)
        user = authenticate(
            request,
            username=data.validated_data["email"].lower(),
            password=data.validated_data["password"],
        )
        if user is None:
            raise serializers.ValidationError({"detail": "Email or password is incorrect."})
        login(request, user)
        return Response({"user": me(user)})


class DemoView(PublicAuthView):
    """A private, pre-filled account so the app can be explored without signing up."""

    def post(self, request):
        if not settings.ALLOW_DEMO_ACCOUNTS:
            return Response({"detail": "Demo accounts are turned off."}, status=403)
        with db.atomic():
            user = User(username=f"demo-{get_random_string(12).lower()}")
            user.set_unusable_password()
            user.save()
            profile = profile_for(user)
            profile.display_name, profile.is_demo = "Noivern", True
            profile.save()
            demo.seed(user)
        login(request, user)
        return Response({"user": me(user)}, status=status.HTTP_201_CREATED)


class LogoutView(APIView):
    def post(self, request):
        logout(request)
        return Response(status=204)


class RealAccountView(APIView):
    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if Profile.objects.filter(user=request.user, is_demo=True).exists():
            raise PermissionDenied("This setting is available to registered accounts.")


class ChangePasswordView(RealAccountView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    class Input(serializers.Serializer):
        current_password = serializers.CharField(max_length=128, trim_whitespace=False)
        new_password = serializers.CharField(max_length=128, trim_whitespace=False)

    def post(self, request):
        data = self.Input(data=request.data)
        data.is_valid(raise_exception=True)
        with db.atomic():
            user = get_object_or_404(User.objects.select_for_update(), pk=request.user.pk)
            if not user.check_password(data.validated_data["current_password"]):
                raise serializers.ValidationError({"current_password": "The current password is incorrect."})
            new_password = data.validated_data["new_password"]
            try:
                validate_password(new_password, user)
            except DjangoValidationError as exc:
                raise serializers.ValidationError({"new_password": exc.messages}) from exc
            user.set_password(new_password)
            user.save(update_fields=["password"])
        update_session_auth_hash(request, user)
        return Response(status=204)


class ExportAccountView(RealAccountView):
    def get(self, request):
        response = FileResponse(
            account_data.export_account(request.user), content_type="application/zip",
            as_attachment=True, filename="finovo-export.zip",
        )
        response["Cache-Control"] = "private, no-store"
        return response


class ClearBooksView(RealAccountView):
    def post(self, request):
        account_data.clear_books(request.user)
        return Response(status=204)


class DeleteAccountView(RealAccountView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    class Input(serializers.Serializer):
        password = serializers.CharField(max_length=128, trim_whitespace=False)

    def post(self, request):
        data = self.Input(data=request.data)
        data.is_valid(raise_exception=True)
        with db.atomic():
            user = get_object_or_404(User.objects.select_for_update(), pk=request.user.pk)
            if not user.check_password(data.validated_data["password"]):
                raise serializers.ValidationError({"password": "The password is incorrect."})
            user.delete()
        logout(request)
        return Response(status=204)


class ProfileView(APIView):
    def patch(self, request):
        data = s.ProfileSerializer(profile_for(request.user), data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        data.save()
        return Response(data.data)


class SampleDataView(APIView):
    """Demo accounts can start over. Real accounts can only fill an empty ledger."""

    def post(self, request):
        if profile_for(request.user).is_demo:
            demo.reset(request.user)
        elif analytics.Account.objects.filter(user=request.user).exists():
            return Response({"detail": "Sample data can only be added to an empty account."}, status=409)
        else:
            demo.seed(request.user)
        return Response(status=204)


# --- records -----------------------------------------------------------------


class OwnedViewSet(viewsets.ModelViewSet):
    """CRUD limited to rows the signed-in user owns."""

    pagination_class = None
    model = None
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        return self.model.objects.filter(user=self.request.user)

    def get_serializer_context(self):
        return {**super().get_serializer_context(), "today": user_today(self.request.user)}

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class AccountViewSet(OwnedViewSet):
    serializer_class = s.AccountSerializer

    def get_queryset(self):
        return analytics.accounts_with_balance(self.request.user)

    def perform_create(self, serializer):
        account = serializer.save(user=self.request.user)
        account.balance = account.opening_balance

    def perform_update(self, serializer):
        account = serializer.save()
        account.balance = self.get_queryset().get(pk=account.pk).balance


class CategoryViewSet(OwnedViewSet):
    model = Category
    serializer_class = s.CategorySerializer


class CategoryRuleViewSet(OwnedViewSet):
    model = CategoryRule
    serializer_class = s.CategoryRuleSerializer


class Page(PageNumberPagination):
    page_size = 25
    page_size_query_param = "page_size"
    max_page_size = 100


class OrderViewSet(
    mixins.ListModelMixin, mixins.CreateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet
):
    serializer_class = s.OrderSerializer
    pagination_class = Page

    def get_queryset(self):
        return Order.objects.filter(user=self.request.user).order_by("-placed_at", "-id")

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    class ImportInput(serializers.Serializer):
        file = serializers.FileField()

    @action(detail=False, methods=["post"], url_path="import")
    def import_csv(self, request):
        data = self.ImportInput(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            return Response(csv_io.load_orders(request.user, data.validated_data["file"].read()))
        except csv_io.CsvProblem as exc:
            raise serializers.ValidationError({"file": [str(exc)]}) from exc


class TransactionQuery(serializers.Serializer):
    start = serializers.DateField(required=False)
    end = serializers.DateField(required=False)
    account = serializers.IntegerField(required=False)
    category = serializers.CharField(required=False)  # an id, or "none"
    kind = serializers.ChoiceField(choices=["in", "out"], required=False)
    q = serializers.CharField(required=False, max_length=120)


def filter_transactions(queryset, params):
    query = TransactionQuery(data={k: v for k, v in params.items() if v != ""})
    query.is_valid(raise_exception=True)
    f = query.validated_data
    if "start" in f:
        queryset = queryset.filter(date__gte=f["start"])
    if "end" in f:
        queryset = queryset.filter(date__lte=f["end"])
    if "account" in f:
        queryset = queryset.filter(account_id=f["account"])
    if f.get("category") == "none":
        queryset = queryset.filter(category__isnull=True)
    elif "category" in f:
        if not f["category"].isdecimal():
            raise serializers.ValidationError({"category": "Must be an id or “none”."})
        queryset = queryset.filter(category_id=int(f["category"]))
    if "kind" in f:
        queryset = queryset.filter(amount__gt=0) if f["kind"] == "in" else queryset.filter(amount__lt=0)
    if "q" in f:
        queryset = queryset.filter(Q(payee__icontains=f["q"]) | Q(notes__icontains=f["q"]))
    return queryset


class TransactionViewSet(OwnedViewSet):
    model = Transaction
    serializer_class = s.TransactionSerializer
    pagination_class = Page

    def get_queryset(self):
        queryset = super().get_queryset().select_related("account", "category")
        if self.action in {"list", "export"}:
            queryset = filter_transactions(queryset, self.request.query_params)
        return queryset

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        flows = self.get_queryset().filter(is_transfer=False).order_by()
        response.data["money_in"] = flows.filter(amount__gt=0).aggregate(t=Sum("amount"))["t"] or 0
        response.data["money_out"] = -(flows.filter(amount__lt=0).aggregate(t=Sum("amount"))["t"] or 0)
        response.data["uncategorized"] = categorizing.uncategorized(request.user).count()
        return response

    @action(detail=False, methods=["post"])
    def categorize(self, request):
        return Response(categorizing.apply(request.user))

    class BulkCategoryInput(serializers.Serializer):
        ids = serializers.ListField(child=serializers.IntegerField(min_value=1), allow_empty=False, max_length=500)
        category = s.OwnedField(queryset=Category.objects.all())

    @action(detail=False, methods=["post"], url_path="bulk-categorize")
    def bulk_categorize(self, request):
        data = self.BulkCategoryInput(data=request.data, context=self.get_serializer_context())
        data.is_valid(raise_exception=True)
        category = data.validated_data["category"]
        changed = self.get_queryset().filter(
            pk__in=data.validated_data["ids"], is_transfer=False,
        ).exclude(category=category).update(category=category)
        return Response({"changed": changed})

    @action(detail=False, methods=["post"], url_path="bulk-delete")
    @db.atomic
    def bulk_delete(self, request):
        ids = serializers.ListField(
            child=serializers.IntegerField(), allow_empty=False, max_length=500
        ).run_validation(request.data.get("ids"))
        rows = self.get_queryset().filter(pk__in=ids)
        _, deleted = rows.delete()
        return Response({"deleted": deleted.get(Transaction._meta.label, 0)})

    @action(detail=False, methods=["get"])
    def export(self, request):
        response = StreamingHttpResponse(csv_io.export(self.get_queryset()), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="transactions.csv"'
        return response

    @action(detail=False, methods=["post"], url_path="import")
    def import_csv(self, request):
        account = s.OwnedField(queryset=analytics.Account.objects.all())
        field = type("ImportInput", (serializers.Serializer,), {"account": account, "file": serializers.FileField()})
        data = field(data=request.data, context=self.get_serializer_context())
        data.is_valid(raise_exception=True)
        try:
            return Response(csv_io.load(request.user, data.validated_data["file"].read(), data.validated_data["account"]))
        except csv_io.CsvProblem as exc:
            raise serializers.ValidationError({"file": [str(exc)]})

    @action(detail=True, methods=["get", "post", "delete"])
    def receipt(self, request, pk=None):
        row = self.get_object()
        if request.method == "GET":
            if not row.receipt:
                return Response({"detail": "No receipt attached."}, status=404)
            from PIL import Image

            with row.receipt.storage.open(row.receipt.name) as file, Image.open(file) as image:
                mime = Image.MIME[image.format]
            response = FileResponse(row.receipt.storage.open(row.receipt.name), content_type=mime)
            response["X-Content-Type-Options"] = "nosniff"
            response["Cache-Control"] = "private, max-age=300"
            return response
        upload = None
        if request.method == "POST":
            data = s.ReceiptSerializer(data=request.data)
            data.is_valid(raise_exception=True)
            upload = data.validated_data["receipt"]
        new_name = None
        try:
            with db.atomic():
                row = get_object_or_404(Transaction.objects.select_for_update(), user=request.user, pk=pk)
                storage, old_name = row.receipt.storage, row.receipt.name
                if upload:
                    row.receipt.save(upload.name, upload, save=False)
                    new_name = row.receipt.name
                else:
                    row.receipt = ""
                row.save(update_fields=["receipt"])
                receipts.remove_after_commit(storage, old_name)
        except Exception:
            if new_name:
                storage.delete(new_name)
            raise
        return Response(self.get_serializer(row).data)


class GoalViewSet(OwnedViewSet):
    model = Goal
    serializer_class = s.GoalSerializer


class SettleMixin:
    """POST …/settle marks the row paid and posts the matching transaction."""

    sign = 1

    def describe(self, row) -> tuple[str, str]:
        raise NotImplementedError

    @action(detail=True, methods=["post"])
    @db.atomic
    def settle(self, request, pk=None):
        row = self.get_queryset().select_for_update().get(pk=self.get_object().pk)
        if row.paid_on:
            return Response({"detail": "Already marked as paid."}, status=409)
        data = s.SettleSerializer(data=request.data, context=self.get_serializer_context())
        data.is_valid(raise_exception=True)
        row.paid_on = data.validated_data.get("paid_on") or user_today(request.user)
        row.save(update_fields=["paid_on"])
        payee, category_name = self.describe(row)
        category_id = Category.objects.filter(
            user=request.user, name__iexact=category_name
        ).values_list("id", flat=True).first()
        Transaction.objects.create(
            user=request.user,
            account=data.validated_data["account"],
            category_id=category_id or categorizing.Categorizer(request.user).find(payee),
            date=row.paid_on,
            payee=payee,
            amount=self.sign * row.amount,
            notes="Invoice payment" if self.sign > 0 else "Bill payment",
        )
        return Response(self.get_serializer(row).data)


class InvoiceViewSet(SettleMixin, OwnedViewSet):
    model = Invoice
    serializer_class = s.InvoiceSerializer

    def get_queryset(self):
        # Joining here would make the row lock in settle() cover customers too.
        return super().get_queryset().prefetch_related("customer")

    def describe(self, row):
        return row.customer.name, "Income"


class BillViewSet(SettleMixin, OwnedViewSet):
    model = Bill
    serializer_class = s.BillSerializer
    sign = -1

    def describe(self, row):
        return row.payee, row.kind


class CustomerViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    pagination_class = None

    def list(self, request, *args, **kwargs):
        return Response(list(Customer.objects.filter(user=request.user).values("id", "name")))


class ProductViewSet(OwnedViewSet):
    model = Product
    serializer_class = s.ProductSerializer

    def list(self, request, *args, **kwargs):
        return Response(pricing.products(request.user))


class VendorOfferViewSet(OwnedViewSet):
    serializer_class = s.VendorOfferSerializer

    def get_queryset(self):
        return VendorOffer.objects.filter(product__user=self.request.user)

    def perform_create(self, serializer):
        serializer.save()


# --- reports -----------------------------------------------------------------


class RangeQuery(serializers.Serializer):
    start = serializers.DateField(required=False)
    end = serializers.DateField(required=False)
    account = serializers.IntegerField(required=False)

    def validate(self, data):
        end = data.get("end") or self.context["today"]
        start = data.get("start") or end - timedelta(days=29)
        if start > end:
            raise serializers.ValidationError({"start": "Must be on or before the end date."})
        if (end - start).days > 366 * 3:
            raise serializers.ValidationError({"start": "Choose a range of up to three years."})
        return {**data, "start": start, "end": end}


class SummaryView(APIView):
    def get(self, request):
        query = RangeQuery(
            data={k: v for k, v in request.query_params.items() if v},
            context={"today": user_today(request.user)},
        )
        query.is_valid(raise_exception=True)
        q = query.validated_data
        return Response(analytics.summary(request.user, q["start"], q["end"], q.get("account")))


class MonthlyReportView(APIView):
    download = False

    class Input(serializers.Serializer):
        months = serializers.ChoiceField(choices=[6, 12], default=12)

    def get(self, request):
        data = self.Input(data=request.query_params)
        data.is_valid(raise_exception=True)
        report = analytics.monthly_report(request.user, data.validated_data["months"])
        if not self.download:
            return Response(report)
        response = HttpResponse(csv_io.monthly_report_csv(report), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="monthly-report.csv"'
        response["Cache-Control"] = "private, no-store"
        return response


class BudgetView(APIView):
    def get(self, request):
        raw = request.query_params.get("month") or f"{user_today(request.user):%Y-%m}"
        try:
            month = date.fromisoformat(f"{raw}-01")
        except ValueError:
            raise serializers.ValidationError({"month": "Use YYYY-MM."})
        return Response(analytics.budgets(request.user, month.year, month.month))


class ForecastView(APIView):
    def post(self, request):
        data = s.ForecastRequestSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(forecast.build(request.user, **data.validated_data))


class AlertsView(APIView):
    def get(self, request):
        return Response(alerts.build(request.user))


class CustomerInsightsView(APIView):
    def get(self, request):
        days = serializers.ChoiceField(choices=[30, 90, 180]).run_validation(
            request.query_params.get("days", 90)
        )
        return Response(analytics.customer_insights(request.user, days))


class MarketView(APIView):
    def get(self, request):
        return Response(market.load())


class HealthView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        return Response({"ok": True})
