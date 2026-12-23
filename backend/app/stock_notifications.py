import asyncio
import logging
import smtplib
from contextlib import asynccontextmanager
from datetime import timedelta
from email.message import EmailMessage
from email.utils import parseaddr
from typing import Literal

from email_validator import EmailNotValidError, validate_email
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session

from .auth import admin, user_from_request
from .db import database, db_session, settings, utcnow
from .mail import deliver_message
from .models import Activity, Color, Inventory, Product, ProductImage, RestockSubscription, Size, Variant

router = APIRouter(tags=["stock notifications"])
management = APIRouter(prefix="/admin/restock-subscriptions", dependencies=[Depends(admin)], tags=["administration"])
logger = logging.getLogger(__name__)


class SubscriptionInput(BaseModel):
    email: str = Field(min_length=3, max_length=254)


def smtp_enabled():
    return bool(settings.smtp_host and settings.smtp_from)


def queue_restock(db: Session, inventory: Inventory, previous_stock: int, available: bool):
    if not available or previous_stock != 0 or inventory.stock <= 0:
        return
    db.execute(update(RestockSubscription).where(
        RestockSubscription.variant_id == inventory.variant_id,
        RestockSubscription.sent_at.is_(None),
        RestockSubscription.queued_at.is_(None)
    ).values(queued_at=utcnow()))


@router.post("/products/{product_id}/variants/{variant_id}/restock-subscriptions", status_code=202)
def subscribe(product_id: int, variant_id: int, payload: SubscriptionInput,
              db=Depends(db_session), user=Depends(user_from_request)):
    supplied = payload.email.strip()
    development_account = bool(user and supplied.lower() == user.email and not settings.production)
    try:
        email = validate_email(supplied, check_deliverability=False,
                               test_environment=development_account).normalized.lower()
    except EmailNotValidError as error:
        raise HTTPException(422, "Enter a valid email address.") from error

    inventory = db.scalar(select(Inventory).join(Variant, Variant.id == Inventory.variant_id)
        .join(Product, Product.id == Variant.product_id)
        .where(Inventory.variant_id == variant_id, Variant.product_id == product_id,
               Product.active.is_(True), Variant.active.is_(True)).with_for_update())
    if inventory is None:
        raise HTTPException(404, "This product option is unavailable.")
    if inventory.stock > 0:
        raise HTTPException(409, "This option is back in stock. Refresh the page to shop it.")

    current = db.scalar(select(RestockSubscription).where(
        RestockSubscription.variant_id == variant_id,
        RestockSubscription.email == email, RestockSubscription.active_slot == 1
    ).with_for_update())
    if current is None:
        db.add(RestockSubscription(product_id=product_id, variant_id=variant_id,
                                  email=email, user_id=user.id if user and email == user.email else None))
    elif user and email == user.email and current.user_id is None:
        current.user_id = user.id
    db.commit()
    return {"status": "subscribed"}


def delivery_state(subscription):
    if subscription.sent_at is not None:
        return "sent"
    return "queued" if subscription.queued_at is not None else "pending"


@management.get("")
def subscriptions(
    q: str = Query("", max_length=254), product_id: int | None = Query(None, gt=0),
    size_id: int | None = Query(None, gt=0), status: Literal["pending", "queued", "sent"] | None = None,
    offset: int = Query(0, ge=0), db=Depends(db_session)
):
    cover = select(ProductImage.url).where(ProductImage.product_id == Product.id)\
        .order_by(ProductImage.position, ProductImage.id).limit(1).scalar_subquery()
    query = select(RestockSubscription, Product.name, Size.name, Color.name, Variant.sku, cover)\
        .join(Product, Product.id == RestockSubscription.product_id)\
        .join(Variant, Variant.id == RestockSubscription.variant_id)\
        .join(Size, Size.id == Variant.size_id).join(Color, Color.id == Variant.color_id)
    if q.strip():
        term = q.strip()
        query = query.where(or_(RestockSubscription.email.icontains(term, autoescape=True),
                               Product.name.icontains(term, autoescape=True), Variant.sku.icontains(term, autoescape=True)))
    if product_id:
        query = query.where(RestockSubscription.product_id == product_id)
    if size_id:
        query = query.where(Variant.size_id == size_id)
    if status == "sent":
        query = query.where(RestockSubscription.sent_at.is_not(None))
    elif status:
        query = query.where(RestockSubscription.sent_at.is_(None),
                            RestockSubscription.queued_at.is_not(None) if status == "queued" else RestockSubscription.queued_at.is_(None))
    rows = db.execute(query.order_by(RestockSubscription.id.desc()).offset(offset).limit(51)).all()
    return {
        "smtp_configured": smtp_enabled(),
        "has_more": len(rows) > 50,
        "items": [
            {"id": item.id, "email": item.email, "product": product, "size": size, "color": color, "sku": sku,
             "image": image, "created_at": item.created_at, "queued_at": item.queued_at, "sent_at": item.sent_at,
             "status": delivery_state(item), "attempts": item.attempts, "delivery_method": item.delivery_method}
            for item, product, size, color, sku, image in rows[:50]
        ],
    }


@management.post("/{identifier}/mark-sent")
def mark_sent(identifier: int, db=Depends(db_session), user=Depends(admin)):
    item = db.scalar(select(RestockSubscription).where(RestockSubscription.id == identifier).with_for_update())
    if item is None:
        raise HTTPException(404, "Subscription not found.")
    if item.sent_at is None:
        if item.queued_at is None:
            raise HTTPException(409, "This variant has not restocked yet.")
        item.sent_at = utcnow()
        item.delivery_method = "manual"
        db.add(Activity(user_id=user.id, action="mark sent", resource="restock subscription", target=str(identifier)))
        db.commit()
        db.refresh(item, ["sent_at"])
    return {"status": "sent", "sent_at": item.sent_at}


def send_email(subscriber, product, size, color):
    message = EmailMessage()
    message["From"] = settings.smtp_from
    message["To"] = subscriber.email
    message["Subject"] = "Your size is back in stock | The Devil Store"
    sender_domain = parseaddr(settings.smtp_from)[1].rsplit("@", 1)[-1]
    message["Message-ID"] = f"<restock-{subscriber.id}@{sender_domain}>"
    product_url = f"{settings.site_url.rstrip('/')}/product/{product.slug}?variant={subscriber.variant_id}"
    message.set_content(
        f"{product.name} in {size} / {color} is back in stock.\n\n"
        f"Shop this option: {product_url}\n\nAvailability may change.\nThe Devil Store"
    )
    deliver_message(message)


def deliver_restock_batch(limit=12):
    if not smtp_enabled():
        return 0
    sent = 0
    for _ in range(limit):
        with database() as db:
            available = select(Inventory.id).join(Variant, Variant.id == Inventory.variant_id)\
                .join(Product, Product.id == Variant.product_id).where(
                    Inventory.variant_id == RestockSubscription.variant_id, Inventory.stock > 0,
                    Variant.active.is_(True), Product.active.is_(True)).exists()
            item = db.scalar(select(RestockSubscription).where(
                RestockSubscription.sent_at.is_(None), RestockSubscription.queued_at.is_not(None),
                or_(RestockSubscription.next_attempt_at.is_(None), RestockSubscription.next_attempt_at <= utcnow()),
                available
            ).order_by(RestockSubscription.queued_at, RestockSubscription.id).limit(1).with_for_update(skip_locked=True))
            if item is None:
                break
            product, size, color = db.execute(select(Product, Size.name, Color.name)
                .join(Variant, Variant.product_id == Product.id).join(Size, Size.id == Variant.size_id)
                .join(Color, Color.id == Variant.color_id).where(Variant.id == item.variant_id)).one()
            try:
                send_email(item, product, size, color)
            except (OSError, smtplib.SMTPException, ValueError):
                item.attempts += 1
                item.next_attempt_at = utcnow() + timedelta(minutes=min(60, 5 * item.attempts))
                logger.warning("Restock email attempt failed for subscription %s.", item.id)
            else:
                item.attempts += 1
                item.sent_at = utcnow()
                item.delivery_method = "smtp"
                item.next_attempt_at = None
                sent += 1
                logger.info("Restock email accepted by relay for subscription %s.", item.id)
    return sent


@asynccontextmanager
async def stock_notification_lifespan(app):
    if not smtp_enabled():
        yield
        return
    stop = asyncio.Event()

    async def work():
        while not stop.is_set():
            try:
                await asyncio.to_thread(deliver_restock_batch)
            except Exception:
                logger.exception("Restock queue processing failed.")
            try:
                await asyncio.wait_for(stop.wait(), timeout=15)
            except TimeoutError:
                continue

    task = asyncio.create_task(work())
    try:
        yield
    finally:
        stop.set()
        await task

