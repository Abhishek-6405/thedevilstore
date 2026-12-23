import secrets
import hashlib
import hmac
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.db import database, settings
from app.main import app
from app.models import Inventory, InventoryTransaction, Order, OrderItem

ADDRESS={"name":"Test Shopper","phone":"9876543210","line1":"120 Example Road","line2":"","city":"Mumbai","state":"Maharashtra","pin":"400001","gst":""}


@pytest.fixture
def client():
    with TestClient(app) as client:
        yield client


def auth(client, email, password):
    response=client.post("/api/auth/login",json={"email":email,"password":password})
    assert response.status_code==200, response.text
    return {"Authorization":"Bearer "+response.json()["access_token"]}


def admin(client):
    return auth(client,settings.dev_admin_email,settings.dev_admin_password)


def variant_or_skip(client):
    product=client.get("/api/products/after-dark-oversized-tee").json()
    return product,next(v for v in product["variants"] if v["size"]=="M")


def test_catalogue(client):
    assert client.get("/api/health").json()=={"status":"ok","database":"mysql"}
    assert client.get("/api/products").json()["total"]>=24
    filtered=client.get("/api/products",params={"q":"cargo","stock":"true","sort":"low","maximum":4000}).json()
    assert filtered["total"]>=2
    assert [item["name"] for item in filtered["items"]]==["Riot Utility Cargo","Terrain Field Cargo"]
    assert client.get("/api/products/no-such-product").status_code==404
    assert client.get("/api/delivery/000001").status_code==422
    assert client.get("/api/delivery/400001").json()["estimate"]
    assert "/product/after-dark-oversized-tee" in client.get("/sitemap.xml").text


def test_registration_rotation_wishlist_address_and_permissions(client):
    assert client.get("/api/admin/metrics").status_code==401
    email=f"qa-{secrets.token_hex(8)}@devilstore.test"
    password=secrets.token_urlsafe(24)
    payload={"email":email,"name":"QA Shopper","password":password}
    response=client.post("/api/auth/register",json=payload)
    assert response.status_code==201,response.text
    assert client.post("/api/auth/register",json=payload).status_code==409
    session=client.cookies.get("devil_refresh")
    next_response=client.post("/api/auth/refresh")
    assert next_response.status_code==200
    assert client.cookies.get("devil_refresh")!=session
    headers={"Authorization":"Bearer "+next_response.json()["access_token"]}
    assert client.get("/api/admin/metrics",headers=headers).status_code==403
    assert client.patch("/api/account",headers=headers,json={"name":"Updated Shopper"}).json()["name"]=="Updated Shopper"
    addr=client.post("/api/account/addresses",headers=headers,json=ADDRESS)
    assert addr.status_code==201,addr.text
    address_id=addr.json()[0]["id"]
    assert client.get("/api/account/addresses",headers=headers).json()[0]["pin"]=="400001"
    assert client.delete(f"/api/account/addresses/{address_id}",headers=headers).json()==[]
    product,variant=variant_or_skip(client)
    response=client.put("/api/account/wishlist",headers=headers,json={"ids":[product["id"]]})
    assert response.json()[0]["id"]==product["id"]
    items=[{"variant_id":variant["id"],"quantity":1}]
    assert client.put("/api/account/cart",headers=headers,json={"items":items}).json()[0]["quantity"]==1
    assert client.get("/api/account/cart",headers=headers).json()[0]["variant_id"]==variant["id"]
    assert client.put("/api/account/cart",headers=headers,json={"items":[]}).json()==[]
    assert client.post("/api/auth/logout").status_code==200
    assert client.post("/api/auth/refresh").status_code==401


def test_cod_quote_payment_stock_and_cancellation(client):
    headers=admin(client)
    product,variant=variant_or_skip(client)
    items=[{"variant_id":variant["id"],"quantity":1}]
    quote={"items":items,"coupon":"DEVIL10"}
    assert client.post("/api/checkout/quote",json={**quote,"coupon":"INVALID"}).status_code==422
    assert float(client.post("/api/checkout/quote",json=quote).json()["discount"])==149.90
    payload={"email":"order-qa@devilstore.test","address":ADDRESS,"method":"cod","request_key":str(uuid4()),**quote}
    result=client.post("/api/checkout/orders",headers=headers,json=payload)
    assert result.status_code==201,result.text
    order=result.json()["order"]
    replay=client.post("/api/checkout/orders",headers=headers,json=payload)
    assert replay.status_code==201 and replay.json()["order"]["reference"]==order["reference"]
    assert order["status"]=="confirmed" and order["payment"]["status"]=="cod_due"
    assert order["items"][0]["sku"]==variant["sku"]
    with database() as db:
        stock=db.scalar(select(Inventory.stock).where(Inventory.variant_id==variant["id"]))
        record=db.scalar(select(Order).where(Order.reference==order["reference"]))
        assert db.scalar(select(OrderItem.name).where(OrderItem.order_id==record.id))==product["name"]
        assert stock==variant["stock"]-1
    cancelled=client.patch("/api/admin/orders/"+order["reference"],headers=headers,json={"status":"cancelled"})
    assert cancelled.status_code==200,cancelled.text
    assert client.patch("/api/admin/orders/"+order["reference"],headers=headers,json={"status":"cancelled"}).status_code==422
    with database() as db:
        stock=db.scalar(select(Inventory.stock).where(Inventory.variant_id==variant["id"]))
        assert stock==variant["stock"]
        assert db.scalar(select(func.count()).select_from(InventoryTransaction).where(InventoryTransaction.variant_id==variant["id"]))>=2


def test_concurrent_checkout_does_not_oversell(client):
    _,variant=variant_or_skip(client)
    headers=admin(client)
    vid=variant["id"]
    with database() as db:
        inventory=db.scalar(select(Inventory).where(Inventory.variant_id==vid).with_for_update())
        original=inventory.stock
        inventory.stock=1
    payload={"email":"concurrency-qa@devilstore.test","address":ADDRESS,"method":"cod","items":[{"variant_id":vid,"quantity":1}]}
    def place(_):
        with TestClient(app) as separate:
            return separate.post("/api/checkout/orders",json=payload)
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            results=list(pool.map(place,range(2)))
        assert sorted(r.status_code for r in results)==[201,409]
        for result in results:
            if result.status_code==201:
                reference=result.json()["order"]["reference"]
                assert client.patch("/api/admin/orders/"+reference,headers=headers,json={"status":"cancelled"}).status_code==200
    finally:
        with database() as db:
            inventory=db.scalar(select(Inventory).where(Inventory.variant_id==vid).with_for_update())
            inventory.stock=original


def test_razorpay_signature_and_capture_gate(client, monkeypatch):
    from app import orders
    from app.models import Payment

    provider_order="order_"+secrets.token_hex(8)
    provider_payment="pay_"+secrets.token_hex(8)
    secret=secrets.token_urlsafe(40)
    monkeypatch.setattr(settings,"razorpay_key_id","rzp_test_store")
    monkeypatch.setattr(settings,"razorpay_key_secret",secret)
    captured=False
    amount=0

    def mock_provider(method,path,payload=None):
        nonlocal amount
        if method=="POST" and path=="/orders":
            amount=payload["amount"]
            return {"id":provider_order,"amount":amount,"currency":"INR"}
        assert path=="/payments/"+provider_payment
        return {"id":provider_payment,"status":"captured" if captured else "authorized","amount":amount,"currency":"INR","order_id":provider_order}

    monkeypatch.setattr(orders,"provider",mock_provider)
    _,variant=variant_or_skip(client)
    payload={"email":"payment-qa@devilstore.test","address":ADDRESS,"method":"razorpay","items":[{"variant_id":variant["id"],"quantity":1}]}
    placed=client.post("/api/checkout/orders",json=payload)
    assert placed.status_code==201,placed.text
    reference=placed.json()["order"]["reference"]
    signature=hmac.new(secret.encode(),f"{provider_order}|{provider_payment}".encode(),hashlib.sha256).hexdigest()
    proof={"reference":reference,"razorpay_order_id":provider_order,"razorpay_payment_id":provider_payment,"razorpay_signature":signature}
    try:
        assert client.post("/api/checkout/verify",json={**proof,"razorpay_signature":"0"*64}).status_code==400
        assert client.post("/api/checkout/verify",json=proof).status_code==409
        captured=True
        confirmed=client.post("/api/checkout/verify",json=proof)
        assert confirmed.status_code==200,confirmed.text
        assert confirmed.json()["payment"]["status"]=="paid"
        assert client.post("/api/checkout/verify",json=proof).status_code==200
    finally:
        with database() as db:
            order=db.scalar(select(Order).where(Order.reference==reference).with_for_update())
            payment=db.scalar(select(Payment).where(Payment.order_id==order.id))
            orders.release_stock(db,order,"Test settlement reversal")
            order.status,payment.status="cancelled","cancelled"


def test_admin_create_edit_and_archive_product(client):
    headers=admin(client)
    meta=client.get("/api/admin/metadata",headers=headers).json()
    code=secrets.token_hex(6)
    slug="qa-product-"+code
    payload={
        "name":"QA Utility Tee","sku":"QA-"+code,"slug":slug,"description":"Catalogue management test record.",
        "category_id":meta["categories"][0]["id"],"collection_id":meta["collections"][0]["id"],
        "audience":"unisex","price":1599,"sale_price":1299,"images":["/images/product-1.webp"],
        "variants":[{"sku":"QA-"+code+"-M","size_id":meta["sizes"][0]["id"],"color_id":meta["colors"][0]["id"],"stock":5}],
    }
    response=client.post("/api/admin/products",headers=headers,json=payload)
    assert response.status_code==200,response.text
    identifier=response.json()["id"]
    try:
        detail=client.get("/api/products/"+slug)
        assert detail.json()["variants"][0]["stock"]==5
        variant_id=detail.json()["variants"][0]["id"]
        edit=client.put(f"/api/admin/products/{identifier}",headers=headers,json={**payload,"sale_price":1199})
        assert edit.status_code==200,edit.text
        assert client.get("/api/products/"+slug).json()["sale_price"]==1199
        stock=client.patch(f"/api/admin/inventory/{variant_id}",headers=headers,json={"delta":-2,"reason":"QA stock count"})
        assert stock.json()["stock"]==3
        assert client.get(f"/api/admin/inventory/{variant_id}/history",headers=headers).json()[0]["delta"]==-2
    finally:
        assert client.delete(f"/api/admin/products/{identifier}",headers=headers).status_code==200
    assert client.get("/api/products/"+slug).status_code==404

