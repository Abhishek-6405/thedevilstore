from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, select

from .admin import commit, image_url, log
from .auth import admin
from .catalog import row, serialize_products
from .db import db_session
from .models import Lookbook, LookbookProduct, Product

router = APIRouter(prefix="/lookbooks", tags=["lookbooks"])
management = APIRouter(prefix="/admin/lookbooks", dependencies=[Depends(admin)], tags=["administration"])
FIELDS = "id slug title description cover published display_order"


class LookbookInput(BaseModel):
    slug: str = Field(max_length=120, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    title: str = Field(min_length=2, max_length=120)
    description: str = Field(min_length=5, max_length=5000)
    cover: str = Field(max_length=500)
    display_order: int = Field(0, ge=0, le=10000)
    published: bool = False
    product_ids: list[int] = Field(min_length=1, max_length=24)

    @field_validator("title", "description", mode="before")
    @classmethod
    def strip_text(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("product_ids")
    @classmethod
    def unique_products(cls, values):
        if len(values) != len(set(values)) or any(value <= 0 for value in values):
            raise ValueError("Select distinct products from the catalogue.")
        return values


def ordered_lookbooks(db, published=False):
    statement = select(Lookbook)
    if published:
        statement = statement.where(Lookbook.published.is_(True))
    return db.scalars(statement.order_by(Lookbook.display_order, Lookbook.id)).all()


@router.get("")
def published_lookbooks(db=Depends(db_session)):
    return [row(look, FIELDS) for look in ordered_lookbooks(db, published=True)]


@router.get("/{slug}")
def lookbook_detail(slug: str, db=Depends(db_session)):
    look = db.scalar(select(Lookbook).where(Lookbook.slug == slug, Lookbook.published.is_(True)))
    if look is None:
        raise HTTPException(404, "Lookbook not found.")
    products = db.scalars(select(Product).join(LookbookProduct, LookbookProduct.product_id == Product.id)
        .where(LookbookProduct.lookbook_id == look.id, Product.active.is_(True))
        .order_by(LookbookProduct.position)).all()
    return {**row(look, FIELDS), "products": serialize_products(db, products)}


@management.get("")
def admin_lookbooks(db=Depends(db_session)):
    return [row(look, FIELDS) for look in ordered_lookbooks(db)]


def admin_detail(db, look):
    products = db.scalars(select(Product).join(LookbookProduct, LookbookProduct.product_id == Product.id)
        .where(LookbookProduct.lookbook_id == look.id).order_by(LookbookProduct.position)).all()
    return {**row(look, FIELDS), "products": [row(product, "id name sku active") for product in products]}


@management.get("/{identifier}")
def get_lookbook(identifier: int, db=Depends(db_session)):
    look = db.get(Lookbook, identifier)
    if look is None:
        raise HTTPException(404, "Lookbook not found.")
    return admin_detail(db, look)


def write_lookbook(db, user, payload, identifier=None):
    image_url(payload.cover)
    values = payload.model_dump(exclude={"product_ids"})
    products = db.scalars(select(Product).where(Product.id.in_(payload.product_ids))).all()
    if len(products) != len(payload.product_ids):
        raise HTTPException(422, "A selected product no longer exists.")
    look = Lookbook(**values)
    if identifier is not None:
        look = db.scalar(select(Lookbook).where(Lookbook.id == identifier).with_for_update())
        if look is None:
            raise HTTPException(404, "Lookbook not found.")
        db.execute(delete(LookbookProduct).where(LookbookProduct.lookbook_id == identifier))
        for key, value in values.items():
            setattr(look, key, value)
    else:
        db.add(look)
        from sqlalchemy.exc import IntegrityError
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            raise HTTPException(409, "That lookbook slug is already in use.")
    db.add_all(LookbookProduct(lookbook_id=look.id, product_id=pid, position=index)
               for index, pid in enumerate(payload.product_ids))
    log(db, user, "save", "lookbook", look.id)
    commit(db)
    return admin_detail(db, look)


@management.post("", status_code=201)
def create_lookbook(payload: LookbookInput, db=Depends(db_session), user=Depends(admin)):
    return write_lookbook(db, user, payload)


@management.put("/{identifier}")
def edit_lookbook(identifier: int, payload: LookbookInput, db=Depends(db_session), user=Depends(admin)):
    return write_lookbook(db, user, payload, identifier)


@management.delete("/{identifier}", status_code=204)
def delete_lookbook(identifier: int, db=Depends(db_session), user=Depends(admin)):
    look = db.get(Lookbook, identifier)
    if look is None:
        raise HTTPException(404, "Lookbook not found.")
    db.delete(look)
    log(db, user, "delete", "lookbook", identifier)
    commit(db)
    return Response(status_code=204)

