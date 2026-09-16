"""Price, margin and stock guidance for each product."""

import math
from decimal import Decimal

from ..models import Product
from .common import cents

HOLD_BAND_PCT = 3  # within this distance of the market price, hold
MAX_STEP = Decimal("0.12")  # never suggest moving further than this in one go
MIN_MARKUP = Decimal("1.10")  # nor pricing closer to cost than this
SAFETY_DAYS = 7
RESTOCK_DAYS = 30


def offer_price(offer) -> Decimal:
    return cents(offer.list_price * (100 - offer.discount_pct) / 100)


def product_view(product: Product) -> dict:
    price, market, cost = product.price, product.market_price, product.unit_cost
    gap_pct = float((price - market) / market * 100)
    if gap_pct > HOLD_BAND_PCT:
        action = "lower"
        suggested = max(market, price * (1 - MAX_STEP), cost * MIN_MARKUP)
        if suggested >= price:  # already as low as the cost allows
            action, suggested = "hold", price
    elif gap_pct < -HOLD_BAND_PCT:
        action, suggested = "raise", min(market, price * (1 + MAX_STEP))
    else:
        action, suggested = "hold", price

    offers = sorted(
        (
            {
                "id": o.id,
                "vendor": o.vendor,
                "list_price": o.list_price,
                "discount_pct": o.discount_pct,
                "net_price": offer_price(o),
                "distance_km": o.distance_km,
                "delivery_days": o.delivery_days,
                "rating": o.rating,
                "notes": o.notes,
            }
            for o in product.offers.all()
        ),
        key=lambda o: o["net_price"],
    )
    daily = product.daily_sales
    reorder_point = math.ceil(daily * (product.lead_time_days + SAFETY_DAYS))
    return {
        "id": product.id,
        "name": product.name,
        "sku": product.sku,
        "price": price,
        "unit_cost": cost,
        "market_price": market,
        "margin_pct": round(float((price - cost) / price * 100), 1),
        "market_gap_pct": round(gap_pct, 1),
        "action": action,
        "suggested_price": cents(suggested),
        "stock": product.stock,
        "daily_sales": daily,
        "lead_time_days": product.lead_time_days,
        "days_of_stock": round(float(product.stock / daily), 1) if daily else None,
        "reorder_point": reorder_point,
        "needs_reorder": bool(daily) and product.stock <= reorder_point,
        "reorder_quantity": math.ceil(daily * RESTOCK_DAYS),
        "offers": offers,
        "best_offer_saving": cents(cost - offers[0]["net_price"]) if offers else None,
    }


def products(user) -> list[dict]:
    return [product_view(p) for p in Product.objects.filter(user=user).prefetch_related("offers")]
