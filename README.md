# The Devil Store

**The Devil Store** is a full-stack streetwear commerce portfolio project with a customer storefront and a role-protected store operations dashboard. The seed loads 24 products, 5 categories, 4 collections, size variants, campaign artwork, sample reviews and coupons.

The project connects product discovery to fulfilment. Shoppers can explore editorial outfits, find a size and place an order. Store operators can manage the same catalogue, inventory, orders and restock queue from the dashboard. Checkout keeps pricing, inventory and payment decisions on the server so that a retry or competing order cannot silently change the result.

[Run locally](#windows-development) · [Demo the store](#portfolio-demo) · [Architecture](#architecture) · [Verification](#verification) · [Portfolio presentation](docs/portfolio.md)

| Area | Implemented features |
| --- | --- |
| Storefront | Responsive catalogue with search and filters, product galleries, cart, wishlist and customer accounts |
| Editorial discovery | Published Lookbooks linked to purchasable products, plus recently viewed history across guest and signed-in sessions |
| Checkout | Server-side quotes, variant stock checks, coupons, cash on delivery and optional Razorpay test or live configuration |
| Store operations | Catalogue and collection management, inventory adjustments and history, orders, customer management, reviews and editable store content |
| Back-in-stock | Variant subscriptions, queued delivery, retry status and manual handling from the admin dashboard |

## Architecture

| Layer | Tools and responsibilities |
| --- | --- |
| Browser | React, TypeScript, Vite, React Router, Tailwind CSS and Motion. TanStack Query handles server data. Zustand manages client state. React Hook Form and Zod validate forms. |
| API | Python, FastAPI, Pydantic and SQLAlchemy. Routers handle catalogues, accounts, checkout and administration. Alembic versions the schema. |
| Persistence | MySQL 8.4 stores accounts, catalogue, inventory, order snapshots, payment events and the notification queue. |
| Verification | pytest exercises the API against MySQL. Playwright covers shopper and operator workflows in the browser. |

```mermaid
flowchart LR
    Shopper["Shopper or store operator"] --> React["React storefront and admin"]
    React -->|"Same-origin REST requests"| Proxy["Vite in development / nginx in Compose"]
    Proxy --> API["FastAPI routers and background workers"]
    API -->|"SQLAlchemy transactions"| DB[("MySQL 8.4")]
    Migration["Alembic migrations"] --> DB
    API -.->|"When configured"| Payment["Razorpay"]
    API -.->|"When configured"| SMTP["SMTP relay"]
    API --> Uploads["Local uploads or optional Cloudinary"]
```

### Database design

The diagram shows the main relationships. Products have size and colour variants, with stock tracked per variant. An order may be placed as a guest and stores a snapshot of the purchased SKU, size, colour and price. Lookbooks link to products through an ordered join table. Restock subscriptions target a particular variant.

```mermaid
erDiagram
    ROLE ||--o{ USER : authorizes
    USER o|--o{ ORDER : places
    USER ||--o{ RECENTLY_VIEWED : records
    PRODUCT ||--o{ RECENTLY_VIEWED : appears_in
    PRODUCT ||--o{ VARIANT : offers
    VARIANT ||--o| INVENTORY : tracks_stock
    VARIANT ||--o{ INVENTORY_TRANSACTION : records
    ORDER ||--o{ ORDER_ITEM : contains
    VARIANT ||--o{ ORDER_ITEM : identifies
    ORDER ||--o| PAYMENT : tracks
    PAYMENT ||--o{ PAYMENT_EVENT : records
    LOOKBOOK ||--o{ LOOKBOOK_PRODUCT : curates
    PRODUCT ||--o{ LOOKBOOK_PRODUCT : appears_in
    VARIANT ||--o{ RESTOCK_SUBSCRIPTION : targets
```

### Authentication and API

Passwords are hashed with Argon2. The API issues short-lived JWT access tokens and rotates refresh tokens in an HTTP-only cookie. Customer and admin permissions are checked server-side. Development Swagger is available at [`/api/docs`](http://127.0.0.1:5173/api/docs).

| API group | Representative endpoints under `/api` |
| --- | --- |
| Catalogue | `GET /products`, `GET /products/{slug}`, `GET /storefront` |
| Authentication | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout` |
| Account | `GET /account`, `GET/PUT /account/cart`, `GET/PUT /account/wishlist`, `GET /orders` |
| Checkout | `POST /checkout/quote`, `POST /checkout/orders`, `POST /checkout/verify` for Razorpay capture verification |
| Administration | `GET /admin/metrics`, `GET/POST /admin/products`, `PATCH /admin/inventory/{variant_id}`, `GET /admin/orders` |

## Local services

| Service | URL |
| --- | --- |
| Storefront | http://127.0.0.1:5173 |
| Store admin | http://127.0.0.1:5173/admin/login |
| API health through storefront proxy | http://127.0.0.1:5173/api/health |
| Swagger through storefront proxy (development) | http://127.0.0.1:5173/api/docs |
| API version through storefront proxy | http://127.0.0.1:5173/api/version |
| Sitemap | http://127.0.0.1:5173/sitemap.xml |

The local setup script checks ports before choosing them. If it chooses a different port, use the values recorded in `.env`.
Vite proxies same-origin API requests using `STORE_DEV_API_ORIGIN` in the ignored `frontend/.env.local`, then `API_ORIGIN`, then its 8000 default. Set the override to the port of the current worker when multiple workers exist. The production reverse proxy routes directly to the private API service.

## Windows development

Prerequisites are Node.js 24 with npm, Python 3.12 and MySQL Server 8.4. If MySQL Server is missing, install it with `winget install --id Oracle.MySQL -e`. Set the environment variable `DEVIL_MYSQL_BIN` to the path of `mysqld.exe` if installed outside Oracle’s default directory. The bundled setup creates a private, loopback-only instance in `.run/mysql` using the installed MySQL executable.

From the workspace root in PowerShell:

```powershell
python -m venv backend/.venv
backend/.venv/Scripts/python -m pip install -r backend/requirements.txt
backend/.venv/Scripts/python backend/local_setup.py
Push-Location backend
.venv/Scripts/python -m alembic upgrade head
.venv/Scripts/python -m app.seed
Pop-Location
npm --prefix frontend ci
```

Start the API in one terminal from the workspace root:

```powershell
$apiPort = ((Get-Content .env | Where-Object { $_ -like 'API_PORT=*' }) -split '=',2)[1]
Set-Location backend
.venv/Scripts/python -m uvicorn app.main:app --host 127.0.0.1 --port $apiPort
```

Start the storefront in a second terminal from the workspace root:

```powershell
$apiPort = ((Get-Content .env | Where-Object { $_ -like 'API_PORT=*' }) -split '=',2)[1]
$frontPort = ((Get-Content .env | Where-Object { $_ -like 'FRONTEND_PORT=*' }) -split '=',2)[1]
$env:API_ORIGIN = "http://127.0.0.1:$apiPort"
npm --prefix frontend run dev -- --host 127.0.0.1 --port $frontPort --strictPort
```

For an existing MySQL server, copy `.env.example` to `.env`, configure its `DATABASE_URL`, create the `devil_store` schema and an application account with permissions on that schema, and choose available ports. Give `JWT_SECRET` at least 32 randomly generated bytes and set development account passwords before seeding. Run the dependency, migration, seed and start commands above, skipping `local_setup.py`. Rotate or create production administrator credentials with `python -m app.provision_admin` from `backend`.

## Development accounts

| Account | Email | Password |
| --- | --- | --- |
| Store operator | admin@devilstore.test | `DEV_ADMIN_PASSWORD` in `.env` |
| Customer | customer@devilstore.test | `DEV_CUSTOMER_PASSWORD` in `.env` |

The Windows bootstrap generates random passwords and writes them to the ignored root `.env`. Read them locally from the matching variables in the table. Keep them out of shell transcripts, screenshots and recordings. With a manually configured deployment, generate distinct passwords in your password manager and set these variables before running the seed. The seed hashes passwords before storing them and preserves existing account passwords on reruns.

On an existing development database, register a new fictional customer through the storefront or run `python -m app.provision_admin` from `backend` for a new fictional operator. The administrator command prompts for the password privately and refuses to overwrite an existing email address. Use a disposable demo database whenever showing inventory, orders or customer records to others.

The sample coupon `DEVIL10` gives 10% off qualifying orders of ₹999 and above. Standard shipping is free at ₹1,999 by default.

## Portfolio demo

Use a development installation with `RAZORPAY_MODE=disabled` and blank SMTP settings. Leave `CLOUDINARY_URL` blank for local uploads. The existing checkout supports **cash on delivery** without a payment gateway. Use fictional details and a disposable database for demonstrations that change stock or orders.

1. Browse the catalogue, filter to a size, visit a second item and return via **Recently viewed**. Open **Lookbook** and follow a product link.
2. Place a fictional COD order. Show the order confirmation, then view the order and its variant stock in the admin dashboard.
3. For the restock queue, set a disposable variant to zero stock, subscribe as the demo customer, then set that exact variant above zero in **Admin → Inventory**. Show **Pending** and **Queued** in **Back-in-stock**. On the demo database, **Mark as sent** demonstrates how an operator records a manual notification. Leave the row queued if you want to show its pre-delivery state.

The offline preview below renders the actual restock message with fictional data and intercepts delivery in that process. It prints a **DEMO** preview in the terminal without accessing MySQL or an SMTP server.

```powershell
backend/.venv/Scripts/python backend/preview_restock_email.py
```

For an interview walkthrough of online payment behavior, use the existing tests with a simulated provider. These show capture verification, provider failure and rollback, and expiry or cancellation of an unpaid reservation. The storefront has no simulated online checkout switch.

```powershell
Push-Location backend
.venv/Scripts/python -m pytest -v -k "razorpay_signature_and_capture_gate or provider_error_rolls_back_inventory_and_order or abandoned_reservation_expires_once or cod_quote_payment_stock_and_cancellation"
Pop-Location
```

See [the presentation guide](docs/portfolio.md) for a recording sequence, screenshot list and recruiter copy.

## Lookbooks, recently viewed products, and back-in-stock notifications

For an existing installation, run Alembic through the current head before starting the API. Migration `0003` adds the portfolio features and `0004` adds payment events, reconciliation and checkout request fingerprinting. The optional editorial seed links to existing products and imagery. It runs only when the lookbook table is empty.

```powershell
Set-Location backend
.venv/Scripts/python -m alembic upgrade head
.venv/Scripts/python -m app.seed_lookbooks
```

- Open **Lookbook** from the storefront Shop menu or footer. In **Admin → Lookbooks**, create an outfit, pick or upload a campaign image, select and order its products, and publish it. Lower display-order values appear first.
- Open **Recently viewed** from the Shop menu or from the product-page history shelf. Guest history is stored on the device. When a customer signs in, the browser merges it into their account and keeps the 12 most recent distinct views. Archived catalogue products are hidden.
- Select a sold-out size to request a restock email. Configure `SMTP_HOST`, `SMTP_PORT`, and `SMTP_FROM` for a relay that supports STARTTLS, with `SMTP_USERNAME` and `SMTP_PASSWORD` if needed. Set `SITE_URL` to the public storefront URL and restart the API after changing settings. The API checks the durable delivery queue every 15 seconds, retries relay failures, and records accepted messages. **Admin → Back-in-stock** shows subscriptions waiting for stock, queued deliveries and sent notifications. With SMTP unconfigured, queued subscriptions stay visible for manual follow-up. Use **Mark as sent** after notifying a subscriber directly.

Only an in-app stock change from zero to positive queues a notification for the matching active option. The worker rechecks availability before sending. SMTP acceptance confirms handoff to the relay. Inbox placement and the rare case where an SMTP connection fails after accepting a message depend on the relay.

| Feature | API under `/api` |
| --- | --- |
| Public lookbooks | `GET /lookbooks`, `GET /lookbooks/{slug}` |
| Lookbook management | `GET/POST /admin/lookbooks`, `GET/PUT/DELETE /admin/lookbooks/{id}` |
| Account history | `GET/POST /account/recently-viewed` |
| Subscribe to a variant | `POST /products/{product_id}/variants/{variant_id}/restock-subscriptions` |
| Notification management | `GET /admin/restock-subscriptions`, `POST /admin/restock-subscriptions/{id}/mark-sent` |

Migration `0003` creates `lookbooks`, `lookbook_products`, and `restock_subscriptions` and adds fractional-second precision to `recently_viewed_products.created_at`.

### Premium feature change list

- **New backend files** · `backend/app/history.py`, `backend/app/lookbooks.py`, `backend/app/seed_lookbooks.py`, `backend/app/stock_notifications.py`, `backend/migrations/versions/0003_premium_store_features.py`, `backend/tests/test_premium_features.py`.
- **Updated backend files** · `backend/app/account.py`, `backend/app/admin.py`, `backend/app/catalog.py`, `backend/app/main.py`, `backend/app/models.py`, `backend/app/orders.py`.
- **New frontend files** · `frontend/src/admin-features.tsx`, `frontend/src/admin-ui.tsx`, `frontend/src/lookbook.tsx`, `frontend/src/recent.tsx`, `frontend/src/restock-form.tsx`, `frontend/tests/premium-features.spec.ts`.
- **Updated frontend files** · `frontend/src/admin.tsx`, `frontend/src/data.ts`, `frontend/src/layout.tsx`, `frontend/src/main.tsx`, `frontend/src/product-choices.tsx`, `frontend/src/product.tsx`, `frontend/src/style.css`, `frontend/src/ui.tsx`, `frontend/vite.config.ts`.
- **Documentation** · `README.md`.

## Order operation

The API prices every order from current product, coupon, tax and shipping records. It locks inventory rows before committing stock changes, stores order item snapshots and uses a checkout request key to recover a submitted order after a retry. Cancelling an eligible order restores stock once. Mark COD delivered once cash collection has been recorded. The admin order detail can print an order invoice with the purchase snapshot.

Razorpay starts disabled. Use `RAZORPAY_MODE=test` with test credentials and automatic capture in staging. The server creates an INR order, validates the Checkout signature and account ownership, and fetches the captured payment before confirmation. Configure a separate `RAZORPAY_WEBHOOK_SECRET` and subscribe to `payment.captured` at the public HTTPS endpoint `/api/checkout/razorpay-webhook`. The application checks the raw signature, records event IDs, and binds each provider payment ID to one local order. Checkout retries use the same request key and reject changed inputs. [Razorpay Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) · [Webhook delivery](https://razorpay.com/docs/webhooks/)

The API checks aged online reservations once a minute and releases stock after 30 minutes only after verifying that the provider order remains unpaid. Closing the payment window leaves the order available to retry during that window. Late captures after release go to **Payment review** without taking stock or entering fulfilment. Full Razorpay refunds use a stable operation key. Operations staff must recheck pending refunds and reconcile failed, partial, dashboard-initiated or cash refunds separately. An unresolved refund blocks fulfilment progression. Verify capture, webhook replay, delayed capture and refund settlement using merchant test keys before enabling live mode. [Razorpay refund idempotency](https://razorpay.com/blog/payment-gateway-webhooks-india/)

Password reset uses `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `SMTP_USERNAME` and `SMTP_PASSWORD`. In Windows development without SMTP, reset links appear in the ignored `.run/reset-outbox.txt` file. Treat links in that file as temporary passwords. Newsletter and contact submissions are stored in MySQL and visible in Website content. Connect an email platform separately to send marketing messages.

Admin uploads accept JPEG, PNG and WebP. Images are validated and transcoded to WebP. By default the API serves local files in `backend/uploads`. Configure `CLOUDINARY_URL` to upload to Cloudinary. See [artwork notes](docs/imagery.md) for the demo asset provenance.

## Container deployment

On a fresh checkout, copy `.env.example` to `.env` and set the MySQL and JWT values, `SITE_URL`, `CORS_ORIGINS`, and a free `FRONTEND_PORT`. Use URL-safe values for the database password because it is embedded in the DSN. To seed demo accounts, use `APP_ENV=development` and set the two development passwords first. Validate the Compose configuration with `docker compose config --quiet`, then run `docker compose up --build -d`. The API container runs migrations and seeds on startup. The MySQL and uploads volumes persist across container replacements. Only the reverse proxy binds a loopback port on the host.

For a public deployment, configure your hostname and HTTPS ingress, set `APP_ENV=production`, point `SITE_URL` and `CORS_ORIGINS` to your actual HTTPS origin, and provision an administrator with `docker compose exec api python -m app.provision_admin`. Set up SMTP before enabling password reset, add production merchant and support details, replace demo catalogue imagery and sample reviews, and configure live payment and fulfilment services. Establish database backups, structured monitoring and distributed rate limiting if deploying multiple API workers. The included limiter is process-local. Validate the merchant’s order invoice, policies and tax configuration against their business requirements before accepting real orders. Delivery dates currently use PIN-based estimates. Shipment status is managed by staff in the dashboard.

### Vercel Services

For the single-project layout, import the GitHub repository with the **Services** preset and use the repository root. The root [`vercel.json`](vercel.json) declares `frontend` (Vite, `npm ci`, `npm run build`, `dist`) and `backend` (FastAPI, `app.main:app`, Python 3.12). Choose Node.js 24.x for the frontend. Git-triggered deployments are disabled.

Public requests under `/api` go to FastAPI with the original path and query string. FastAPI also serves `/robots.txt` and `/sitemap.xml`. Vite serves all other paths, with a SPA fallback for nested browser routes. The browser uses relative `/api` requests on the same origin. Leave `VITE_API_ORIGIN` unset. The services require no private binding. [Vercel Services routing](https://vercel.com/docs/services/routing)

| Scope | Vercel settings |
| --- | --- |
| Required | `APP_ENV=production`, `DATABASE_URL` for the external managed MySQL database, `JWT_SECRET` with at least 32 characters, `SITE_URL` as the canonical HTTPS origin, and `CORS_ORIGINS` with the same origin plus any additional exact permitted HTTPS origins. Set `RAZORPAY_MODE=disabled` for a COD-only demo. |
| Persistent uploads | Enable **Access to System Environment Variables** so the runtime exposes `VERCEL=1`. The API can start without `CLOUDINARY_URL`. Uploads return HTTP 503 until Cloudinary is configured, and the runtime skips local upload-directory creation and mounting. To enable uploads, add the Cloudinary connection string as a Vercel secret. |
| Optional payment and email | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are required if enabling online payments with `RAZORPAY_MODE=test` or `live`. For SMTP use `SMTP_HOST`, `SMTP_FROM`, `SMTP_PORT`, `SMTP_TLS_MODE`, and, where required, `SMTP_USERNAME` and `SMTP_PASSWORD`. |
| Leave unset | `VITE_API_ORIGIN`, `DEV_ADMIN_PASSWORD`, and `DEV_CUSTOMER_PASSWORD`. Docker and local Vite variables such as `MYSQL_ROOT_PASSWORD`, `MYSQL_PASSWORD`, `API_PORT`, `FRONTEND_PORT`, and `STORE_DEV_API_ORIGIN` are for the local setup. Keep `TRUST_PROXY_CLIENT_IP=false` unless a trusted ingress specifically sets and overwrites the header expected by the API. |

Run `alembic upgrade head` against the managed database from a trusted terminal or release job before deploying. Run `python -m app.seed` to provision roles on a fresh production database, then `python -m app.provision_admin` to create an administrator. Both commands run from `backend`. The production seed only adds roles. Add merchandise through the admin interface or import a reviewed catalogue separately. Keep Preview on a separate database and explicitly allow only the preview origins you use. Confirm TLS, reachability, and connection limits with the database provider.

Bundled images under `/images/` ship with the frontend. Move any existing `/uploads/` files to Cloudinary and update their catalogue or content references before cutover. Vercel's default 4.5 MB request-body limit is below the application's 8 MB image limit, including multipart overhead. On an eligible plan, the large-body opt-in can preserve the current application limit. [Vercel Functions limits](https://vercel.com/docs/functions/limitations)

Request-scoped Functions cannot reliably keep the in-process polling loops alive. On a trusted worker host, schedule `python -m app.worker` from `backend` with the same managed database and the relevant provider settings. Each invocation processes a bounded batch using the existing retry and locking rules and exits nonzero on an unexpected error. Configure the scheduler to avoid overlapping runs and alert on failures. No public job endpoint is required. Keep online payments disabled until reconciliation is operational. With SMTP unset, the admin restock queue continues to support manual handling. Verify SMTP transport and request-scoped password reset delivery separately before offering it. [Vercel background workloads](https://vercel.com/kb/guide/background-workers-on-vercel)

### Standalone Vercel frontend

In the Vercel dashboard select **Add New → Project**, connect GitHub and import `Abhishek-6405/thedevilstore`. Use these settings before clicking **Deploy** yourself.

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Root directory | `frontend` |
| Framework preset | Vite |
| Node.js version | 24.x |
| Install command | `npm ci` |
| Build command | `npm run build` |
| Output directory | `dist` |

[`frontend/vercel.json`](frontend/vercel.json) records the build settings and sends browser routes such as `/lookbook/after-dark-uniform` to the SPA entry point. Requests for API endpoints, uploads and static assets stay outside the SPA fallback. Git pushes do not trigger automatic Vercel deployments. Use the dashboard to create a deployment when ready.

The only frontend environment variable is `VITE_API_ORIGIN`. Once FastAPI is reachable over HTTPS, set it to the API origin with no `/api` suffix under **Settings → Environment Variables → Production**, then deploy again. Set a separate Preview value only if there is an appropriate backend and exact origin allowlist for that preview. Vite embeds this value in the public JavaScript, so use it only for the URL.

Leave `VITE_API_ORIGIN` unset while the backend is unavailable. The frontend can build and serve its static assets and routes, while API-backed features require FastAPI. This configuration adds no Vercel API rewrites. The FastAPI sitemap and robots endpoints are also unavailable at the Vercel frontend origin until hosting for them is configured.

For a direct browser connection to FastAPI, add the exact frontend HTTPS origin to backend `CORS_ORIGINS` and set backend `SITE_URL` to the public storefront origin. For sign-in to persist across reloads, use same-site HTTPS domains for the storefront and API, or configure same-origin proxying once the real backend URL is available. The backend's current `SameSite=Strict` refresh cookies cannot maintain a session between unrelated sites. Configure all database and service credentials on the backend host.

Local development still uses the Vite proxy when `VITE_API_ORIGIN` is unset. To test a hosted API locally, copy [`frontend/.env.example`](frontend/.env.example) to the ignored `frontend/.env.local` only if that file does not already exist, or set `VITE_API_ORIGIN` in the shell. Keep the existing `STORE_DEV_API_ORIGIN` setting for local FastAPI.

### Production configuration and launch gates

| Scope | Variables |
| --- | --- |
| Required API settings | `APP_ENV=production`, `DATABASE_URL` for a direct deployment, `JWT_SECRET` generated separately for production with at least 32 characters, `SITE_URL` as the canonical HTTPS origin without a trailing slash, and `CORS_ORIGINS` as a comma-separated list of exact allowed HTTPS origins including `SITE_URL`. In Compose the application DSN is built from the database settings. |
| Required for bundled MySQL | `MYSQL_PASSWORD` and `MYSQL_ROOT_PASSWORD` with separate generated values. Use a URL-safe app password with the Compose DSN. `FRONTEND_PORT` sets the loopback port connected to the edge. |
| Payment | `RAZORPAY_MODE=disabled` until checkout is signed off. For enabled modes set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and a distinct `RAZORPAY_WEBHOOK_SECRET`. Run `test` in staging. `live` requires production and live merchant keys. |
| Transactional email | `SMTP_HOST`, `SMTP_FROM`, `SMTP_PORT`, `SMTP_TLS_MODE=starttls` (typically 587) or `implicit` (typically 465). Set both `SMTP_USERNAME` and `SMTP_PASSWORD` if authentication is required. Configure sender-domain DNS and validate delivery using a controlled test mailbox. |
| Proxy and media | Enable `TRUST_PROXY_CLIENT_IP` only on a private backend accessible through an ingress that overwrites `X-Store-Client-IP`. Compose's nginx overwrites it. Configure trusted real client IPs at the edge and apply shared edge rate limiting before scaling workers. Use `CLOUDINARY_URL` only if hosting uploads there. |
| Local only | `DEV_ADMIN_EMAIL`, `DEV_ADMIN_PASSWORD`, `DEV_CUSTOMER_EMAIL`, `DEV_CUSTOMER_PASSWORD`, `API_PORT` and `STORE_DEV_API_ORIGIN`. Use fresh production administrator credentials and keep development passwords out of the hosting environment. |

MySQL and the API belong on a private network. Publish the storefront over HTTPS with a canonical host redirect, HSTS, request limits, monitoring, and redacted access logs. Neither the API process nor the frontend needs MySQL root credentials. Keep configuration in the hosting secret store. Provision production roles and administrators before importing a merchant catalogue. Startup in production seeds roles only. An existing demo database still contains demo rows, so review data and rotate any reused credentials before importing it.

Inventory and quote requests validate an Indian six-digit PIN and present a regional estimate. The PIN prefix does not prove a carrier serves that location. Staff update shipment status manually. There are currently no stored carrier tracking fields, label generation, carrier events, or live serviceability checks. Confirm serviceability, fulfilment ownership, returns, and the tracking communication process before accepting orders.

Email delivery uses verified TLS, records SMTP acceptance, and retries restock messages using the persisted queue. A stable Message-ID and locked subscription row make normal processing idempotent. If the relay accepts DATA but the connection drops before acknowledgement, SMTP alone cannot guarantee exactly-once delivery. Manual status remains available without a relay.

Product and Lookbook pages set metadata in the React client. Crawlers that render JavaScript can read it. Preview bots that only fetch the SPA shell can see generic Open Graph metadata, and unknown browser paths use a client-side 404 screen with an HTTP 200 shell. Check the final domain with your crawler and social preview tools.

The image upload path accepts JPEG, PNG and WebP and uses Pillow for decoding and conversion. The dependency scan still flagged CVE-2026-137940 in Pillow 13.0.0. The affected ImageMath function is outside the application upload path. Recheck the advisory and upgrade to a patched release when it becomes available through your package index. [Pillow advisory](https://github.com/python-pillow/Pillow/security/advisories/GHSA-rr9w-vmjp-9cg9)

### Database backup and restoration

Use managed MySQL encrypted snapshots and binary-log point-in-time recovery for the production database. For a portable logical backup, run a consistent InnoDB dump outside the repository. Keep the backup and MySQL client credential file on an encrypted, access-controlled volume. Use a dedicated backup identity and avoid schema changes during the dump. [MySQL 8.4 mysqldump reference](https://dev.mysql.com/doc/refman/8.4/en/mysqldump.html)

```sh
umask 077
mysqldump --defaults-extra-file=/secure/backup-client.cnf --single-transaction --quick \
  --no-tablespaces --set-gtid-purged=OFF --result-file=/secure/devil_store.sql devil_store
mysql --defaults-extra-file=/secure/restore-client.cnf devil_store_restore < /secure/devil_store.sql
```

Precreate the restore database on an isolated MySQL instance and redirect an isolated API to it with email and payment delivery disabled. Check Alembic head, table counts, inventory, order and payment references, and account and checkout smoke flows before approving the backup. Back up the uploads volume or media storage separately, and verify that restored URLs still resolve. Define the retention window, recovery-point and recovery-time objectives, and run a timed restore drill before launch. Never overwrite the live database during a drill.

## Verification

Run against a disposable development database with payments and SMTP disabled. These tests create account and order records. Apply migrations and seed the fixture products and demo accounts before running the suite.

```powershell
Push-Location backend
.venv/Scripts/python -m pip install -r requirements-dev.txt
.venv/Scripts/python -m alembic current
.venv/Scripts/python -m alembic check
.venv/Scripts/python -m pytest -q
Pop-Location
npm --prefix frontend run build
Push-Location frontend
npx playwright install chromium
npm test
Pop-Location
```

Playwright expects an already running storefront. Set `TEST_BASE_URL` for an alternate local port and `TEST_CHROMIUM_PATH` to use an existing Chrome or Edge executable. Set `TEST_ADMIN_EMAIL` and `TEST_ADMIN_PASSWORD` from the demo operator account in your private environment before running `npm test` so that the admin cases run. pytest uses the development accounts from `.env`. The automated suite verifies signature and capture behavior with a simulated provider response. Provider sandbox verification requires separate Razorpay test credentials.

