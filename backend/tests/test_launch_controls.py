import hashlib
import hmac
import io
import json
import secrets
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import ValidationError
from sqlalchemy import func, select

from app import auth, orders
from app import admin as admin_routes
from app.db import Settings, database, settings, utcnow
from app.main import app
from app.models import Coupon, Inventory, Order, PasswordReset, Payment, PaymentEvent, User
from test_store import ADDRESS, admin, client, variant_or_skip


def register(client):
    password=secrets.token_urlsafe(20)
    email=f"audit-{secrets.token_hex(5)}@devilstore.test"
    response=client.post("/api/auth/register",json={"email":email,"name":"Audit Customer","password":password})
    assert response.status_code==201
    return response.json(),email,password


def bearer(result):
    return {"Authorization":"Bearer "+result["access_token"]}


def test_upload_decodes_only_supported_images(client, monkeypatch, tmp_path):
    monkeypatch.setattr(admin_routes, "uploads", tmp_path)
    monkeypatch.setattr(settings, "cloudinary_url", "")
    headers = admin(client)
    for image_format, expected in (("TIFF", 422), ("PNG", 200)):
        image = io.BytesIO()
        Image.new("RGB", (12, 12)).save(image, image_format)
        response = client.post("/api/admin/upload", headers=headers,
                               files={"file": ("catalogue.png", image.getvalue(), "image/png")})
        assert response.status_code == expected
    with Image.open(tmp_path / response.json()["url"].rsplit("/", 1)[-1]) as saved:
        assert saved.format == "WEBP"
        assert saved.size == (12, 12)


def test_session_rotation_logout_and_reset_invalidate_access(client,monkeypatch):
    issued,email,password=register(client)
    old=bearer(issued)
    assert client.get("/api/account",headers=old).status_code==200
    refreshed=client.post("/api/auth/refresh")
    assert refreshed.status_code==200
    active=bearer(refreshed.json())
    assert client.get("/api/account",headers=old).status_code==401
    assert client.post("/api/auth/logout").status_code==200
    assert client.get("/api/account",headers=active).status_code==401

    signed_in=client.post("/api/auth/login",json={"email":email,"password":password})
    assert signed_in.status_code==200
    active=bearer(signed_in.json())
    reset_token=secrets.token_urlsafe(36)
    with database() as db:
        user_id=db.scalar(select(User.id).where(User.email==email))
        db.add(PasswordReset(user_id=user_id,digest=auth.digest(reset_token),expires_at=utcnow()+timedelta(minutes=15)))
    new_password=secrets.token_urlsafe(20)
    reset=client.post("/api/auth/reset",json={"token":reset_token,"password":new_password})
    assert reset.status_code==200
    assert client.get("/api/account",headers=active).status_code==401
    assert client.post("/api/auth/refresh").status_code==401
    assert client.post("/api/auth/reset",json={"token":reset_token,"password":new_password}).status_code==422
    assert client.post("/api/auth/login",json={"email":email,"password":new_password}).status_code==200


def test_production_settings_require_explicit_payment_mode_and_keep_secrets_out_of_errors():
    secret=secrets.token_urlsafe(40)
    common=dict(_env_file=None,app_env="production",site_url="https://store.example.com",
                cors_origins="https://store.example.com",jwt_secret=secret,razorpay_mode="disabled")
    assert not Settings(**common).online_payments
    with pytest.raises(ValidationError) as result:
        Settings(**{**common,"cors_origins":"*"})
    assert secret not in str(result.value)
    with pytest.raises(ValidationError):
        Settings(**{**common,"razorpay_mode":"live","razorpay_key_id":"rzp_test_fake",
                    "razorpay_key_secret":"fake-test-secret","razorpay_webhook_secret":"different-secret"})
    with pytest.raises(ValidationError):
        Settings(_env_file=None,app_env="development",razorpay_key_id="rzp_live_fake",razorpay_key_secret="fake")


def test_validation_omits_sensitive_input_and_checks_origin(client):
    sample="sample-invalid-credential"
    result=client.post("/api/auth/register",json={"name":"Demo","email":"bad","password":sample[:8]})
    assert result.status_code==422
    assert sample[:8] not in result.text
    assert all("input" not in error for error in result.json()["detail"])
    response=client.post("/api/checkout/quote",headers={"Origin":"https://untrusted.example"},json={})
    assert response.status_code==403
    assert "Access-Control-Allow-Origin" not in response.headers
    assert client.get("/api/admin/products").headers["cache-control"]=="no-store"


def configure_payments(monkeypatch):
    secret=secrets.token_urlsafe(36)
    webhook_secret=secrets.token_urlsafe(36)
    monkeypatch.setattr(settings,"razorpay_mode","test")
    monkeypatch.setattr(settings,"razorpay_key_id","rzp_test_audit")
    monkeypatch.setattr(settings,"razorpay_key_secret",secret)
    monkeypatch.setattr(settings,"razorpay_webhook_secret",webhook_secret)
    return secret,webhook_secret


def signed_webhook(client,secret,entity,event_id):
    payload={"event":"payment.captured","payload":{"payment":{"entity":entity}}}
    body=json.dumps(payload,indent=2).encode()
    signature=hmac.new(secret.encode(),body,hashlib.sha256).hexdigest()
    return client.post("/api/checkout/razorpay-webhook",content=body,headers={
        "Content-Type":"application/json","X-Razorpay-Signature":signature,"X-Razorpay-Event-Id":event_id})


def test_provider_ownership_amount_and_webhook_replays(client,monkeypatch):
    secret,webhook_secret=configure_payments(monkeypatch)
    account,email,_=register(client)
    other,_,_=register(client)
    _,variant=variant_or_skip(client)
    provider_id="order_"+secrets.token_hex(8)
    payment_id="pay_"+secrets.token_hex(8)
    amount=0
    returned_amount=None

    def provider(method,path,payload=None):
        nonlocal amount
        if method=="POST":
            amount=payload["amount"]
            return {"id":provider_id,"amount":amount,"currency":"INR"}
        return {"id":payment_id,"order_id":provider_id,"status":"captured",
                "amount":returned_amount or amount,"currency":"INR"}

    monkeypatch.setattr(orders,"provider",provider)
    body={"email":email,"address":ADDRESS,"method":"razorpay","request_key":str(uuid4()),
          "items":[{"variant_id":variant["id"],"quantity":1}]}
    response=client.post("/api/checkout/orders",json=body,headers=bearer(account))
    assert response.status_code==201
    reference=response.json()["order"]["reference"]
    signature=hmac.new(secret.encode(),f"{provider_id}|{payment_id}".encode(),hashlib.sha256).hexdigest()
    proof={"reference":reference,"razorpay_order_id":provider_id,"razorpay_payment_id":payment_id,"razorpay_signature":signature}
    event_id="evt_"+secrets.token_hex(8)
    capture={"id":payment_id,"order_id":provider_id,"status":"captured","amount":amount,"currency":"INR"}
    try:
        assert client.post("/api/checkout/verify",json=proof,headers=bearer(other)).status_code==404
        returned_amount=amount+100
        assert client.post("/api/checkout/verify",json=proof,headers=bearer(account)).status_code==409
        assert signed_webhook(client,"wrong-secret",capture,event_id).status_code==401
        assert signed_webhook(client,webhook_secret,{**capture,"currency":"USD"},event_id).status_code==400
        assert signed_webhook(client,webhook_secret,{**capture,"amount":amount+1},event_id).status_code==409
        assert signed_webhook(client,webhook_secret,capture,event_id).status_code==200
        assert signed_webhook(client,webhook_secret,capture,event_id).status_code==200
        assert client.post("/api/checkout/verify",json=proof,headers=bearer(account)).json()["status"]=="confirmed"
        with database() as db:
            order=db.scalar(select(Order).where(Order.reference==reference))
            stock=db.scalar(select(Inventory.stock).where(Inventory.variant_id==variant["id"]))
            assert stock==variant["stock"]-1
            assert db.scalar(select(func.count()).select_from(PaymentEvent).where(PaymentEvent.event_id==event_id))==1
            payment=db.scalar(select(Payment).where(Payment.order_id==order.id))
            assert payment.provider_payment==payment_id and payment.status=="paid"
    finally:
        with database() as db:
            order=db.scalar(select(Order).where(Order.reference==reference).with_for_update())
            orders.release_stock(db,order,"Audit fixture reversal")
            order.status="cancelled"


def test_abandoned_reservation_expires_once_and_late_capture_needs_review(client,monkeypatch):
    _,webhook_secret=configure_payments(monkeypatch)
    _,variant=variant_or_skip(client)
    provider_id="order_"+secrets.token_hex(8)
    amount=0

    def provider(method,path,payload=None):
        nonlocal amount
        if method=="POST":
            amount=payload["amount"]
        return {"id":provider_id,"amount":amount,"currency":"INR","status":"attempted"}

    monkeypatch.setattr(orders,"provider",provider)
    checkout={"email":"expired-audit@devilstore.test","address":ADDRESS,"method":"razorpay",
              "request_key":str(uuid4()),"items":[{"variant_id":variant["id"],"quantity":1}]}
    response=client.post("/api/checkout/orders",json=checkout)
    assert response.status_code==201
    reference=response.json()["order"]["reference"]
    with database() as db:
        order=db.scalar(select(Order).where(Order.reference==reference))
        order.created_at=utcnow()-timedelta(minutes=35)
    operator=admin(client)
    for _ in range(2):
        assert client.post("/api/admin/orders/reconcile",headers=operator).status_code==200
    replay=client.post("/api/checkout/orders",json=checkout)
    assert replay.json()["order"]["status"]=="expired"
    assert replay.json()["razorpay"] is None
    assert client.post("/api/checkout/orders",json={**checkout,"delivery":"express"}).status_code==409
    capture={"id":"pay_"+secrets.token_hex(8),"order_id":provider_id,"status":"captured","amount":amount,"currency":"INR"}
    assert signed_webhook(client,webhook_secret,capture,"evt_"+secrets.token_hex(8)).status_code==200
    with database() as db:
        order=db.scalar(select(Order).where(Order.reference==reference))
        assert order.status=="payment_review" and order.stock_released
        assert db.scalar(select(Inventory.stock).where(Inventory.variant_id==variant["id"]))==variant["stock"]
        order.status="cancelled"


def test_refund_pending_blocks_fulfilment_and_processed_releases_stock(client,monkeypatch):
    _,secret=configure_payments(monkeypatch)
    operator=admin(client)
    _,variant=variant_or_skip(client)
    provider_id="order_"+secrets.token_hex(8)
    payment_id="pay_"+secrets.token_hex(8)
    refund_id="rfnd_"+secrets.token_hex(8)
    amount=0
    requests=[]
    status="pending"

    def provider(method,path,payload=None):
        nonlocal amount
        requests.append((method,path))
        if path=="/orders":
            amount=payload["amount"]
            return {"id":provider_id,"amount":amount,"currency":"INR"}
        return {"id":refund_id,"payment_id":payment_id,"amount":amount,"currency":"INR","status":status}

    monkeypatch.setattr(orders,"provider",provider)
    monkeypatch.setattr(admin_routes,"provider",provider)
    response=client.post("/api/checkout/orders",json={"email":"refund-audit@devilstore.test","address":ADDRESS,
        "method":"razorpay","items":[{"variant_id":variant["id"],"quantity":1}]})
    assert response.status_code==201
    reference=response.json()["order"]["reference"]
    target="/api/admin/orders/"+reference
    try:
        capture={"id":payment_id,"order_id":provider_id,"status":"captured","amount":amount,"currency":"INR"}
        assert signed_webhook(client,secret,capture,"evt_"+secrets.token_hex(8)).status_code==200
        pending=client.patch(target,headers=operator,json={"status":"refunded"})
        assert pending.status_code==200,pending.text
        assert pending.json()["payment"]["status"]=="refund_pending"
        assert client.patch(target,headers=operator,json={"status":"processing"}).status_code==409
        status="processed"
        final=client.patch(target,headers=operator,json={"status":"refunded"})
        assert final.status_code==200 and final.json()["status"]=="refunded"
        assert requests.count(("POST",f"/payments/{payment_id}/refund"))==1
        assert requests.count(("GET",f"/refunds/{refund_id}"))==1
    finally:
        with database() as db:
            order=db.scalar(select(Order).where(Order.reference==reference).with_for_update())
            orders.release_stock(db,order,"Audit fixture reversal")
            order.status="cancelled"


def test_provider_error_rolls_back_inventory_and_order(client,monkeypatch):
    configure_payments(monkeypatch)
    _,variant=variant_or_skip(client)
    request_key=str(uuid4())

    def unavailable(*args,**kwargs):
        raise HTTPException(502,"The payment provider is unavailable.")

    monkeypatch.setattr(orders,"provider",unavailable)
    response=client.post("/api/checkout/orders",json={
        "email":"rollback-audit@devilstore.test","address":ADDRESS,"method":"razorpay",
        "request_key":request_key,"items":[{"variant_id":variant["id"],"quantity":1}],
    })
    assert response.status_code==502
    with database() as db:
        assert db.scalar(select(Order.id).where(Order.request_key==request_key)) is None
        assert db.scalar(select(Inventory.stock).where(Inventory.variant_id==variant["id"]))==variant["stock"]


def test_concurrent_checkouts_share_coupon_limit(client):
    catalogue=client.get("/api/products?limit=2").json()["items"]
    variants=[next(variant for variant in product["variants"] if variant["stock"]>0) for product in catalogue]
    code="AUDIT-"+secrets.token_hex(5).upper()
    with database() as db:
        db.add(Coupon(code=code,kind="fixed",value=50,minimum=0,usage_limit=1))

    def place(variant):
        with TestClient(app) as buyer:
            return buyer.post("/api/checkout/orders",json={
                "email":"coupon-audit@devilstore.test","address":ADDRESS,"method":"cod","coupon":code,
                "request_key":str(uuid4()),"items":[{"variant_id":variant["id"],"quantity":1}],
            })

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses=list(pool.map(place,variants))
    try:
        assert sorted(response.status_code for response in responses)==[201,422]
        confirmed=next(response.json()["order"] for response in responses if response.status_code==201)
        assert float(confirmed["discount"])==50
    finally:
        with database() as db:
            for response in responses:
                if response.status_code==201:
                    reference=response.json()["order"]["reference"]
                    order=db.scalar(select(Order).where(Order.reference==reference).with_for_update())
                    orders.release_stock(db,order,"Audit fixture reversal")
                    order.status="cancelled"
            db.scalar(select(Coupon).where(Coupon.code==code)).active=False

