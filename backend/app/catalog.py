from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from datetime import timezone
from sqlalchemy.dialects.mysql import insert

from .auth import Forgot, required_user, user_from_request
from .db import db_session, settings, utcnow
from .models import (Banner, Category, Collection, Color, Contact, Inventory, Product, ProductImage,
                     Review, Size, StoreSetting, Subscriber, User, Variant)
from .history import ViewEvent, history_rows, record_views
from pydantic import BaseModel, Field

router = APIRouter(tags=["catalogue"])


def row(model, fields):
    return {field: getattr(model, field) for field in fields.split()}


def store_config(db):
    record = db.scalar(select(StoreSetting).where(StoreSetting.key == "store"))
    return record.value if record else {}


def catalog_meta(db):
    return {
        "categories": [row(item, "id name slug image description") for item in db.scalars(select(Category))],
        "collections": [row(item, "id name slug image description") for item in db.scalars(select(Collection))],
        "sizes": [row(item, "id name") for item in db.scalars(select(Size))],
        "colors": [row(item, "id name hex") for item in db.scalars(select(Color))],
    }


def serialize_products(db, products):
    if not products:
        return []
    ids = [p.id for p in products]
    images, variants = defaultdict(list), defaultdict(list)
    for image in db.scalars(select(ProductImage).where(ProductImage.product_id.in_(ids)).order_by(ProductImage.position)):
        images[image.product_id].append(row(image, "url alt"))
    for variant, size, color, stock in db.execute(
        select(Variant, Size, Color, Inventory.stock).join(Size, Variant.size_id == Size.id)
        .join(Color, Variant.color_id == Color.id).join(Inventory, Inventory.variant_id == Variant.id)
        .where(Variant.active.is_(True), Variant.product_id.in_(ids)).order_by(Variant.id)
    ):
        variants[variant.product_id].append(dict(id=variant.id, sku=variant.sku, size=size.name, size_id=size.id, color=color.name, color_id=color.id, hex=color.hex, stock=stock))
    ratings = {pid: (float(average), count) for pid, average, count in db.execute(
        select(Review.product_id, func.avg(Review.rating), func.count()).where(Review.approved.is_(True), Review.product_id.in_(ids)).group_by(Review.product_id)
    )}
    return [dict(**row(p, "id sku name slug description category_id collection_id audience material care weight tags featured bestseller is_new seo_title seo_description"),
                 price=float(p.price), sale_price=float(p.sale_price) if p.sale_price is not None else None,
                 images=images[p.id], variants=variants[p.id], rating=round(ratings.get(p.id,(0,0))[0],1), review_count=ratings.get(p.id,(0,0))[1]) for p in products]


@router.get("/catalog")
def catalog(db=Depends(db_session)):
    return catalog_meta(db)


@router.get("/storefront")
def storefront(db=Depends(db_session)):
    config = store_config(db)
    custom_content = {entry.key.removeprefix("page:"):entry.value for entry in db.scalars(select(StoreSetting).where(StoreSetting.key.like("page:%")))}
    return dict(store=config, content=custom_content, banners={
        b.placement: row(b,"eyebrow title subtitle image link") for b in db.scalars(select(Banner).where(Banner.active.is_(True)))
    }, testimonials=[
        dict(body=review.body,rating=review.rating,name=user.name,product=product.name) for review,user,product in db.execute(
            select(Review,User,Product).join(User, Review.user_id==User.id).join(Product, Review.product_id==Product.id)
            .where(Review.approved.is_(True), Product.active.is_(True)).order_by(Review.created_at.desc()).limit(8))
    ], online_payment=settings.online_payments)


@router.get("/products")
def products(q: str=Query("",max_length=120), audience: str="", category: str="", collection: str="",
             size: int|None=None, color: int|None=None, minimum: float|None=Query(None,ge=0),
             maximum: float|None=Query(None,ge=0), stock: bool=False, rating: int|None=Query(None,ge=1,le=5),
             edit: str="", sort: str="newest", page: int=Query(1,ge=1), limit: int=Query(12,ge=1,le=48), db=Depends(db_session)):
    average = select(func.coalesce(func.avg(Review.rating),0)).where(Review.product_id==Product.id, Review.approved.is_(True)).scalar_subquery()
    price = func.coalesce(Product.sale_price, Product.price)
    query = select(Product).where(Product.active.is_(True))
    if q.strip():
        term = q.strip()
        query = query.where(or_(Product.name.icontains(term,autoescape=True), Product.description.icontains(term,autoescape=True), Product.sku.icontains(term,autoescape=True)))
    if audience:
        query = query.where(Product.audience==audience)
    if category:
        query = query.join(Category, Product.category_id==Category.id).where(Category.slug==category)
    if collection:
        query = query.join(Collection, Product.collection_id==Collection.id).where(Collection.slug==collection)
    if size or color or stock:
        variant = select(Variant.id).join(Inventory, Inventory.variant_id==Variant.id).where(Variant.product_id==Product.id, Variant.active.is_(True))
        if size: variant = variant.where(Variant.size_id==size)
        if color: variant = variant.where(Variant.color_id==color)
        if stock: variant = variant.where(Inventory.stock>0)
        query = query.where(variant.exists())
    if minimum is not None: query = query.where(price>=minimum)
    if maximum is not None: query = query.where(price<=maximum)
    if rating: query = query.where(average>=rating)
    if edit == "new": query = query.where(Product.is_new.is_(True))
    if edit == "bestsellers": query = query.where(Product.bestseller.is_(True))
    if edit == "trending": query = query.where(Product.featured.is_(True))
    sort_column = {"low": price.asc(), "high": price.desc(), "rating": average.desc(), "popular": Product.bestseller.desc()}.get(sort, Product.created_at.desc())
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    query = query.order_by(sort_column, Product.id.asc()).offset((page-1)*limit).limit(limit)
    return dict(items=serialize_products(db, list(db.scalars(query))),total=total,page=page,limit=limit)


@router.get("/products/{slug}")
def product(slug: str, track: bool=True, db=Depends(db_session), user=Depends(user_from_request)):
    p = db.scalar(select(Product).where(Product.slug==slug, Product.active.is_(True)))
    if not p:
        raise HTTPException(404, "Product not found.")
    if user and track:
        record_views(db, user.id, [ViewEvent(product_id=p.id, viewed_at=utcnow().replace(tzinfo=timezone.utc))])
        db.commit()
    reviews = [dict(body=r.body,rating=r.rating,name=u.name,created_at=r.created_at) for r,u in db.execute(
        select(Review, User).join(User, Review.user_id==User.id).where(Review.product_id==p.id,Review.approved.is_(True)).order_by(Review.created_at.desc()).limit(50)
    )]
    related = list(db.scalars(select(Product).where(Product.active.is_(True), Product.category_id==p.category_id, Product.id!=p.id).limit(4)))
    return dict(**serialize_products(db,[p])[0], reviews=reviews, related=serialize_products(db,related))


@router.get("/products/recently-viewed/list")
def recent_products(db=Depends(db_session),user=Depends(required_user)):
    return serialize_products(db, [product for _, product in history_rows(db, user.id)])


class Feedback(BaseModel):
    rating: int = Field(ge=1,le=5)
    body: str = Field(min_length=10,max_length=1500)


@router.post("/products/{slug}/reviews",status_code=201)
def review(slug: str, payload: Feedback, db=Depends(db_session), user=Depends(required_user)):
    product = db.scalar(select(Product).where(Product.slug==slug, Product.active.is_(True)))
    if not product:
        raise HTTPException(404,"Product not found.")
    statement = insert(Review).values(product_id=product.id,user_id=user.id,body=payload.body.strip(),rating=payload.rating,approved=False,created_at=utcnow())
    db.execute(statement.on_duplicate_key_update(body=statement.inserted.body,rating=statement.inserted.rating,approved=False))
    db.commit()
    return {"ok":True}


@router.post("/newsletter",status_code=201)
def subscribe(payload: Forgot, db=Depends(db_session)):
    statement = insert(Subscriber).values(email=payload.email.lower(),created_at=utcnow())
    db.execute(statement.on_duplicate_key_update(email=statement.inserted.email))
    db.commit()
    return {"ok":True}


class ContactMessage(Forgot):
    name: str=Field(min_length=2,max_length=120)
    message: str=Field(min_length=10,max_length=4000)


@router.post("/contact",status_code=201)
def contact(payload: ContactMessage,db=Depends(db_session)):
    db.add(Contact(**payload.model_dump()))
    db.commit()
    return {"ok":True}

