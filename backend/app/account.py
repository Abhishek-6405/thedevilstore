from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.dialects.mysql import insert

from .auth import public_user, required_user
from .catalog import row, serialize_products
from .history import ViewBatch, history_rows, record_views
from .db import db_session
from .models import Address, Cart, CartItem, Inventory, Product, Variant, Wishlist, WishlistItem
from .orders import Item, ShippingAddress

router=APIRouter(prefix="/account",tags=["customer account"])


@router.get("/recently-viewed")
def recently_viewed(db=Depends(db_session), user=Depends(required_user)):
    entries = history_rows(db, user.id)
    products = serialize_products(db, [product for _, product in entries])
    return [
        {"product_id": item.product_id, "viewed_at": item.created_at.isoformat() + "Z", "product": product}
        for (item, _), product in zip(entries, products)
    ]


@router.post("/recently-viewed")
def sync_recently_viewed(payload: ViewBatch, db=Depends(db_session), user=Depends(required_user)):
    record_views(db, user.id, payload.views)
    db.commit()
    return recently_viewed(db, user)


class Profile(BaseModel):
    name: str=Field(min_length=2,max_length=120)


class Ids(BaseModel):
    ids: list[int]=Field(max_length=250)


class Bag(BaseModel):
    items: list[Item]=Field(max_length=50)


@router.get("")
def profile(db=Depends(db_session),user=Depends(required_user)):
    return public_user(user,db)


@router.patch("")
def update_profile(payload:Profile,db=Depends(db_session),user=Depends(required_user)):
    if len(payload.name.strip())<2:
        raise HTTPException(422,"Enter your name.")
    user.name=payload.name.strip()
    db.commit()
    return public_user(user,db)


def addresses(db,user):
    return [row(a,"id name phone line1 line2 city state pin gst") for a in db.scalars(select(Address).where(Address.user_id==user.id).order_by(Address.id))]


@router.get("/addresses")
def address_list(db=Depends(db_session),user=Depends(required_user)):
    return addresses(db,user)


@router.post("/addresses",status_code=201)
def add_address(payload:ShippingAddress,db=Depends(db_session),user=Depends(required_user)):
    db.add(Address(user_id=user.id,**payload.model_dump()))
    db.commit()
    return addresses(db,user)


@router.put("/addresses/{address_id}")
def edit_address(address_id:int,payload:ShippingAddress,db=Depends(db_session),user=Depends(required_user)):
    address=db.scalar(select(Address).where(Address.id==address_id,Address.user_id==user.id))
    if not address:
        raise HTTPException(404,"Address not found.")
    for key,value in payload.model_dump().items():
        setattr(address,key,value)
    db.commit()
    return addresses(db,user)


@router.delete("/addresses/{address_id}")
def delete_address(address_id:int,db=Depends(db_session),user=Depends(required_user)):
    db.execute(delete(Address).where(Address.id==address_id,Address.user_id==user.id))
    db.commit()
    return addresses(db,user)


def container(db,model,user_id):
    entry=insert(model).values(user_id=user_id)
    db.execute(entry.on_duplicate_key_update(user_id=entry.inserted.user_id))
    return db.scalar(select(model).where(model.user_id==user_id).with_for_update())


@router.get("/wishlist")
def wish_list(db=Depends(db_session),user=Depends(required_user)):
    products=list(db.scalars(select(Product).join(WishlistItem,WishlistItem.product_id==Product.id)
        .join(Wishlist,Wishlist.id==WishlistItem.wishlist_id).where(Wishlist.user_id==user.id,Product.active.is_(True))))
    return serialize_products(db,products)


@router.put("/wishlist")
def save_wishlist(payload:Ids,merge:bool=False,db=Depends(db_session),user=Depends(required_user)):
    wishlist=container(db,Wishlist,user.id)
    if not merge:
        db.execute(delete(WishlistItem).where(WishlistItem.wishlist_id==wishlist.id))
    ids=list(db.scalars(select(Product.id).where(Product.id.in_(payload.ids),Product.active.is_(True))))
    if ids:
        statement=insert(WishlistItem).values([dict(wishlist_id=wishlist.id,product_id=i) for i in ids])
        db.execute(statement.on_duplicate_key_update(product_id=statement.inserted.product_id))
    db.commit()
    return wish_list(db,user)


@router.post("/catalogue-items")
def guest_wishlist(payload:Ids,db=Depends(db_session)):
    return serialize_products(db,list(db.scalars(select(Product).where(Product.id.in_(payload.ids),Product.active.is_(True)))))


@router.get("/cart")
def cart_list(db=Depends(db_session),user=Depends(required_user)):
    entries=list(db.execute(select(CartItem,Variant.product_id)
        .join(Cart,CartItem.cart_id==Cart.id).join(Variant,CartItem.variant_id==Variant.id).join(Product,Variant.product_id==Product.id)
        .where(Cart.user_id==user.id,Variant.active.is_(True),Product.active.is_(True))))
    ids={product_id for _,product_id in entries}
    products={p["id"]:p for p in serialize_products(db,list(db.scalars(select(Product).where(Product.id.in_(ids)))))}
    return [dict(variant_id=item.variant_id,quantity=item.quantity,product=products[product_id]) for item,product_id in entries]


@router.put("/cart")
def save_cart(payload:Bag,merge:bool=False,db=Depends(db_session),user=Depends(required_user)):
    cart=container(db,Cart,user.id)
    if not merge:
        db.execute(delete(CartItem).where(CartItem.cart_id==cart.id))
    quantities={item.variant_id:item.quantity for item in payload.items}
    valid=db.execute(select(Variant.id,Inventory.stock).join(Product,Variant.product_id==Product.id)
        .join(Inventory,Inventory.variant_id==Variant.id).where(Variant.id.in_(quantities),Variant.active.is_(True),Product.active.is_(True)))
    for variant_id,_ in valid:
        quantity=quantities[variant_id]
        statement=insert(CartItem).values(cart_id=cart.id,variant_id=variant_id,quantity=quantity)
        db.execute(statement.on_duplicate_key_update(quantity=statement.inserted.quantity))
    db.commit()
    return cart_list(db,user)

