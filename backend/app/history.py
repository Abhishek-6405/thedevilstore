from datetime import timezone

from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .db import utcnow
from .models import Product, Recent, User

HISTORY_LIMIT = 12


class ViewEvent(BaseModel):
    product_id: int = Field(gt=0)
    viewed_at: AwareDatetime


class ViewBatch(BaseModel):
    views: list[ViewEvent] = Field(max_length=HISTORY_LIMIT)


def history_rows(db: Session, user_id: int):
    return list(db.execute(
        select(Recent, Product).join(Product, Product.id == Recent.product_id)
        .where(Recent.user_id == user_id, Product.active.is_(True))
        .order_by(Recent.created_at.desc(), Recent.id.desc()).limit(HISTORY_LIMIT)
    ))


def record_views(db: Session, user_id: int, events: list[ViewEvent]):
    if not events:
        return
    now = utcnow()
    latest = {}
    for event in events:
        viewed_at = min(event.viewed_at.astimezone(timezone.utc).replace(tzinfo=None), now)
        latest[event.product_id] = max(latest.get(event.product_id, viewed_at), viewed_at)

    db.execute(select(User.id).where(User.id == user_id).with_for_update())
    active_ids = set(db.scalars(select(Product.id).where(
        Product.id.in_(latest), Product.active.is_(True)
    ).with_for_update(read=True)))
    saved = {entry.product_id: entry for entry in db.scalars(
        select(Recent).where(Recent.user_id == user_id).with_for_update()
    )}
    for product_id in active_ids:
        viewed_at = latest[product_id]
        if product_id in saved:
            entry = saved[product_id]
            entry.created_at = max(entry.created_at, viewed_at)
        else:
            db.add(Recent(user_id=user_id, product_id=product_id, created_at=viewed_at))
    db.flush()
    ordered_ids = list(db.scalars(select(Recent.id).where(Recent.user_id == user_id)
        .order_by(Recent.created_at.desc(), Recent.id.desc()).with_for_update()))
    if len(ordered_ids) > HISTORY_LIMIT:
        db.execute(delete(Recent).where(Recent.id.in_(ordered_ids[HISTORY_LIMIT:])))

