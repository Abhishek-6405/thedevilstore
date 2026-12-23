# The Devil Store portfolio presentation

## Repository description

Full-stack streetwear storefront and admin dashboard built with React, TypeScript, FastAPI and MySQL. Includes editorial Lookbooks, inventory-aware checkout and variant restock notifications.

## Project overview

The Devil Store explores how an independent fashion label can combine editorial shopping with day-to-day store operations. A shopper can discover an outfit, open the products featured in it, select sizes and submit an order. The operator can manage what appears in the storefront, see the order, adjust variant stock and monitor restock requests in the same application.

The storefront uses React and TypeScript with Tailwind CSS, Motion, TanStack Query and Zustand. The Python backend exposes REST APIs through FastAPI and stores data in MySQL using SQLAlchemy and Alembic. The test suite covers transaction and authentication behavior with pytest and full browser flows with Playwright.

## Engineering discussion

| Challenge | Implementation | Where to start |
| --- | --- | --- |
| Two customers attempt to buy the last unit | The API locks variant inventory and calculates prices, coupons and shipping inside the checkout flow. A request key lets a retry recover the original order. | [Checkout and inventory](../backend/app/orders.py) |
| A payment callback arrives twice or after stock has been released | The API checks ownership and the capture response, records provider event IDs and routes late captures to payment review. Backend tests use a simulated provider. | [Payment and checkout tests](../backend/tests/test_launch_controls.py) |
| Guest browsing history must carry into an account | Browser history merges with account history as a bounded, ordered set of product views. Inactive products are filtered from the results. | [Browser history](../frontend/src/recent.tsx) · [Account API](../backend/app/account.py) |
| Restocking one option must alert the right shoppers | A zero-to-positive change queues the exact variant. The worker checks availability, retries failures and records relay acceptance. Operators can inspect the queue in the admin dashboard. | [Restock API and worker](../backend/app/stock_notifications.py) |
| Editorial content needs to stay editable | Published Lookbooks join curated products through an ordered association. Operators can edit the title, cover and product order in the admin interface. | [Lookbook API](../backend/app/lookbooks.py) |
| Admin permissions must survive direct API access | The backend checks roles, hashes passwords and rotates refresh tokens. Tests cover authorization, session rotation and invalidation. | [Authentication](../backend/app/auth.py) |

## Screenshot checklist

- Desktop homepage with the full editorial hero and navigation.
- Mobile catalogue with an active size filter and readable cards.
- Product gallery with a selected variant and stock state.
- Published Lookbook detail with its linked products.
- COD confirmation with a fictional order and address.
- Admin overview and variant inventory page using demo data.
- Back-in-stock queue showing a fictional pending or queued subscription.

Capture only demo data. Crop account details and order references where they add no context. Review every frame for browser autofill, credentials, customer details and terminal output before posting. Keep raw captures in the ignored `.run` directory until approved for public use. See [imagery provenance](imagery.md).

## Demo video checklist

1. Open with the shopper experience and the storefront's collection browsing.
2. Follow a Lookbook product, select a size and place a fictional COD order.
3. Show the order and variant inventory in the admin dashboard.
4. Show a product view reappearing in **Recently viewed** and a sold-out variant moving from **Pending** to **Queued** after restocking.
5. Display the offline restock preview with the **DEMO** heading. If discussing online payments, show the relevant test output and identify the provider as simulated.
6. Close on the architecture diagram and point to the local setup and test instructions.

Follow [the local demo instructions](../README.md#portfolio-demo). Payment demos use COD or simulated backend responses. Shipping uses PIN-based estimates and manually updated status. The local email preview intercepts message delivery.

## Recruiter introduction

> I built a full-stack streetwear store with two workflows: shopping and store operations. I can walk through how an editorial Lookbook leads to a purchase, then show how the admin dashboard manages the order, inventory and variant restock queue. The engineering work I’d highlight is preventing overselling during concurrent checkout and testing how the backend handles payment retries and delayed captures.

## ATS-friendly résumé entry

**The Devil Store | Full-Stack E-commerce Portfolio Project**

- Built a responsive fashion storefront and admin dashboard using React, TypeScript, Tailwind CSS, Python and FastAPI. Implemented REST APIs and role-based authentication with JWTs and refresh-token rotation.
- Modeled product variants, inventory, orders and notifications in MySQL using SQLAlchemy and Alembic. Implemented transaction-safe inventory management, idempotent checkout and server-side Razorpay payment verification.
- Built Lookbooks, guest-to-account browsing history and back-in-stock workflows. Verified customer, admin, payment and inventory scenarios with pytest and Playwright.
