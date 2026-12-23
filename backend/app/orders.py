import hashlib
import hmac
import json
import logging
import re
import secrets
from datetime import timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, ValidationError, field_validator
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError

from .auth import Forgot, user_from_request, required_user
from .catalog import row, store_config
from .db import db_session, settings, utcnow
from .models import Cart, CartItem, Color, Coupon, CouponUsage, Inventory, InventoryTransaction, Order, OrderItem, Payment, PaymentEvent, Product, Size, Variant
from .stock_notifications import queue_restock

router = APIRouter(tags=["checkout"])
CENT = Decimal("0.01")
logger = logging.getLogger(__name__)


class Item(BaseModel):
    variant_id: int = Field(gt=0)
    quantity: int = Field(ge=1,le=10)


class Quote(BaseModel):
    items: list[Item] = Field(min_length=1,max_length=50)
    coupon: str = Field("",max_length=40)
    delivery: Literal["standard","express"] = "standard"


class ShippingAddress(BaseModel):
    name: str = Field(min_length=2,max_length=120)
    phone: str = Field(pattern=r"^(?:\+91)?[6-9][0-9]{9}$")
    line1: str = Field(min_length=4,max_length=180)
    line2: str = Field("",max_length=180)
    city: str = Field(min_length=2,max_length=100)
    state: str = Field(min_length=2,max_length=100)
    pin: str = Field(pattern=r"^[1-9][0-9]{5}$")
    gst: str = Field("",pattern=r"^(?:[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])?$",max_length=15)

    @field_validator("name","line1","line2","city","state","gst",mode="before")
    @classmethod
    def strip_fields(cls,value):
        return value.strip() if isinstance(value,str) else value


class Checkout(Quote,Forgot):
    address: ShippingAddress
    method: Literal["cod","razorpay"]
    request_key: UUID | None = None


class RazorpayProof(BaseModel):
    reference: str = Field(min_length=12,max_length=40)
    razorpay_order_id: str = Field(pattern=r"^order_[A-Za-z0-9]+$",max_length=120)
    razorpay_payment_id: str = Field(pattern=r"^pay_[A-Za-z0-9]+$",max_length=120)
    razorpay_signature: str = Field(pattern=r"^[0-9a-f]{64}$")


class Capture(BaseModel):
    id: str = Field(pattern=r"^pay_[A-Za-z0-9]+$",max_length=120)
    order_id: str = Field(pattern=r"^order_[A-Za-z0-9]+$",max_length=120)
    status: Literal["captured"]
    currency: Literal["INR"]
    amount: int = Field(strict=True,gt=0)


def money(value):
    return Decimal(str(value)).quantize(CENT,rounding=ROUND_HALF_UP)


def calculate(db, data, lock=False):
    quantities={}
    for item in data.items:
        if item.variant_id in quantities:
            raise HTTPException(422,"Duplicate product variant.")
        quantities[item.variant_id] = item.quantity
    query=(select(Inventory,Variant,Product,Size,Color).select_from(Inventory)
           .join(Variant,Inventory.variant_id==Variant.id).join(Product,Variant.product_id==Product.id)
           .join(Size,Variant.size_id==Size.id).join(Color,Variant.color_id==Color.id)
           .where(Inventory.variant_id.in_(quantities),Product.active.is_(True),Variant.active.is_(True)).order_by(Inventory.variant_id))
    if lock:
        query=query.with_for_update()
    lines=list(db.execute(query))
    if len(lines)!=len(quantities):
        raise HTTPException(409,"An item in your bag is no longer available.")
    subtotal=Decimal(0)
    for inventory,variant,product,_,_ in lines:
        quantity=quantities[variant.id]
        if inventory.stock<quantity:
            raise HTTPException(409,f"Only {inventory.stock} available for {product.name}.")
        subtotal += (product.sale_price if product.sale_price is not None else product.price)*quantity
    coupon=None
    discount=Decimal(0)
    if data.coupon.strip():
        query=select(Coupon).where(Coupon.code==data.coupon.strip().upper())
        coupon=db.scalar(query.with_for_update() if lock else query)
        if not coupon or not coupon.active or (coupon.expires_at and coupon.expires_at<=utcnow()) or coupon.minimum>subtotal:
            raise HTTPException(422,"This coupon does not apply to your bag.")
        uses=db.scalar(select(func.count(CouponUsage.id)).join(Order,Order.id==CouponUsage.order_id).where(CouponUsage.coupon_id==coupon.id,Order.status.not_in(["cancelled","expired","refunded"])))
        if coupon.usage_limit and uses>=coupon.usage_limit:
            raise HTTPException(422,"This coupon has reached its usage limit.")
        discount=money(min(subtotal,subtotal*coupon.value/100 if coupon.kind=="percent" else coupon.value))
    config=store_config(db)
    threshold=money(config.get("free_shipping",1999))
    shipping=money(config.get("express",179) if data.delivery=="express" else config.get("shipping",99) if subtotal<threshold else 0)
    tax=money((subtotal-discount)*money(config.get("tax_percent",0))/100)
    totals=dict(subtotal=money(subtotal),discount=discount,shipping=shipping,tax=tax,total=money(subtotal-discount+shipping+tax),free_shipping=threshold)
    return lines,quantities,coupon,totals


def provider(method,path,payload=None):
    if not settings.online_payments:
        raise HTTPException(503,"The payment provider is disabled.")
    headers={}
    if method=="POST" and path.endswith("/refund"):
        headers["X-Refund-Idempotency"]=payload["receipt"]
    try:
        with httpx.Client(base_url="https://api.razorpay.com/v1",auth=(settings.razorpay_key_id,settings.razorpay_key_secret),timeout=8) as client:
            response=client.request(method,path,json=payload,headers=headers)
            response.raise_for_status()
            result=response.json()
            if not isinstance(result,dict):
                raise ValueError("Invalid provider response.")
            return result
    except (httpx.HTTPError,ValueError):
        raise HTTPException(502,"The payment provider could not complete the request.")


def order_data(db, order):
    payment=db.scalar(select(Payment).where(Payment.order_id==order.id))
    items=db.scalars(select(OrderItem).where(OrderItem.order_id==order.id))
    return dict(**row(order,"reference email address status delivery subtotal discount shipping tax total created_at"),
                items=[row(item,"name sku size color price quantity") for item in items],
                payment=row(payment,"method status") if payment else {})


def checkout_result(db,order):
    payment=db.scalar(select(Payment).where(Payment.order_id==order.id))
    gateway=dict(key=settings.razorpay_key_id,order_id=payment.provider_order,amount=int(order.total*100)) if order.status=="awaiting_payment" and payment.provider_order else None
    return dict(order=order_data(db,order),razorpay=gateway)


def previously_created(db,payload,user):
    if not payload.request_key:
        return None
    order=db.scalar(select(Order).where(Order.request_key==str(payload.request_key)))
    if order and (order.email!=payload.email.lower() or order.user_id!=(user.id if user else None)):
        raise HTTPException(409,"This checkout request is already associated with another order.")
    if order and order.request_fingerprint and order.request_fingerprint!=checkout_fingerprint(payload):
        raise HTTPException(409,"This checkout request does not match the original order.")
    return order


def checkout_fingerprint(payload):
    values=payload.model_dump(mode="json",exclude={"request_key"})
    values["email"]=payload.email.lower()
    values["coupon"]=payload.coupon.strip().upper()
    values["items"].sort(key=lambda item:item["variant_id"])
    return hashlib.sha256(json.dumps(values,sort_keys=True,separators=(",",":")).encode()).hexdigest()


def release_stock(db, order, reason):
    if order.stock_released:
        return
    for item in db.scalars(select(OrderItem).where(OrderItem.order_id==order.id).order_by(OrderItem.variant_id)):
        entry=db.scalar(select(Inventory).where(Inventory.variant_id==item.variant_id).with_for_update())
        previous_stock=entry.stock
        entry.stock+=item.quantity
        if previous_stock == 0:
            variant=db.get(Variant, item.variant_id)
            queue_restock(db, entry, previous_stock, variant.active and db.get(Product, variant.product_id).active)
        db.add(InventoryTransaction(variant_id=item.variant_id,delta=item.quantity,reason=reason))
    order.stock_released=True


def accept_capture(db,order,payment,capture):
    if payment.method!="razorpay" or capture.order_id!=payment.provider_order or capture.amount!=int(order.total*100):
        raise HTTPException(409,"The capture does not match this order.")
    if payment.provider_payment:
        if payment.provider_payment!=capture.id:
            logger.error("Second provider capture requires review for order %s.",order.reference)
            raise HTTPException(409,"An alternate capture requires merchant review.")
        return
    if order.status not in ("awaiting_payment","expired"):
        raise HTTPException(409,"This order does not accept a capture.")
    owner=db.scalar(select(Payment.id).where(Payment.provider_payment==capture.id))
    if owner is not None and owner!=payment.id:
        raise HTTPException(409,"The capture is registered to another order.")
    payment.provider_payment,payment.status=capture.id,"paid"
    if order.status=="expired" or order.stock_released:
        order.status="payment_review"
        logger.warning("Capture arrived after stock release for order %s.",order.reference)
    else:
        order.status="confirmed"
        fulfil_cart(db,order)


def expire_orders(db,limit=50):
    cutoff=utcnow()-timedelta(minutes=30)
    references=list(db.scalars(select(Order.id).join(Payment,Payment.order_id==Order.id)
                              .where(Order.status=="awaiting_payment",Order.created_at<cutoff,
                                     or_(Payment.reconcile_after.is_(None), Payment.reconcile_after<=utcnow()))
                              .order_by(Order.created_at,Order.id).limit(limit)))
    db.rollback()
    failures=0
    for order_id in references:
        order=db.scalar(select(Order).where(Order.id==order_id,Order.status=="awaiting_payment").with_for_update(skip_locked=True))
        if not order:
            db.rollback()
            continue
        payment=db.scalar(select(Payment).where(Payment.order_id==order.id))
        try:
            if not payment or not payment.provider_order:
                raise HTTPException(409,"The provider order is missing.")
            remote=provider("GET",f"/orders/{payment.provider_order}")
            if remote.get("id")!=payment.provider_order or remote.get("amount")!=int(order.total*100) or remote.get("currency")!="INR":
                raise HTTPException(409,"The provider order does not match.")
            if remote.get("status")=="paid":
                payments=provider("GET",f"/orders/{payment.provider_order}/payments").get("items",[])
                captured=next((p for p in payments if isinstance(p,dict) and p.get("status")=="captured"),None)
                if not captured:
                    raise HTTPException(409,"The capture is not available yet.")
                accept_capture(db,order,payment,Capture.model_validate(captured))
            elif remote.get("status") in ("created","attempted"):
                release_stock(db,order,"Payment reservation expired")
                order.status,payment.status="expired","expired"
            else:
                raise HTTPException(409,"The provider order status needs review.")
            db.commit()
        except (HTTPException, ValidationError):
            logger.warning("Payment reconciliation deferred for order %s.",order.reference)
            db.rollback()
            db.execute(update(Payment).where(Payment.order_id==order_id,Payment.status=="pending")
                       .values(reconcile_after=utcnow()+timedelta(minutes=2)))
            db.commit()
            failures+=1
            if failures>=3:
                break
    return failures


@router.post("/checkout/quote")
def quote(payload: Quote, db=Depends(db_session)):
    return calculate(db,payload)[3]


def fulfil_cart(db, order):
    if order.user_id is None:
        return
    cart=db.scalar(select(Cart).where(Cart.user_id==order.user_id))
    if cart:
        ids=select(OrderItem.variant_id).where(OrderItem.order_id==order.id)
        db.execute(delete(CartItem).where(CartItem.cart_id==cart.id,CartItem.variant_id.in_(ids)))


async def webhook_body(request:Request):
    if not settings.online_payments or not settings.razorpay_webhook_secret:
        raise HTTPException(503,"Razorpay webhooks are not configured.")
    body=bytearray()
    async for part in request.stream():
        if len(body)+len(part)>256*1024:
            raise HTTPException(413,"Webhook body is too large.")
        body.extend(part)
    signature=request.headers.get("X-Razorpay-Signature","")
    expected=hmac.new(settings.razorpay_webhook_secret.encode(),body,hashlib.sha256).hexdigest()
    if not re.fullmatch(r"[a-f0-9]{64}",signature) or not hmac.compare_digest(signature,expected):
        raise HTTPException(401,"Invalid webhook signature.")
    try:
        event=json.loads(body)
        if not isinstance(event,dict) or not isinstance(event.get("event"),str):
            raise ValueError
        return event
    except (ValueError,RecursionError) as error:
        raise HTTPException(400,"Invalid webhook body.") from error


@router.post("/checkout/razorpay-webhook")
def capture_webhook(request:Request,event=Depends(webhook_body),db=Depends(db_session)):
    if event.get("event")!="payment.captured":
        return {"ok":True}
    event_id=request.headers.get("X-Razorpay-Event-Id","")
    if not re.fullmatch(r"[A-Za-z0-9_.-]{1,120}",event_id):
        raise HTTPException(400,"Webhook event ID is invalid.")
    try:
        capture=Capture.model_validate(event["payload"]["payment"]["entity"])
    except (KeyError,TypeError,ValidationError) as error:
        raise HTTPException(400,"Capture data is invalid.") from error
    order=db.scalar(select(Order).join(Payment,Payment.order_id==Order.id)
        .where(Payment.provider_order==capture.order_id).with_for_update())
    if not order:
        raise HTTPException(404,"Provider order was not found.")
    payment=db.scalar(select(Payment).where(Payment.order_id==order.id))
    previous=db.get(PaymentEvent,event_id)
    if previous:
        if previous.payment_id!=payment.id:
            raise HTTPException(409,"Webhook event is associated with another payment.")
        return {"ok":True}
    accept_capture(db,order,payment,capture)
    db.add(PaymentEvent(event_id=event_id,payment_id=payment.id))
    db.commit()
    return {"ok":True}


@router.post("/checkout/orders",status_code=201)
def checkout(payload: Checkout, request:Request, db=Depends(db_session), user=Depends(user_from_request)):
    if request.headers.get("Authorization") and not user:
        raise HTTPException(401,"Your session has ended.")
    if settings.production and not payload.request_key:
        raise HTTPException(422,"A checkout request key is required.")
    previous=previously_created(db,payload,user)
    if previous:
        return checkout_result(db,previous)
    if payload.method=="razorpay" and not settings.online_payments:
        raise HTTPException(422,"Online payment is unavailable.")
    if payload.method=="cod" and not store_config(db).get("cod",True):
        raise HTTPException(422,"Cash on delivery is unavailable.")
    try:
        lines,quantities,coupon,totals=calculate(db,payload,lock=True)
    except HTTPException:
        db.rollback()
        previous=previously_created(db,payload,user)
        if previous:
            return checkout_result(db,previous)
        raise
    if payload.method=="razorpay" and totals["total"]<1:
        raise HTTPException(422,"Choose cash on delivery for this order.")
    order=Order(reference="TDS-"+secrets.token_hex(12).upper(),request_key=str(payload.request_key) if payload.request_key else None,
                request_fingerprint=checkout_fingerprint(payload) if payload.request_key else None,user_id=user.id if user else None,
                email=payload.email.lower(),address=payload.address.model_dump(),status="confirmed" if payload.method=="cod" else "awaiting_payment",
                delivery=payload.delivery,coupon_id=coupon.id if coupon else None,**{k:v for k,v in totals.items() if k!="free_shipping"})
    db.add(order)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        previous=previously_created(db,payload,user)
        if previous:
            return checkout_result(db,previous)
        raise
    payment=Payment(order_id=order.id,method=payload.method,status="cod_due" if payload.method=="cod" else "pending")
    for inventory,variant,product,size,color in lines:
        quantity=quantities[variant.id]
        inventory.stock-=quantity
        db.add(OrderItem(order_id=order.id,variant_id=variant.id,name=product.name,sku=variant.sku,size=size.name,color=color.name,
                         price=product.sale_price if product.sale_price is not None else product.price,quantity=quantity))
        db.add(InventoryTransaction(variant_id=variant.id,delta=-quantity,reason=f"Order {order.reference}"))
    if coupon:
        db.add(CouponUsage(coupon_id=coupon.id,order_id=order.id,email=order.email))
    if payload.method=="razorpay":
        remote=provider("POST","/orders",{"amount":int(order.total*100),"currency":"INR","receipt":order.reference})
        provider_id=remote.get("id")
        if (not isinstance(provider_id,str) or not re.fullmatch(r"order_[A-Za-z0-9]{1,114}",provider_id)
            or remote.get("amount")!=int(order.total*100) or remote.get("currency")!="INR"):
            raise HTTPException(502,"The payment provider returned an unexpected order.")
        payment.provider_order=provider_id
    db.add(payment)
    db.flush()
    if payload.method=="cod":
        fulfil_cart(db,order)
    db.commit()
    return checkout_result(db,order)


@router.post("/checkout/verify")
def verify_payment(proof: RazorpayProof, request:Request, db=Depends(db_session),user=Depends(user_from_request)):
    if request.headers.get("Authorization") and not user:
        raise HTTPException(401,"Your session has ended.")
    if not settings.online_payments:
        raise HTTPException(422,"Online payment is unavailable.")
    order=db.scalar(select(Order).where(Order.reference==proof.reference).with_for_update())
    if not order or (order.user_id is not None and (not user or user.id!=order.user_id)):
        raise HTTPException(404,"Order not found.")
    payment=db.scalar(select(Payment).where(Payment.order_id==order.id))
    signed=f"{payment.provider_order}|{proof.razorpay_payment_id}".encode()
    expected=hmac.new(settings.razorpay_key_secret.encode(), signed, hashlib.sha256).hexdigest()
    if payment.provider_order!=proof.razorpay_order_id or not hmac.compare_digest(expected,proof.razorpay_signature):
        raise HTTPException(400,"The payment signature could not be verified.")
    if order.status=="payment_review":
        raise HTTPException(409,"Payment arrived after the stock reservation expired. Contact support with your order reference.")
    if payment.status=="paid" and payment.provider_payment==proof.razorpay_payment_id:
        return order_data(db,order)
    if order.status not in ("awaiting_payment","expired"):
        raise HTTPException(409,"This order no longer accepts payment. Contact support with your order reference.")
    remote=provider("GET",f"/payments/{proof.razorpay_payment_id}")
    try:
        capture=Capture.model_validate(remote)
    except ValidationError as error:
        raise HTTPException(409,"Payment capture is pending or could not be confirmed.") from error
    if capture.id!=proof.razorpay_payment_id:
        raise HTTPException(409,"Payment capture is pending or could not be confirmed.")
    accept_capture(db,order,payment,capture)
    db.commit()
    if order.status=="payment_review":
        raise HTTPException(409,"Payment arrived after the stock reservation expired. Contact support with your order reference.")
    return order_data(db,order)


@router.get("/delivery/{pin}")
def delivery(pin: str):
    import re
    if not re.fullmatch(r"[1-9][0-9]{5}",pin):
        raise HTTPException(422,"Enter a valid six-digit Indian PIN code.")
    days=(3,6) if pin[0] in "12456" else (5,9)
    now=utcnow().date()
    return {"start":now+timedelta(days=days[0]),"end":now+timedelta(days=days[1]),"estimate":True}


@router.get("/orders")
def order_list(db=Depends(db_session),user=Depends(required_user)):
    return [order_data(db,order) for order in db.scalars(select(Order).where(Order.user_id==user.id).order_by(Order.created_at.desc()).limit(100))]


@router.get("/orders/{reference}")
def get_order(reference: str, db=Depends(db_session),user=Depends(required_user)):
    order=db.scalar(select(Order).where(Order.reference==reference,Order.user_id==user.id))
    if not order:
        raise HTTPException(404,"Order not found.")
    return order_data(db,order)

