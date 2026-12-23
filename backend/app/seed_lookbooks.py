"""Create the opening editorial looks from the existing active catalogue."""
from sqlalchemy import select

from .db import database
from .models import Lookbook, LookbookProduct, Product

LOOKS = (
    ("after-dark-uniform", "After Dark Uniform", "/images/hero.webp",
     "Start with a black tee and a clean bomber. Balance the shorter outer layer with a relaxed utility trouser. The whole look stays in one tonal range.",
     ("phantom-bomber", "after-dark-oversized-tee", "riot-utility-cargo")),
    ("concrete-layers", "Concrete Layers", "/images/women.webp",
     "Pair a washed charcoal layer with a bone tee and a relaxed black trouser. A light base adds contrast without losing the tonal restraint.",
     ("no-saints-hoodie", "ghost-oversized-tee", "void-relaxed-trouser")),
    ("utility-after-hours", "Utility After Hours", "/images/featured-wide.webp",
     "Start with a zip hoodie and olive cargo trousers. A compact sling keeps essentials close and leaves the lines of the jacket clear.",
     ("static-zip-hoodie", "terrain-field-cargo", "relay-sling")),
)


def seed():
    with database() as db:
        if db.scalar(select(Lookbook.id).limit(1)) is not None:
            return
        for index, (slug, title, cover, description, product_slugs) in enumerate(LOOKS):
            products = {product.slug: product.id for product in db.scalars(select(Product).where(
                Product.slug.in_(product_slugs), Product.active.is_(True)))}
            if len(products) != len(product_slugs):
                continue
            entry = Lookbook(slug=slug, title=title, cover=cover, description=description,
                             published=True, display_order=(index + 1) * 10)
            db.add(entry)
            db.flush()
            db.add_all(LookbookProduct(lookbook_id=entry.id, product_id=products[slug], position=position)
                       for position, slug in enumerate(product_slugs))


if __name__ == "__main__":
    seed()

