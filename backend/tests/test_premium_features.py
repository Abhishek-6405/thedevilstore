import secrets
import smtplib
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import stock_notifications
from app.db import database, settings
from app.main import app
from app.models import Recent, RestockSubscription


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


def login(client, email, password):
    response = client.post("/api/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": "Bearer " + response.json()["access_token"]}


@pytest.fixture
def operator(client):
    return login(client, settings.dev_admin_email, settings.dev_admin_password)


@pytest.fixture
def customer(client):
    email = f"history-{secrets.token_hex(6)}@devilstore.test"
    password = secrets.token_urlsafe(18)
    response = client.post("/api/auth/register", json={"name": "Feature QA", "email": email, "password": password})
    assert response.status_code == 201, response.text
    credentials = {"Authorization": "Bearer " + response.json()["access_token"]}
    return credentials, response.json()["user"]["id"], email, password


@pytest.fixture
def product_options(client, operator):
    meta = client.get("/api/admin/metadata", headers=operator).json()
    code = secrets.token_hex(6)
    request = {
        "name": "QA Stock Jacket", "sku": "QA-R-" + code, "slug": "qa-restock-" + code,
        "description": "A test garment for inventory transitions.", "category_id": meta["categories"][0]["id"],
        "collection_id": meta["collections"][0]["id"], "audience": "unisex", "price": 1000,
        "images": ["/images/product-4.webp"], "variants": [
            {"sku": f"QA-R-{code}-{i}", "size_id": size["id"], "color_id": meta["colors"][0]["id"], "stock": 0}
            for i, size in enumerate(meta["sizes"][:2])
        ],
    }
    created = client.post("/api/admin/products", headers=operator, json=request)
    assert created.status_code == 200, created.text
    product_id = created.json()["id"]
    product = client.get(f"/api/products/{request['slug']}").json()
    yield product, request
    assert client.delete(f"/api/admin/products/{product_id}", headers=operator).status_code == 200


def test_publication_order_association_and_editor_workflow(client, operator, customer):
    assert client.get("/api/admin/lookbooks").status_code == 401
    assert client.get("/api/admin/lookbooks", headers=customer[0]).status_code == 403
    products = client.get("/api/products?limit=2").json()["items"]
    ids = [product["id"] for product in products]
    slug = "qa-look-" + secrets.token_hex(5)
    data = {"slug": slug, "title": "QA Editorial Look", "description": "A layered outfit from the existing catalogue.",
            "cover": "/images/hero.webp", "display_order": 1, "product_ids": ids, "published": False}
    assert client.post("/api/admin/lookbooks", headers=operator, json={**data, "product_ids": [999_999_999]}).status_code == 422
    created = client.post("/api/admin/lookbooks", headers=operator, json=data)
    assert created.status_code == 201, created.text
    reference = f"/api/admin/lookbooks/{created.json()['id']}"
    try:
        assert client.get(f"/api/lookbooks/{slug}").status_code == 404
        assert slug not in [look["slug"] for look in client.get("/api/lookbooks").json()]
        assert client.post("/api/admin/lookbooks", headers=operator, json=data).status_code == 409
        changed = {**data, "published": True, "title": "Edited Editorial Look", "product_ids": ids[::-1]}
        assert client.put(reference, headers=operator, json=changed).status_code == 200
        entry = client.get(f"/api/lookbooks/{slug}").json()
        assert entry["title"] == "Edited Editorial Look"
        assert [product["id"] for product in entry["products"]] == ids[::-1]
        assert client.get("/api/lookbooks").json()[0]["slug"] == slug
        assert f"/lookbook/{slug}" in client.get("/sitemap.xml").text
        assert client.put(reference, headers=operator, json={**changed, "published": False}).status_code == 200
        assert client.get(f"/api/lookbooks/{slug}").status_code == 404
    finally:
        assert client.delete(reference, headers=operator).status_code == 204
    assert client.get(reference, headers=operator).status_code == 404


def test_history_merge_cross_device_order_and_cap(client, customer, product_options, operator):
    headers, user_id, email, password = customer
    archived, _ = product_options
    path = "/api/account/recently-viewed"
    catalogue = client.get("/api/products?limit=24").json()["items"]
    ids = [product["id"] for product in catalogue if product["id"] != archived["id"]][:14]
    base = datetime.now(timezone.utc) - timedelta(minutes=10)

    def record(product_id, position):
        return {"product_id": product_id, "viewed_at": (base+timedelta(seconds=position)).isoformat()}

    def merge(views):
        response = client.post(path, json={"views": views}, headers=headers)
        assert response.status_code == 200, response.text
        return [entry["product_id"] for entry in response.json()]

    assert client.get(path).status_code == 401
    assert client.get(path, headers=headers).json() == []
    assert merge([record(x, i) for i,x in enumerate(ids[:12])]) == ids[:12][::-1]
    assert merge([record(ids[0], 1),record(ids[12], 13),record(ids[13], 14),record(ids[3], 15),
                  record(999_999_999, 16)])[:3] == [ids[3], ids[13], ids[12]]
    with database() as db:
        history = db.scalars(select(Recent).where(Recent.user_id == user_id)).all()
        assert len(history) == 12
    with TestClient(app) as other:
        second_device = login(other, email, password)
        assert other.get(path, headers=second_device).json()[0]["product_id"] == ids[3]
        assert other.get('/api/products/'+archived["slug"], headers=second_device).status_code == 200
        assert other.get(path, headers=second_device).json()[0]["product_id"] == archived["id"]
        client.delete(f"/api/admin/products/{archived['id']}", headers=operator)
        assert archived["id"] not in [entry["product_id"] for entry in other.get(path, headers=second_device).json()]
        assert archived["id"] not in merge([record(archived["id"], 17)])


def test_restock_transition_dedupe_permissions_and_manual_send(client, operator, customer, product_options, monkeypatch):
    product, _ = product_options
    variant, other = product["variants"]
    subscribe = f"/api/products/{product['id']}/variants/{variant['id']}/restock-subscriptions"
    other_subscribe = f"/api/products/{product['id']}/variants/{other['id']}/restock-subscriptions"
    admin_path = "/api/admin/restock-subscriptions"
    email = f"stock-{secrets.token_hex(6)}@example.com"
    monkeypatch.setattr(settings, "smtp_host", "")
    assert client.get(admin_path).status_code == 401
    assert client.get(admin_path, headers=customer[0]).status_code == 403
    assert client.post(subscribe, json={"email": "not-an-email"}).status_code == 422
    assert client.post(subscribe.replace("/variants/", "0/variants/"), json={"email": email}).status_code == 404
    for address in (email, email.upper()):
        result = client.post(subscribe, json={"email": address})
        assert result.status_code == 202 and result.json() == {"status": "subscribed"}
    assert client.post(other_subscribe, json={"email": customer[2]}, headers=customer[0]).status_code == 202
    with database() as db:
        account_entry = db.scalar(select(RestockSubscription).where(
            RestockSubscription.variant_id == other["id"], RestockSubscription.email == customer[2]))
        assert account_entry.user_id == customer[1]

    def rows(status):
        result = client.get(admin_path, headers=operator, params={"product_id": product["id"], "status": status})
        assert result.status_code == 200, result.text
        return result.json()

    def change(delta):
        return client.patch(f"/api/admin/inventory/{variant['id']}", headers=operator,
                            json={"delta": delta, "reason": "QA restock transition"})

    pending = rows("pending")["items"]
    assert len(pending) == 2
    first = next(item for item in pending if item["email"] == email)
    assert client.post(f"{admin_path}/{first['id']}/mark-sent", headers=operator).status_code == 409
    assert change(0).status_code == 200 and not rows("queued")["items"]
    assert change(1).status_code == 200
    assert change(1).status_code == 200
    queued = rows("queued")
    assert not queued["smtp_configured"] and [item["email"] for item in queued["items"]] == [email]
    assert rows("pending")["items"][0]["email"] == customer[2]
    assert client.post(subscribe, json={"email": email}).status_code == 409
    assert stock_notifications.deliver_restock_batch() == 0
    sent_path = f"{admin_path}/{first['id']}/mark-sent"
    assert client.post(sent_path, headers=customer[0]).status_code == 403
    first_mark = client.post(sent_path, headers=operator)
    assert first_mark.status_code == 200
    assert client.post(sent_path, headers=operator).json() == first_mark.json()
    assert rows("sent")["items"][0]["delivery_method"] == "manual"
    assert change(-2).status_code == 200
    assert client.post(subscribe, json={"email": email}).status_code == 202
    assert len(rows("pending")["items"]) == 2


def test_restock_product_editor_and_smtp_retry(client, operator, product_options, monkeypatch):
    product, edit = product_options
    variant = product["variants"][0]
    path = f"/api/products/{product['id']}/variants/{variant['id']}/restock-subscriptions"
    email = f"smtp-{secrets.token_hex(6)}@example.com"
    assert client.post(path, json={"email": email}).status_code == 202
    for option in edit["variants"]:
        if option["sku"] == variant["sku"]:
            option["stock"] = 2
    saved = client.put(f"/api/admin/products/{product['id']}", headers=operator, json=edit)
    assert saved.status_code == 200, saved.text
    monkeypatch.setattr(settings, "smtp_host", "mail.example.com")
    monkeypatch.setattr(settings, "smtp_from", "store@example.com")
    inbox = []

    class MailRelay:
        def __init__(self, host, port, timeout):
            assert host == "mail.example.com" and timeout == 10
        def __enter__(self):
            return self
        def __exit__(self, *exc):
            pass
        def starttls(self, *, context):
            assert context.check_hostname
        def login(self, username, password):
            pass
        def send_message(self, message):
            if not inbox:
                inbox.append("retry")
                raise smtplib.SMTPServerDisconnected("test disconnect")
            inbox.append(message)
        def close(self):
            pass

    monkeypatch.setattr(stock_notifications.smtplib, "SMTP", MailRelay)
    assert stock_notifications.deliver_restock_batch() == 0
    with database() as db:
        item = db.scalar(select(RestockSubscription).where(RestockSubscription.email == email))
        assert item.sent_at is None and item.attempts == 1 and item.next_attempt_at is not None
        item.next_attempt_at = None
    assert stock_notifications.deliver_restock_batch() == 1
    assert stock_notifications.deliver_restock_batch() == 0
    assert inbox[1]["To"] == email
    assert f"?variant={variant['id']}" in inbox[1].get_content()
    with database() as db:
        item = db.scalar(select(RestockSubscription).where(RestockSubscription.email == email))
        assert item.sent_at is not None and item.delivery_method == "smtp" and item.attempts == 2

