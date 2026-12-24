import asyncio
import logging
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from ipaddress import ip_address
from threading import Lock
from xml.sax.saxutils import escape

from fastapi import FastAPI, Depends, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select, text
from sqlalchemy.exc import SQLAlchemyError

from . import account, admin, auth, catalog, lookbooks, orders, stock_notifications
from .db import Session, db_session, settings
from .models import Collection, Lookbook, Product

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("devilstore")


def settle_reservations():
    with Session() as db:
        orders.expire_orders(db,limit=12)


@asynccontextmanager
async def application_lifespan(app):
    async with stock_notifications.stock_notification_lifespan(app):
        if not settings.online_payments:
            yield
            return
        stop=asyncio.Event()

        async def reconcile():
            while not stop.is_set():
                try:
                    await asyncio.to_thread(settle_reservations)
                except Exception:
                    log.exception("Order reservation reconciliation failed.")
                try:
                    await asyncio.wait_for(stop.wait(),timeout=60)
                except TimeoutError:
                    continue

        task=asyncio.create_task(reconcile())
        try:
            yield
        finally:
            stop.set()
            await task


app = FastAPI(title="The Devil Store API", version="1.1.0", docs_url=None if settings.production else "/api/docs",
              redoc_url=None, openapi_url=None if settings.production else "/api/openapi.json",
              lifespan=application_lifespan)
origins=[origin.strip() for origin in settings.cors_origins.split(",") if origin.strip()]


class RequestBodyLimit:
    def __init__(self,app):
        self.app=app

    async def __call__(self,scope,receive,send):
        if scope["type"]!="http":
            return await self.app(scope,receive,send)
        total=0

        async def bounded_receive():
            nonlocal total
            message=await receive()
            total+=len(message.get("body",b""))
            if total>9*1024*1024:
                raise HTTPException(413,"Request body is too large.")
            return message

        await self.app(scope,bounded_receive,send)


app.add_middleware(RequestBodyLimit)
app.add_middleware(CORSMiddleware,allow_origins=origins,allow_credentials=True,
                   allow_methods=["GET","POST","PUT","PATCH","DELETE","OPTIONS"],allow_headers=["Authorization","Content-Type"])
hits=defaultdict(deque)
guard=Lock()


@app.middleware("http")
async def protections(request: Request, call_next):
    path=request.url.path.rstrip("/")
    limited=path.startswith("/api/auth/") or path.endswith("/restock-subscriptions") or path in {"/api/checkout/orders","/api/checkout/verify","/api/checkout/quote","/api/newsletter","/api/contact"}
    if request.method in {"POST","PUT","PATCH","DELETE"}:
        origin=request.headers.get("origin")
        if origin and origin not in origins:
            return JSONResponse({"detail":"Request origin is not allowed."},403)
        if "content-length" in request.headers:
            try:
                size=int(request.headers["content-length"])
                if size<0:
                    raise ValueError
                too_large=size>9*1024*1024
            except ValueError:
                return JSONResponse({"detail":"Invalid content length."},400)
            if too_large:
                return JSONResponse({"detail":"Request body is too large."},413)
        if limited:
            bucket="restock-subscriptions" if path.endswith("/restock-subscriptions") else path
            client_ip=request.client.host if request.client else "unknown"
            if settings.trust_proxy_client_ip and request.headers.get("X-Store-Client-IP"):
                try:
                    client_ip=str(ip_address(request.headers["X-Store-Client-IP"]))
                except ValueError:
                    return JSONResponse({"detail":"Invalid proxy client address."},400)
            key=(client_ip,bucket)
            now=time.monotonic()
            with guard:
                if len(hits)>=5000 and key not in hits:
                    for previous in list(hits):
                        if not hits[previous] or now-hits[previous][-1]>60:
                            hits.pop(previous,None)
                    if len(hits)>=5000:
                        return JSONResponse({"detail":"Too many requests. Try again shortly."},429,headers={"Retry-After":"60"})
                history=hits[key]
                while history and now-history[0]>60: history.popleft()
                limit=60 if path.endswith("/quote") else 30 if path.endswith("/refresh") else 12
                if len(history)>=limit:
                    return JSONResponse({"detail":"Too many requests. Try again shortly."},429,headers={"Retry-After":"60"})
                history.append(now)
    response=await call_next(request)
    response.headers["X-Content-Type-Options"]="nosniff"
    response.headers["X-Frame-Options"]="DENY"
    response.headers["Referrer-Policy"]="strict-origin-when-cross-origin"
    if path.startswith(("/api/account","/api/orders","/api/admin","/api/auth","/api/checkout")):
        response.headers["Cache-Control"]="no-store"
        response.headers["X-Robots-Tag"]="noindex"
    return response


@app.exception_handler(SQLAlchemyError)
def database_error(request,exc):
    log.error("Database request failure on %s (%s)",request.url.path,type(exc).__name__)
    return JSONResponse({"detail":"The store database is temporarily unavailable."},503)


@app.exception_handler(RequestValidationError)
def invalid_request(request,exc):
    return JSONResponse({"detail":[{key:error[key] for key in ("loc","msg","type")}
                                   for error in exc.errors()]},422)


for router in (auth.router,catalog.router,account.router,orders.router,admin.router,
               lookbooks.router, lookbooks.management, stock_notifications.router, stock_notifications.management):
    app.include_router(router,prefix="/api")
if not settings.vercel:
    app.mount("/uploads",StaticFiles(directory=admin.uploads),name="uploads")


@app.get("/api/health")
def health(db=Depends(db_session)):
    db.execute(text("SELECT 1"))
    return {"status":"ok","database":"mysql"}


@app.get("/api/version",include_in_schema=False)
def version():
    return {"version":app.version}


@app.get("/robots.txt",response_class=PlainTextResponse)
def robots():
    private_pages=("admin","account","checkout","cart","order-confirmation","login","register","reset-password",
                   "forgot-password","wishlist","recently-viewed","search","api")
    return "User-agent: *\nAllow: /\n"+"".join(f"Disallow: /{path}\n" for path in private_pages)+f"Sitemap: {settings.site_url}/sitemap.xml\n"


@app.get("/sitemap.xml")
def sitemap(db=Depends(db_session)):
    paths=["/","/shop","/men","/women","/unisex","/new-arrivals","/best-sellers","/trending","/collections","/about","/faq","/size-guide","/shipping","/returns","/privacy","/terms","/contact"]
    paths += [f"/product/{slug}" for slug in db.scalars(select(Product.slug).where(Product.active.is_(True)))]
    paths += [f"/collections/{slug}" for slug in db.scalars(select(Collection.slug))]
    paths += ["/lookbook"] + [f"/lookbook/{slug}" for slug in db.scalars(select(Lookbook.slug).where(Lookbook.published.is_(True)))]
    urls="".join(f"<url><loc>{escape(settings.site_url.rstrip('/')+path)}</loc></url>" for path in paths)
    return Response(f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>',media_type="application/xml")

