from sqlalchemy import Boolean, CheckConstraint, Computed, DateTime, ForeignKey, Index, Integer, JSON, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.mysql import DATETIME
from sqlalchemy.orm import mapped_column

from .db import Base, utcnow


class Role(Base):
    __tablename__ = "roles"
    id = mapped_column(Integer, primary_key=True)
    name = mapped_column(String(40), nullable=False, unique=True)


class User(Base):
    __tablename__ = "users"
    id = mapped_column(Integer, primary_key=True)
    email = mapped_column(String(254), nullable=False, unique=True)
    name = mapped_column(String(120), nullable=False)
    password_hash = mapped_column(String(255), nullable=False)
    role_id = mapped_column(Integer, ForeignKey("roles.id", ondelete="RESTRICT"), nullable=False, index=True)
    active = mapped_column(Boolean, nullable=False, default=True)
    created_at = mapped_column(DateTime, nullable=False, default=utcnow, index=True)


class Address(Base):
    __tablename__ = "addresses"
    id = mapped_column(Integer, primary_key=True)
    user_id = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True)
    name = mapped_column(String(120), nullable=False)
    phone = mapped_column(String(16), nullable=False)
    line1 = mapped_column(String(180), nullable=False)
    line2 = mapped_column(String(180), nullable=False)
    city = mapped_column(String(100), nullable=False)
    state = mapped_column(String(100), nullable=False)
    pin = mapped_column(String(6), nullable=False)
    gst = mapped_column(String(15), nullable=False)


class Category(Base):
    __tablename__ = "categories"
    id = mapped_column(Integer, primary_key=True)
    name = mapped_column(String(90), nullable=False)
    slug = mapped_column(String(100), nullable=False, unique=True)
    image = mapped_column(String(500), nullable=False)
    description = mapped_column(Text, nullable=False)


class Collection(Base):
    __tablename__ = "collections"
    id = mapped_column(Integer, primary_key=True)
    name = mapped_column(String(90), nullable=False)
    slug = mapped_column(String(100), nullable=False, unique=True)
    image = mapped_column(String(500), nullable=False)
    description = mapped_column(Text, nullable=False)


class Product(Base):
    __tablename__ = "products"
    id = mapped_column(Integer, primary_key=True)
    sku = mapped_column(String(60), nullable=False, unique=True)
    name = mapped_column(String(150), nullable=False)
    slug = mapped_column(String(160), nullable=False, unique=True)
    description = mapped_column(Text, nullable=False)
    category_id = mapped_column(Integer, ForeignKey("categories.id", ondelete="RESTRICT"), nullable=False, index=True)
    collection_id = mapped_column(Integer, ForeignKey("collections.id", ondelete="RESTRICT"), nullable=False, index=True)
    audience = mapped_column(String(20), nullable=False)
    price = mapped_column(Numeric(12, 2), nullable=False)
    sale_price = mapped_column(Numeric(12, 2), nullable=True)
    material = mapped_column(String(180), nullable=False)
    care = mapped_column(String(250), nullable=False)
    weight = mapped_column(Integer, nullable=False)
    tags = mapped_column(JSON, nullable=False)
    featured = mapped_column(Boolean, nullable=False, default=False)
    bestseller = mapped_column(Boolean, nullable=False, default=False)
    is_new = mapped_column(Boolean, nullable=False, default=False)
    active = mapped_column(Boolean, nullable=False, default=True)
    seo_title = mapped_column(String(160), nullable=False)
    seo_description = mapped_column(String(300), nullable=False)
    created_at = mapped_column(DateTime, nullable=False, default=utcnow, index=True)


class ProductImage(Base):
    __tablename__ = "product_images"
    id = mapped_column(Integer, primary_key=True)
    product_id = mapped_column(Integer, ForeignKey("products.id", ondelete="RESTRICT"), nullable=False, index=True)
    url = mapped_column(String(500), nullable=False)
    alt = mapped_column(String(180), nullable=False)
    position = mapped_column(Integer, nullable=False)


class Size(Base):
    __tablename__ = "sizes"
    id = mapped_column(Integer, primary_key=True)
    name = mapped_column(String(30), nullable=False, unique=True)


class Color(Base):
    __tablename__ = "colors"
    id = mapped_column(Integer, primary_key=True)
    name = mapped_column(String(40), nullable=False, unique=True)
    hex = mapped_column(String(7), nullable=False)


class Variant(Base):
    __tablename__ = "product_variants"
    id = mapped_column(Integer, primary_key=True)
    __table_args__ = (UniqueConstraint("product_id", "size_id", "color_id", name="uq_product_variants_pair"),)
    product_id = mapped_column(Integer, ForeignKey("products.id", ondelete="RESTRICT"), nullable=False, index=True)
    size_id = mapped_column(Integer, ForeignKey("sizes.id", ondelete="RESTRICT"), nullable=False, index=True)
    color_id = mapped_column(Integer, ForeignKey("colors.id", ondelete="RESTRICT"), nullable=False, index=True)
    sku = mapped_column(String(70), nullable=False, unique=True)
    active = mapped_column(Boolean, nullable=False, default=True)


class Inventory(Base):
    __tablename__ = "inventory"
    id = mapped_column(Integer, primary_key=True)
    __table_args__ = (CheckConstraint("stock >= 0", name="ck_inventory_stock"),)
    variant_id = mapped_column(Integer, ForeignKey("product_variants.id", ondelete="RESTRICT"), nullable=False, unique=True)
    stock = mapped_column(Integer, nullable=False)


class InventoryTransaction(Base):
    __tablename__ = "inventory_transactions"
    id = mapped_column(Integer, primary_key=True)
    variant_id = mapped_column(Integer, ForeignKey("product_variants.id", ondelete="RESTRICT"), nullable=False, index=True)
    delta = mapped_column(Integer, nullable=False)
    reason = mapped_column(String(120), nullable=False)
    created_at = mapped_column(DateTime, nullable=False, default=utcnow, index=True)


class Cart(Base):
    __tablename__ = "carts"
    id = mapped_column(Integer, primary_key=True)
    user_id = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, unique=True)


class CartItem(Base):
    __tablename__ = "cart_items"
    id = mapped_column(Integer, primary_key=True)
    __table_args__ = (UniqueConstraint("cart_id", "variant_id", name="uq_cart_items_pair"),)
    cart_id = mapped_column(Integer, ForeignKey("carts.id", ondelete="RESTRICT"), nullable=False, index=True)
    variant_id = mapped_column(Integer, ForeignKey("product_variants.id", ondelete="RESTRICT"), nullable=False, index=True)
    quantity = mapped_column(Integer, nullable=False)


class Wishlist(Base):
    __tablename__ = "wishlists"
    id = mapped_column(Integer, primary_key=True)
    user_id = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, unique=True)


class WishlistItem(Base):
    __tablename__ = "wishlist_items"
    id = mapped_column(Integer, primary_key=True)
    __table_args__ = (UniqueConstraint("wishlist_id", "product_id", name="uq_wishlist_items_pair"),)
    wishlist_id = mapped_column(Integer, ForeignKey("wishlists.id", ondelete="RESTRICT"), nullable=False, index=True)
    product_id = mapped_column(Integer, ForeignKey("products.id", ondelete="RESTRICT"), nullable=False, index=True)


class Order(Base):
    __tablename__ = "orders"
    __table_args__ = (Index("ix_orders_pending_created", "status", "created_at", "id"),)
    id = mapped_column(Integer, primary_key=True)
    request_key = mapped_column(String(36), nullable=True, unique=True)
    request_fingerprint = mapped_column(String(64), nullable=True)
    reference = mapped_column(String(40), nullable=False, unique=True)
    user_id = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True, index=True)
    email = mapped_column(String(254), nullable=False)
    address = mapped_column(JSON, nullable=False)
    status = mapped_column(String(40), nullable=False)
    delivery = mapped_column(String(30), nullable=False)
    subtotal = mapped_column(Numeric(12, 2), nullable=False)
    discount = mapped_column(Numeric(12, 2), nullable=False)
    shipping = mapped_column(Numeric(12, 2), nullable=False)
    tax = mapped_column(Numeric(12, 2), nullable=False)
    total = mapped_column(Numeric(12, 2), nullable=False)
    coupon_id = mapped_column(Integer, ForeignKey("coupons.id", ondelete="RESTRICT"), nullable=True, index=True)
    created_at = mapped_column(DateTime, nullable=False, default=utcnow, index=True)
    stock_released = mapped_column(Boolean, nullable=False, default=False)


class OrderItem(Base):
    __tablename__ = "order_items"
    id = mapped_column(Integer, primary_key=True)
    order_id = mapped_column(Integer, ForeignKey("orders.id", ondelete="RESTRICT"), nullable=False, index=True)
    variant_id = mapped_column(Integer, ForeignKey("product_variants.id", ondelete="RESTRICT"), nullable=False, index=True)
    name = mapped_column(String(150), nullable=False)
    sku = mapped_column(String(70), nullable=False)
    size = mapped_column(String(30), nullable=False)
    color = mapped_column(String(40), nullable=False)
    price = mapped_column(Numeric(12, 2), nullable=False)
    quantity = mapped_column(Integer, nullable=False)


class Payment(Base):
    __tablename__ = "payments"
    id = mapped_column(Integer, primary_key=True)
    order_id = mapped_column(Integer, ForeignKey("orders.id", ondelete="RESTRICT"), nullable=False, unique=True)
    method = mapped_column(String(30), nullable=False)
    status = mapped_column(String(40), nullable=False)
    provider_order = mapped_column(String(120), nullable=True, unique=True)
    provider_payment = mapped_column(String(120), nullable=True, unique=True)
    provider_refund = mapped_column(String(120), nullable=True)
    reconcile_after = mapped_column(DateTime, nullable=True)
    created_at = mapped_column(DateTime, nullable=False, default=utcnow, index=True)


class PaymentEvent(Base):
    __tablename__ = "payment_events"
    event_id = mapped_column(String(120), primary_key=True)
    payment_id = mapped_column(ForeignKey("payments.id", ondelete="RESTRICT"), nullable=False, index=True)
    received_at = mapped_column(DateTime, nullable=False, default=utcnow)


class Coupon(Base):
    __tablename__ = "coupons"
    id = mapped_column(Integer, primary_key=True)
    code = mapped_column(String(40), nullable=False, unique=True)
    kind = mapped_column(String(20), nullable=False)
    value = mapped_column(Numeric(12, 2), nullable=False)
    minimum = mapped_column(Numeric(12, 2), nullable=False)
    usage_limit = mapped_column(Integer, nullable=False)
    expires_at = mapped_column(DateTime, nullable=True)
    active = mapped_column(Boolean, nullable=False, default=True)


class CouponUsage(Base):
    __tablename__ = "coupon_usages"
    id = mapped_column(Integer, primary_key=True)
    coupon_id = mapped_column(Integer, ForeignKey("coupons.id", ondelete="RESTRICT"), nullable=False, index=True)
    order_id = mapped_column(Integer, ForeignKey("orders.id", ondelete="RESTRICT"), nullable=False, unique=True)
    email = mapped_column(String(254), nullable=False)
    created_at = mapped_column(DateTime, nullable=False, default=utcnow, index=True)


class Review(Base):
    __tablename__ = "reviews"
    id = mapped_column(Integer, primary_key=True)
    __table_args__ = (UniqueConstraint("product_id", "user_id", name="uq_reviews_pair"), CheckConstraint("rating BETWEEN 1 AND 5", name="ck_review_rating"),)
    product_id = mapped_column(Integer, ForeignKey("products.id", ondelete="RESTRICT"), nullable=False, index=True)
    user_id = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True)
    rating = mapped_column(Integer, nullable=False)
    body = mapped_column(Text, nullable=False)
    approved = mapped_column(Boolean, nullable=False, default=False)
    created_at = mapped_column(DateTime, nullable=False, default=utcnow, index=True)


class Subscriber(Base):
    __tablename__ = "newsletter_subscribers"
    id = mapped_column(Integer, primary_key=True)
    email = mapped_column(String(254), nullable=False, unique=True)
    created_at = mapped_column(DateTime, nullable=False, default=utcnow, index=True)


class Banner(Base):
    __tablename__ = "banners"
    id = mapped_column(Integer, primary_key=True)
    placement = mapped_column(String(50), nullable=False, unique=True)
    eyebrow = mapped_column(String(120), nullable=False)
    title = mapped_column(String(160), nullable=False)
    subtitle = mapped_column(String(260), nullable=False)
    image = mapped_column(String(500), nullable=False)
    link = mapped_column(String(200), nullable=False)
    active = mapped_column(Boolean, nullable=False, default=True)


class StoreSetting(Base):
    __tablename__ = "store_settings"
    id = mapped_column(Integer, primary_key=True)
    key = mapped_column(String(80), nullable=False, unique=True)
    value = mapped_column(JSON, nullable=False)


class PasswordReset(Base):
    __tablename__ = "password_reset_tokens"
    id = mapped_column(Integer, primary_key=True)
    user_id = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True)
    digest = mapped_column(String(64), nullable=False, unique=True)
    expires_at = mapped_column(DateTime, nullable=False)
    used = mapped_column(Boolean, nullable=False, default=False)


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"
    id = mapped_column(Integer, primary_key=True)
    user_id = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True)
    digest = mapped_column(String(64), nullable=False, unique=True)
    expires_at = mapped_column(DateTime, nullable=False)
    revoked = mapped_column(Boolean, nullable=False, default=False)


class Recent(Base):
    __tablename__ = "recently_viewed_products"
    id = mapped_column(Integer, primary_key=True)
    __table_args__ = (UniqueConstraint("user_id", "product_id", name="uq_recently_viewed_products_pair"),)
    user_id = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True)
    product_id = mapped_column(Integer, ForeignKey("products.id", ondelete="RESTRICT"), nullable=False, index=True)
    created_at = mapped_column(DATETIME(fsp=6), nullable=False, default=utcnow, index=True)


class Lookbook(Base):
    __tablename__ = "lookbooks"
    __table_args__ = (Index("ix_lookbooks_public_order", "published", "display_order", "id"),)
    id = mapped_column(Integer, primary_key=True)
    slug = mapped_column(String(120), nullable=False, unique=True)
    title = mapped_column(String(120), nullable=False)
    description = mapped_column(Text, nullable=False)
    cover = mapped_column(String(500), nullable=False)
    published = mapped_column(Boolean, nullable=False, default=False)
    display_order = mapped_column(Integer, nullable=False, default=0)
    created_at = mapped_column(DateTime, nullable=False, default=utcnow)


class LookbookProduct(Base):
    __tablename__ = "lookbook_products"
    __table_args__ = (Index("ix_lookbook_products_order", "lookbook_id", "position"),)
    lookbook_id = mapped_column(ForeignKey("lookbooks.id", ondelete="CASCADE"), primary_key=True)
    product_id = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), primary_key=True, index=True)
    position = mapped_column(Integer, nullable=False)


class RestockSubscription(Base):
    __tablename__ = "restock_subscriptions"
    __table_args__ = (
        UniqueConstraint("variant_id", "email", "active_slot", name="uq_restock_active_variant_email"),
        Index("ix_restock_delivery", "sent_at", "queued_at", "next_attempt_at"),
    )
    id = mapped_column(Integer, primary_key=True)
    user_id = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    email = mapped_column(String(254), nullable=False)
    product_id = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True)
    variant_id = mapped_column(ForeignKey("product_variants.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = mapped_column(DateTime, nullable=False, default=utcnow)
    queued_at = mapped_column(DateTime, nullable=True)
    sent_at = mapped_column(DateTime, nullable=True)
    delivery_method = mapped_column(String(12), nullable=True)
    next_attempt_at = mapped_column(DateTime, nullable=True)
    attempts = mapped_column(Integer, nullable=False, default=0)
    active_slot = mapped_column(Integer, Computed("CASE WHEN sent_at IS NULL THEN 1 ELSE NULL END"), nullable=True)


class Activity(Base):
    __tablename__ = "admin_activity_logs"
    id = mapped_column(Integer, primary_key=True)
    user_id = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True)
    action = mapped_column(String(60), nullable=False)
    resource = mapped_column(String(60), nullable=False)
    target = mapped_column(String(60), nullable=False)
    created_at = mapped_column(DateTime, nullable=False, default=utcnow, index=True)


class Contact(Base):
    __tablename__ = "contact_messages"
    id = mapped_column(Integer, primary_key=True)
    name = mapped_column(String(120), nullable=False)
    email = mapped_column(String(254), nullable=False)
    message = mapped_column(Text, nullable=False)
    created_at = mapped_column(DateTime, nullable=False, default=utcnow, index=True)
