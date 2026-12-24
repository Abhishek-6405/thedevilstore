import io
import re
import secrets
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from .auth import admin
from .catalog import catalog_meta, row, serialize_products, store_config
from .db import ROOT, db_session, settings, utcnow
from .models import (Activity, Banner, Category, Collection, Color, Contact, Coupon, Inventory, InventoryTransaction, Order, OrderItem,
                     Payment, Product, ProductImage, Review, Role, Size, StoreSetting, Subscriber, User, Variant)
from .orders import expire_orders, fulfil_cart, order_data, provider, release_stock
from .stock_notifications import queue_restock

router=APIRouter(prefix="/admin",dependencies=[Depends(admin)],tags=["administration"])
uploads=ROOT/"backend"/"uploads"
if not settings.vercel:
    uploads.mkdir(exist_ok=True)


def log(db,user,action,resource,target):
    db.add(Activity(user_id=user.id,action=action,resource=resource,target=str(target)))


def commit(db):
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409,"This value already exists or is referenced by another record.")


def image_url(value):
    if not re.fullmatch(r"(?:/images/|/uploads/)[A-Za-z0-9._/-]+",value) and not re.fullmatch(r"https://res\.cloudinary\.com/[A-Za-z0-9._/-]+",value):
        raise HTTPException(422,"Upload an image or use a valid store image URL.")
    return value


class TextEntry(BaseModel):
    name:str=Field(min_length=2,max_length=90)
    slug:str=Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$",max_length=100)
    description:str=Field("",max_length=4000)
    image:str=Field("/images/fallback.webp",max_length=500)


class Campaign(BaseModel):
    placement:Literal["hero","editorial","featured"]
    eyebrow:str=Field("",max_length=120)
    title:str=Field(min_length=2,max_length=160)
    subtitle:str=Field("",max_length=260)
    image:str=Field(max_length=500)
    link:str=Field(pattern=r"^/(?:[a-zA-Z0-9_.-][a-zA-Z0-9/_.-]*)?$",max_length=200)
    active:bool=True


class SizeData(BaseModel):
    name:str=Field(min_length=1,max_length=30)


class ColorData(BaseModel):
    name:str=Field(min_length=2,max_length=40)
    hex:str=Field(pattern=r"^#[0-9a-fA-F]{6}$")


class CouponData(BaseModel):
    code:str=Field(pattern=r"^[A-Z0-9_-]{3,40}$")
    kind:Literal["percent","fixed"]
    value:Decimal=Field(gt=0,le=999999,decimal_places=2)
    minimum:Decimal=Field(ge=0,le=999999,decimal_places=2)
    usage_limit:int=Field(0,ge=0)
    expires_at:datetime|None=None
    active:bool=True


class ProductVariant(BaseModel):
    sku:str=Field(min_length=1,max_length=70)
    size_id:int=Field(gt=0)
    color_id:int=Field(gt=0)
    stock:int=Field(ge=0,le=100000)


class ProductData(BaseModel):
    name:str=Field(min_length=2,max_length=150)
    sku:str=Field(min_length=1,max_length=60)
    slug:str=Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$",max_length=160)
    description:str=Field(min_length=5,max_length=10000)
    category_id:int=Field(gt=0)
    collection_id:int=Field(gt=0)
    audience:Literal["men","women","unisex"]
    price:Decimal=Field(gt=0,le=999999,decimal_places=2)
    sale_price:Decimal|None=Field(None,gt=0,le=999999,decimal_places=2)
    material:str=Field("",max_length=180)
    care:str=Field("",max_length=250)
    weight:int=Field(0,ge=0,le=30000)
    tags:list[str]=Field(default_factory=list,max_length=30)
    featured:bool=False
    bestseller:bool=False
    is_new:bool=False
    active:bool=True
    seo_title:str=Field("",max_length=160)
    seo_description:str=Field("",max_length=300)
    images:list[str]=Field(min_length=1,max_length=12)
    variants:list[ProductVariant]=Field(min_length=1,max_length=125)


@router.get("/metrics")
def metrics(start:datetime|None=None,end:datetime|None=None,db=Depends(db_session)):
    start=start or utcnow()-timedelta(days=30)
    end=end or utcnow()
    scope=(Order.created_at>=start,Order.created_at<=end)
    paid=(Payment.status=="paid")
    revenue,paid_orders=db.execute(select(func.coalesce(func.sum(Order.total),0),func.count(Order.id)).join(Payment,Payment.order_id==Order.id).where(paid,*scope)).one()
    daily=[dict(date=str(date),value=amount) for date,amount in db.execute(select(func.date(Order.created_at),func.sum(Order.total))
        .join(Payment,Payment.order_id==Order.id).where(paid,*scope).group_by(func.date(Order.created_at)).order_by(func.date(Order.created_at)))]
    best=[dict(name=name,quantity=quantity) for name,quantity in db.execute(select(OrderItem.name,func.sum(OrderItem.quantity).label("units"))
        .join(Order,Order.id==OrderItem.order_id).where(Order.status.in_(["confirmed","processing","shipped","delivered"]),*scope)
        .group_by(OrderItem.name).order_by(func.sum(OrderItem.quantity).desc()).limit(8))]
    return dict(revenue=revenue, orders=db.scalar(select(func.count()).select_from(Order).where(*scope)),customers=db.scalar(select(func.count()).select_from(User).join(Role,Role.id==User.role_id).where(Role.name=="customer")),
        products=db.scalar(select(func.count()).select_from(Product).where(Product.active.is_(True))),
        aov=revenue/paid_orders if paid_orders else 0,
        pending=db.scalar(select(func.count()).select_from(Order).where(Order.status.in_(["confirmed","awaiting_payment","processing"]))),
        low_stock=db.scalar(select(func.count()).select_from(Inventory).join(Variant,Variant.id==Inventory.variant_id).join(Product,Product.id==Variant.product_id).where(Product.active.is_(True),Variant.active.is_(True),Inventory.stock<5)),
        new_customers=db.scalar(select(func.count()).select_from(User).join(Role,Role.id==User.role_id).where(Role.name=="customer",User.created_at>=start,User.created_at<=end)),
        daily=daily,best=best,recent=[order_data(db,o) for o in db.scalars(select(Order).where(*scope).order_by(Order.id.desc()).limit(6))])


@router.get("/metadata")
def metadata(db=Depends(db_session)):
    return catalog_meta(db)


@router.get("/products")
def admin_products(q:str="",db=Depends(db_session)):
    query=select(Product).order_by(Product.id.desc()).limit(250)
    if q:
        query=query.where(Product.name.icontains(q,autoescape=True))
    return [row(p,"id name slug sku price sale_price audience active") for p in db.scalars(query)]


@router.get("/products/{identifier}")
def get_product(identifier:int,db=Depends(db_session)):
    p=db.get(Product,identifier)
    if not p:
        raise HTTPException(404,"Product not found.")
    return dict(**serialize_products(db,[p])[0],active=p.active)


@router.post("/products")
@router.put("/products/{identifier}")
def save_product(payload:ProductData,identifier:int|None=None,db=Depends(db_session),user=Depends(admin)):
    if payload.sale_price and payload.sale_price>=payload.price:
        raise HTTPException(422,"Sale price must be lower than regular price.")
    pairs={(v.size_id,v.color_id) for v in payload.variants}
    if len(pairs)!=len(payload.variants):
        raise HTTPException(422,"Each size and colour combination must be unique.")
    for source in payload.images:
        image_url(source)
    values=payload.model_dump(exclude={"images","variants"})
    if identifier is not None:
        product=db.scalar(select(Product).where(Product.id==identifier).with_for_update())
        if not product: raise HTTPException(404,"Product not found.")
        for key,value in values.items():
            setattr(product,key,value)
    else:
        product=Product(**values)
        db.add(product)
    try:
        db.flush()
        db.execute(delete(ProductImage).where(ProductImage.product_id==product.id))
        db.add_all([ProductImage(product_id=product.id,url=url,alt=product.name,position=i) for i,url in enumerate(payload.images)])
        existing={(v.size_id,v.color_id):v for v in db.scalars(select(Variant).where(Variant.product_id==product.id))}
        for pair,variant in existing.items():
            if pair not in pairs:
                variant.active=False
        for values in payload.variants:
            key=(values.size_id,values.color_id)
            variant=existing.get(key)
            if not variant:
                variant=Variant(product_id=product.id,size_id=key[0],color_id=key[1],sku=values.sku)
                db.add(variant)
                db.flush()
                db.add(Inventory(variant_id=variant.id,stock=values.stock))
                delta=values.stock
            else:
                variant.sku,variant.active=values.sku,True
                inventory=db.scalar(select(Inventory).where(Inventory.variant_id==variant.id).with_for_update())
                previous_stock=inventory.stock
                delta=values.stock-previous_stock
                inventory.stock=values.stock
                queue_restock(db, inventory, previous_stock, product.active)
            if delta:
                db.add(InventoryTransaction(variant_id=variant.id,delta=delta,reason="Product management"))
        log(db,user,"save","product",product.id)
        commit(db)
    except IntegrityError:
        db.rollback()
        raise HTTPException(409,"Product or variant SKU already exists, or a catalogue assignment is invalid.")
    return {"id":product.id}


@router.delete("/products/{identifier}")
def archive_product(identifier:int,db=Depends(db_session),user=Depends(admin)):
    product=db.get(Product,identifier)
    if not product:
        raise HTTPException(404,"Product not found.")
    product.active=False
    log(db,user,"archive","product",identifier)
    commit(db)
    return {"ok":True}


RESOURCES={
    "categories":(Category,TextEntry,"id name slug description image"),
    "collections":(Collection,TextEntry,"id name slug description image"),
    "sizes":(Size,SizeData,"id name"),
    "colors":(Color,ColorData,"id name hex"),
    "coupons":(Coupon,CouponData,"id code kind value minimum usage_limit expires_at active"),
    "banners":(Banner,Campaign,"id placement eyebrow title subtitle image link active"),
}


@router.get("/resources/{resource}")
def list_resource(resource:str,db=Depends(db_session)):
    if resource not in RESOURCES:
        raise HTTPException(404,"Resource not found.")
    model,_,fields=RESOURCES[resource]
    return [row(value,fields) for value in db.scalars(select(model).order_by(model.id.desc()).limit(250))]


@router.post("/resources/{resource}")
@router.put("/resources/{resource}/{identifier}")
def save_resource(resource:str,payload:dict,identifier:int|None=None,db=Depends(db_session),user=Depends(admin)):
    if resource not in RESOURCES:
        raise HTTPException(404,"Resource not found.")
    model,schema,fields=RESOURCES[resource]
    try:
        values=schema.model_validate(payload).model_dump()
    except ValidationError as exc:
        raise HTTPException(422,exc.errors(include_context=False,include_input=False))
    if "image" in values:
        image_url(values["image"])
    if resource=="coupons":
        if values["kind"]=="percent" and values["value"]>100:
            raise HTTPException(422,"Percentage cannot exceed 100.")
        if values["expires_at"] and values["expires_at"].tzinfo:
            from datetime import timezone
            values["expires_at"]=values["expires_at"].astimezone(timezone.utc).replace(tzinfo=None)
    entry=db.get(model,identifier) if identifier else model(**values)
    if not entry:
        raise HTTPException(404,"Record not found.")
    if identifier:
        for key,value in values.items(): setattr(entry,key,value)
    else:
        db.add(entry)
    log(db,user,"save",resource,identifier or values.get("name",values.get("code",values.get("placement"))))
    commit(db)
    return row(entry,fields)


@router.delete("/resources/{resource}/{identifier}")
def delete_resource(resource:str,identifier:int,db=Depends(db_session),user=Depends(admin)):
    if resource not in RESOURCES:
        raise HTTPException(404,"Resource not found.")
    model=RESOURCES[resource][0]
    entry=db.get(model,identifier)
    if not entry:
        raise HTTPException(404,"Record not found.")
    if resource in ("coupons","banners"):
        entry.active=False
    else:
        db.delete(entry)
    log(db,user,"remove",resource,identifier)
    commit(db)
    return {"ok":True}


@router.get("/inventory")
def inventory(db=Depends(db_session)):
    return [dict(variant_id=v.id,sku=v.sku,product=p.name,stock=i.stock) for i,v,p in db.execute(select(Inventory,Variant,Product)
        .join(Variant,Variant.id==Inventory.variant_id).join(Product,Product.id==Variant.product_id).where(Variant.active.is_(True),Product.active.is_(True)).order_by(Inventory.stock).limit(1000))]


class StockChange(BaseModel):
    delta:int=Field(ge=-100000,le=100000)
    reason:str=Field(min_length=3,max_length=120)


@router.patch("/inventory/{variant_id}")
def adjust_stock(variant_id:int,payload:StockChange,db=Depends(db_session),user=Depends(admin)):
    stock=db.scalar(select(Inventory).where(Inventory.variant_id==variant_id).with_for_update())
    if not stock:
        raise HTTPException(404,"Variant not found.")
    if stock.stock+payload.delta<0:
        raise HTTPException(422,"Stock cannot become negative.")
    previous_stock=stock.stock
    stock.stock+=payload.delta
    if previous_stock == 0 and stock.stock > 0:
        variant=db.get(Variant, variant_id)
        queue_restock(db, stock, previous_stock, variant.active and db.get(Product, variant.product_id).active)
    db.add(InventoryTransaction(variant_id=variant_id,delta=payload.delta,reason=payload.reason))
    log(db,user,"adjust","inventory",variant_id)
    commit(db)
    return {"stock":stock.stock}


@router.get("/inventory/{variant_id}/history")
def stock_history(variant_id:int,db=Depends(db_session)):
    return [row(item,"delta reason created_at") for item in db.scalars(select(InventoryTransaction).where(InventoryTransaction.variant_id==variant_id).order_by(InventoryTransaction.id.desc()).limit(100))]


@router.get("/orders")
def admin_orders(q:str="",status:str="",db=Depends(db_session)):
    from sqlalchemy import or_
    query=select(Order).order_by(Order.id.desc()).limit(200)
    if q: query=query.where(or_(Order.reference.icontains(q,autoescape=True),Order.email.icontains(q,autoescape=True)))
    if status: query=query.where(Order.status==status)
    return [order_data(db,o) for o in db.scalars(query)]


class Status(BaseModel):
    status:Literal["processing","shipped","delivered","cancelled","refunded"]


@router.post("/orders/reconcile")
def reconcile(db=Depends(db_session),user=Depends(admin)):
    if not settings.online_payments:
        raise HTTPException(422,"Razorpay is not configured.")
    retry_count=expire_orders(db)
    log(db,user,"reconcile","order","pending online")
    commit(db)
    return {"ok":True,"deferred":retry_count}


@router.patch("/orders/{reference}")
def set_order(reference:str,payload:Status,db=Depends(db_session),user=Depends(admin)):
    order=db.scalar(select(Order).where(Order.reference==reference).with_for_update())
    if not order:
        raise HTTPException(404,"Order not found.")
    payment=db.scalar(select(Payment).where(Payment.order_id==order.id))
    status=payload.status
    allowed={"confirmed":{"processing","cancelled","refunded"},"processing":{"shipped","cancelled","refunded"},"shipped":{"delivered"},"delivered":{"refunded"},"payment_review":{"refunded"}}
    if status not in allowed.get(order.status,set()):
        raise HTTPException(422,"This order cannot move to that status.")
    if payment.status in ("refund_pending","refund_failed") and status!="refunded":
        raise HTTPException(409,"Resolve the provider refund before changing fulfilment status.")
    if status=="cancelled":
        if payment.status=="paid":
            raise HTTPException(409,"Refund the captured payment to cancel this order.")
        release_stock(db,order,"Order cancelled")
        payment.status="cancelled"
    if status=="delivered" and payment.method=="cod":
        payment.status="paid"
    if status=="refunded":
        if payment.method!="razorpay" or payment.status not in ("paid","refund_pending","refund_failed") or not payment.provider_payment:
            raise HTTPException(422,"A captured Razorpay payment is required for this action.")
        if payment.provider_refund:
            refund=provider("GET",f"/refunds/{payment.provider_refund}")
        else:
            refund=provider("POST",f"/payments/{payment.provider_payment}/refund",{"amount":int(order.total*100),"receipt":order.reference})
        refund_id=refund.get("id")
        if (refund.get("payment_id")!=payment.provider_payment or refund.get("amount")!=int(order.total*100)
            or refund.get("currency")!="INR" or not isinstance(refund_id,str)
            or not re.fullmatch(r"rfnd_[A-Za-z0-9]{1,115}",refund_id)):
            raise HTTPException(502,"The provider refund did not match this order.")
        payment.provider_refund=refund_id
        if refund.get("status")!="processed":
            payment.status="refund_failed" if refund.get("status")=="failed" else "refund_pending"
            log(db,user,payment.status,"order",reference)
            commit(db)
            return order_data(db,order)
        payment.status="refunded"
        if order.status in ("confirmed","processing"):
            release_stock(db,order,"Provider refund confirmed")
    order.status=status
    log(db,user,status,"order",reference)
    commit(db)
    return order_data(db,order)


@router.get("/customers")
def customers(db=Depends(db_session)):
    return [row(u,"id email name active created_at") for u in db.scalars(select(User).join(Role,Role.id==User.role_id).where(Role.name=="customer").order_by(User.id.desc()).limit(250))]


class Active(BaseModel):
    active:bool


@router.get("/customers/{identifier}/orders")
def customer_orders(identifier:int,db=Depends(db_session)):
    return [order_data(db,o) for o in db.scalars(select(Order).where(Order.user_id==identifier).order_by(Order.id.desc()).limit(100))]


@router.patch("/customers/{identifier}")
def set_customer(identifier:int,payload:Active,db=Depends(db_session),user=Depends(admin)):
    customer=db.scalar(select(User).join(Role,Role.id==User.role_id).where(User.id==identifier,Role.name=="customer"))
    if not customer:
        raise HTTPException(404,"Customer not found.")
    from .models import RefreshToken
    customer.active=payload.active
    if not payload.active:
        for token in db.scalars(select(RefreshToken).where(RefreshToken.user_id==identifier)): token.revoked=True
    log(db,user,"set status","customer",identifier)
    commit(db)
    return {"ok":True}


@router.get("/reviews")
def reviews(db=Depends(db_session)):
    return [dict(**row(r,"id rating body approved created_at"),product=p.name,customer=u.name) for r,p,u in db.execute(select(Review,Product,User)
        .join(Product,Product.id==Review.product_id).join(User,User.id==Review.user_id).order_by(Review.id.desc()).limit(250))]


@router.patch("/reviews/{identifier}")
def moderate(identifier:int,payload:Active,db=Depends(db_session),user=Depends(admin)):
    review=db.get(Review,identifier)
    if not review:
        raise HTTPException(404,"Review not found.")
    review.approved=payload.active
    log(db,user,"moderate","review",identifier)
    commit(db)
    return {"ok":True}


@router.get("/subscribers")
def subscribers(db=Depends(db_session)):
    return [row(s,"email created_at") for s in db.scalars(select(Subscriber).order_by(Subscriber.id.desc()).limit(500))]


@router.get("/messages")
def messages(db=Depends(db_session)):
    return [row(s,"name email message created_at") for s in db.scalars(select(Contact).order_by(Contact.id.desc()).limit(250))]


class StoreConfig(BaseModel):
    name:str=Field(min_length=2,max_length=120)
    email:str=Field(pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$",max_length=254)
    free_shipping:float=Field(ge=0,le=100000)
    shipping:float=Field(ge=0,le=10000)
    express:float=Field(ge=0,le=10000)
    tax_percent:float=Field(ge=0,le=100)
    cod:bool=True
    announcements:list[str]=Field(max_length=8)
    social:dict[str,str]=Field(default_factory=dict,max_length=8)
    country:Literal["India"]="India"


def setting(db,key,value):
    record=db.scalar(select(StoreSetting).where(StoreSetting.key==key).with_for_update())
    if record: record.value=value
    else: db.add(StoreSetting(key=key,value=value))


@router.get("/settings")
def get_settings(db=Depends(db_session)):
    return store_config(db)


@router.put("/settings")
def update_settings(payload:StoreConfig,db=Depends(db_session),user=Depends(admin)):
    if any(not v.startswith("https://") for v in payload.social.values()) or any(len(v)>200 for v in payload.announcements):
        raise HTTPException(422,"Social links require HTTPS and announcements must be 200 characters or fewer.")
    setting(db,"store",payload.model_dump())
    log(db,user,"save","settings","store")
    commit(db)
    return store_config(db)


PAGES={"about","faq","size-guide","shipping","returns","privacy","terms"}


class PageData(BaseModel):
    title:str=Field(min_length=2,max_length=120)
    body:str=Field(min_length=10,max_length=16000)


@router.get("/content")
def content(db=Depends(db_session)):
    return {r.key.removeprefix("page:"):r.value for r in db.scalars(select(StoreSetting).where(StoreSetting.key.like("page:%")))}


@router.put("/content/{page}")
def edit_page(page:str,payload:PageData,db=Depends(db_session),user=Depends(admin)):
    if page not in PAGES:
        raise HTTPException(404,"Page not found.")
    setting(db,f"page:{page}",payload.model_dump())
    log(db,user,"save","content",page)
    commit(db)
    return payload


@router.post("/upload")
def upload(file:UploadFile=File(...),db=Depends(db_session),user=Depends(admin)):
    if settings.vercel and not settings.cloudinary_url:
        raise HTTPException(
            503, "Image uploads are unavailable until Cloudinary is configured. You can still use an existing store image URL."
        )
    raw=file.file.read(8*1024*1024+1)
    if len(raw)>8*1024*1024:
        raise HTTPException(413,"Images must be under 8 MB.")
    try:
        photo=Image.open(io.BytesIO(raw),formats=["JPEG","PNG","WEBP"])
        if photo.format not in {"JPEG","PNG","WEBP"} or photo.width*photo.height>25_000_000:
            raise ValueError
        photo=ImageOps.exif_transpose(photo).convert("RGB")
        photo.thumbnail((1800,1800))
        result=io.BytesIO()
        photo.save(result,"WEBP",quality=86)
    except (UnidentifiedImageError,OSError,ValueError,Image.DecompressionBombError):
        raise HTTPException(422,"Upload a valid JPEG, PNG or WebP image under 25 megapixels.")
    name=secrets.token_hex(18)+".webp"
    if settings.cloudinary_url:
        import cloudinary
        import cloudinary.uploader
        from urllib.parse import urlsplit
        access=urlsplit(settings.cloudinary_url)
        cloudinary.config(cloud_name=access.hostname,api_key=access.username,api_secret=access.password,secure=True)
        result.seek(0)
        try:
            url=cloudinary.uploader.upload(result,folder="devil-store",public_id=name[:-5],format="webp",resource_type="image")["secure_url"]
        except cloudinary.exceptions.Error:
            raise HTTPException(502,"Cloud image upload failed.")
    else:
        (uploads/name).write_bytes(result.getvalue())
        url="/uploads/"+name
    log(db,user,"upload","image",name)
    commit(db)
    return {"url":url}

