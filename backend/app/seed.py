from decimal import Decimal
from sqlalchemy import select

from .auth import hasher
from .db import database, settings
from .models import Banner, Category, Collection, Color, Coupon, Inventory, Product, ProductImage, Review, Role, Size, StoreSetting, User, Variant

PRODUCTS = [
    ("After Dark Oversized Tee",0,0,"men",1899,1499,"Black","280 GSM combed cotton"),
    ("No Saints Hoodie",1,0,"women",3499,2999,"Charcoal","420 GSM brushed fleece"),
    ("Riot Utility Cargo",3,1,"unisex",3299,2799,"Black","Cotton ripstop"),
    ("Phantom Bomber",2,0,"men",5499,4499,"Black","Matte faux leather"),
    ("Concrete Box Tee",0,3,"unisex",1799,None,"Sand","Heavyweight cotton jersey"),
    ("Night Shift Cap",4,1,"unisex",1099,None,"Black","Brushed cotton twill"),
    ("Static Zip Hoodie",1,0,"women",3299,None,"Black","Loopback cotton"),
    ("District Wide Leg",3,1,"men",2899,2499,"Charcoal","Garment-dyed twill"),
    ("Offset Long Sleeve",0,2,"women",1899,None,"Bone","Ribbed cotton"),
    ("Foundry Utility Overshirt",2,1,"men",3699,None,"Tobacco","Cotton canvas"),
    ("Signal Rib Beanie",4,1,"unisex",999,None,"Black","Double-knit acrylic"),
    ("Ghost Oversized Tee",0,2,"women",1699,None,"Bone","Combed cotton"),
    ("Dusk Denim Jacket",2,0,"men",4799,3999,"Charcoal","Washed cotton denim"),
    ("Rogue Track Jacket",2,2,"women",4199,None,"Oxblood","Recycled poly tricot"),
    ("District Loopback Short",3,3,"unisex",2299,None,"Charcoal","French terry"),
    ("Blank Slate Shirt",0,2,"men",2499,None,"Bone","Compact cotton poplin"),
    ("Void Relaxed Trouser",3,2,"women",3299,2899,"Black","Cotton twill"),
    ("Haul Canvas Tote",4,1,"unisex",1499,None,"Black","Heavy cotton canvas"),
    ("Nightfall Rib Tank",0,0,"men",1299,None,"Black","Cotton elastane rib"),
    ("Exposure Crop Sweatshirt",1,3,"women",2799,None,"Charcoal","Brushed cotton fleece"),
    ("Terrain Field Cargo",3,1,"men",3499,None,"Olive","Cotton ripstop"),
    ("Shadow Denim Jacket",2,2,"women",4399,3799,"Black","Cotton denim"),
    ("Ash Long Sleeve",0,3,"unisex",1999,None,"Charcoal","Heavyweight jersey"),
    ("Relay Sling",4,1,"unisex",1999,None,"Charcoal","Recycled ripstop nylon"),
]
CATALOG = [("Tees & Tanks","tees"),("Hoodies & Sweatshirts","hoodies"),("Jackets & Layers","jackets"),("Pants & Shorts","bottoms"),("Accessories","accessories")]
COLLECTIONS = [
    ("After Dark","after-dark","editorial","Washed blacks and hard-edged silhouettes for the hours after sundown."),
    ("Utility Division","utility-division","unisex","Purpose-built layers, tactical pockets and hardwearing fabrics."),
    ("Ghost Line","ghost-line","women","Soft neutrals and clean lines with an uncompromising fit."),
    ("Concrete Studio","concrete-studio","men","Everyday essentials shaped by the city."),
]

def seed():
    with database() as db:
        roles = {}
        for name in ("admin","customer"):
            role = db.scalar(select(Role).where(Role.name == name))
            if not role:
                role = Role(name=name)
                db.add(role)
                db.flush()
            roles[name] = role.id
        if settings.production:
            return
        accounts = {}
        for role, name, email, password in (
            ("admin","Store Operator",settings.dev_admin_email,settings.dev_admin_password),
            ("customer","Devil Store Customer",settings.dev_customer_email,settings.dev_customer_password),
        ):
            if settings.production or not password:
                continue
            account = db.scalar(select(User).where(User.email == email))
            if not account:
                account = User(name=name,email=email,password_hash=hasher.hash(password),role_id=roles[role])
                db.add(account)
                db.flush()
            accounts[role] = account.id
        if db.scalar(select(Product.id).limit(1)):
            return
        categories = [Category(name=name,slug=slug,image="/images/editorial.webp",description=f"Explore the Devil Store {name.lower()} edit.") for name,slug in CATALOG]
        collections = [Collection(name=name,slug=slug,image=f"/images/{img}.webp",description=desc) for name,slug,img,desc in COLLECTIONS]
        sizes = {name:Size(name=name) for name in ("XS","S","M","L","XL","One Size")}
        palette = dict(Black="#242424", Charcoal="#5b5a58", Sand="#a0896d", Bone="#e3dacc", Tobacco="#76513d", Oxblood="#5e303c", Olive="#4e5141")
        colors = {name:Color(name=name,hex=value) for name,value in palette.items()}
        db.add_all(categories+collections+list(sizes.values())+list(colors.values()))
        db.flush()
        testimonials = [
            "The fabric has real weight and the boxy fit sits just right.",
            "The washed finish looks even better in person. I wear it on repeat.",
            "Finally found trousers that hold their shape all day. The pockets are deep, too.",
            "The proportions are spot on. Plenty of room to layer underneath.",
            "Love the handfeel and the clean neckline.",
            "A good low profile fit and the fabric feels substantial.",
        ]
        for index,(name,category,collection,audience,price,sale,color,material) in enumerate(PRODUCTS,1):
            slug = name.lower().replace(" ","-")
            product = Product(sku=f"TDS-{index:03}",name=name,slug=slug,
                description=f"The {name} from {collections[collection].name}. Cut with an easy, street-ready silhouette and finished with considered details. Made in {material.lower()} for day-to-night wear.",
                category_id=categories[category].id,collection_id=collections[collection].id,audience=audience,price=price,sale_price=sale,
                material=material,care="Wash inside out on a gentle cold cycle. Line dry in shade. Follow garment label.",weight=260+category*70,
                tags=[slug,audience,collections[collection].slug],featured=index<=8,bestseller=index in (1,3,4,6,8,10,13,17),is_new=index<=8,
                seo_title=f"{name} | The Devil Store",seo_description=f"Shop {name}. Independent streetwear from The Devil Store.")
            db.add(product)
            db.flush()
            db.add_all([ProductImage(product_id=product.id,url=f"/images/{prefix}-{index}.webp",alt=f"{name}, {label}",position=position)
                        for position,(prefix,label) in enumerate((("product","front"),("detail","fabric detail")))])
            for size in (("One Size",) if category==4 else ("XS","S","M","L","XL")):
                variant = Variant(product_id=product.id,size_id=sizes[size].id,color_id=colors[color].id,sku=f"{product.sku}-{size.replace(' ','')}")
                db.add(variant)
                db.flush()
                db.add(Inventory(variant_id=variant.id,stock=2 if size=="XS" and index%3==0 else 18 if size in ("M","L") else 8))
            if index <= len(testimonials) and "customer" in accounts:
                db.add(Review(product_id=product.id,user_id=accounts["customer"],rating=5 if index!=3 else 4,body=testimonials[index-1],approved=True))
        db.add_all([
            Banner(placement="hero",eyebrow="THE AFTER DARK COLLECTION",title="NOT MADE TO FOLLOW.",subtitle="Define your own uniform.",image="/images/hero.webp",link="/collections/after-dark"),
            Banner(placement="editorial",eyebrow="THE DEVIL STORE EDIT",title="BUILT DIFFERENT. WORN DIFFERENT.",subtitle="Hard lines. Heavy textures. A uniform for the independently minded.",image="/images/editorial.webp",link="/collections/after-dark"),
            Banner(placement="featured",eyebrow="UTILITY DIVISION",title="FORM FOLLOWS INSTINCT.",subtitle="Purpose-built for wherever the night takes you.",image="/images/unisex.webp",link="/collections/utility-division"),
            Coupon(code="DEVIL10",kind="percent",value=Decimal(10),minimum=Decimal(999),usage_limit=500),
            Coupon(code="AFTERDARK",kind="fixed",value=Decimal(250),minimum=Decimal(2999),usage_limit=250),
            StoreSetting(key="store",value={"name":"THE DEVIL STORE","email":"support@devilstore.test","free_shipping":1999,"shipping":99,"express":179,"tax_percent":0,"cod":True,
                "announcements":["FREE SHIPPING ON ORDERS ABOVE ₹1,999","NEW DROP AVAILABLE NOW"],"social":{},"country":"India"}),
        ])


if __name__ == "__main__":
    seed()
    print("Store catalogue initialized.")

