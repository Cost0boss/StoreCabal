# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**StoreCabal (CABAL Revolution Stock Portal)** is a multi-supplier game item inventory, FIFO sales queue, and public storefront application for **CABAL Revolution**.

- **Frontend:** React 18 + Vite + Tailwind CSS (`frontend/`) deployed to GitHub Pages via `.github/workflows/deploy.yml`.
- **Primary Backend:** Cloudflare Workers + D1 SQLite (`worker/src/index.js`, `worker/schema.sql`).
- **Alternative / Legacy Backend:** Google Apps Script + Google Sheets (`backend/Code.gs`).
- **Offline / Demo Mock:** In-browser `localStorage` backend (`frontend/src/services/mockBackend.js`), automatically active when `VITE_API_URL` is empty.

---

## Repository Structure

```text
StoreCabal/
├── .github/workflows/deploy.yml   # GitHub Pages CI/CD (builds frontend/ with VITE_API_URL)
├── backend/Code.gs                # Google Apps Script backend (kept in sync with API contract)
├── docs/ARCHITECTURE.md           # Deep dive on FIFO queue, warehouse lots, locking & auth
├── worker/
│   ├── schema.sql                 # Cloudflare D1 SQLite schema + seed settings/items
│   ├── wrangler.toml              # Worker name ("store-cabal-api") & D1 binding ("DB")
│   └── src/index.js               # Cloudflare Worker API handlers
└── frontend/
    ├── vite.config.js             # base: './' (relative assets for GitHub Pages subpath)
    ├── tailwind.config.js         # Custom CABAL palette (ink, gold, arcane, blood, bone, ash) & keyframes
    └── src/
        ├── App.jsx                # Root router: Storefront (public), Login (#/login), Admin/Supplier tabs
        ├── index.css              # Dark theme styles, .card/.card-hover, .skeleton shimmer, reduced-motion
        ├── context/AuthContext.jsx
        ├── services/
        │   ├── api.js             # Unified POST JSON client, short-lived read memo cache, TopProgress counter
        │   └── mockBackend.js     # Full client-side simulation mirroring Worker API
        ├── utils/
        │   ├── format.js          # GAME_NAME, RANK_OPTIONS/STYLE, sortCategories, STATUS_LABEL/STYLE, fmt*
        │   ├── image.js           # compressImage() (keeps <=256px icons lossless, compresses large shots)
        │   ├── variant.js         # EX 1-8, +1..+20, 1-3 รู builders & norm()
        │   └── priceText.js       # ราคาตั้งตลาด: buildPriceText() LINE message builder + copyText() with execCommand fallback
        ├── components/
        │   ├── ui.jsx             # Card, Button, Badge, Stat, Confirm, ErrorBox, Toast, QtyInput, Spinner skeletons
        │   ├── Layout.jsx         # App shell, navigation bar, mobile bottom nav
        │   ├── ImagePicker.jsx    # File upload + URL input with client compression
        │   ├── ItemVisual.jsx     # Compact framing for pixel/small icons vs cover photos
        │   ├── FlowSteps.jsx      # 3-step supplier workflow stepper
        │   ├── Splash.jsx         # Booting auth check screen
        │   └── TopProgress.jsx    # Global top progress bar driven by in-flight API calls
        └── pages/
            ├── Storefront.jsx     # Public catalog, variant/price selector, credit gallery, order copy modal
            ├── Login.jsx          # Portal login (#/login, #/admin, ?login, ?admin)
            ├── Account.jsx        # User profile & password change
            ├── PriceBoard.jsx     # "ราคาตลาด" tab (admin + supplier): ONE shared board of categories/items/prices (all accounts edit it) + copy text for LINE + public link
            ├── PricePublic.jsx    # Public read-only price list at #/price (no login, no editor identity)
            ├── admin/             # Overview, Fulfillment (FIFO/lots), Orders, MasterItems, StorefrontAdmin, UsersAdmin, Logs
            └── supplier/          # Dashboard, AddStock, Enqueue, MyStock
```

---

## Common Commands

### Frontend (run from repo root or `frontend/`)
```bash
# Development server (uses mockBackend.js if frontend/.env has no VITE_API_URL)
npm --prefix frontend run dev

# Production build (always verify zero errors before committing)
npm --prefix frontend run build

# Preview production build
npm --prefix frontend run preview
```

### Cloudflare Worker & D1 (`worker/`)
```bash
# Run local Worker dev server
npm --prefix worker run dev

# Deploy Worker to Cloudflare
npm --prefix worker run deploy

# Apply SQLite schema to D1 (local / remote)
npm --prefix worker run db:init:local
npm --prefix worker run db:init:remote
```

---

## Architecture & Critical Conventions

### 1. API Contract & Backend Parity
- All API calls in `frontend/src/services/api.js` use `POST` with `Content-Type: text/plain;charset=utf-8` (avoids CORS preflight for Apps Script compatibility) and body:
  ```json
  { "action": "<route_name>", "payload": {}, "token": "<session_token>" }
  ```
- Response shape: `{ "ok": true, "data": ... }` or `{ "ok": false, "error": "...", "code": "..." }`.
- Whenever changing an API payload, route, or response shape, keep **all implementations in sync**:
  1. `worker/src/index.js` (production API)
  2. `frontend/src/services/mockBackend.js` (mock mode & local dev)
  3. `backend/Code.gs` (if Google Sheets compatibility is maintained)
- `api.js` caches `public_catalog` (5s), `master_items` (10s), and `variants` (10s) in memory; mutating calls must chain `.then(bust(...))` so UI refreshes cleanly.

- **Price board (`price_board_get` / `price_board_save`, table `price_boards`):** **one shared JSON board** (single row `user_id = 'SHARED'`) that every logged-in admin/supplier edits; last write wins, so the editor polls every 15s and reloads others' changes while it has nothing unsaved. Implemented in the Worker (D1) and `mockBackend.js` only — **intentionally not in `backend/Code.gs`**. After deploying, run `npm --prefix worker run db:init:remote` to create the table (idempotent). The old per-user rows and the short-lived `price_shares` table (if it was created) are no longer used. Keep the sanitize limits (30 categories, 100 items each, 80-char names) identical in Worker and mock.
- **Public price page (`#/price`, `PricePublic.jsx`):** fixed URL, always on. The public route `price_public` needs no login and returns **only** sections/opts/updated_at — the board never records who edited it, and no `user_id`/`username`/`shop_name` is exposed (same privacy rule as the storefront). `App.jsx` resolves this hash before the auth/login branches; legacy `#/price/<32-hex>` links still open the same page.

### 2. Inventory Lifecycle, Lots & FIFO Queue
- **Stock statuses:** `STOCKED` (warehouse, not queued) → `AVAILABLE` (live in sales queue) → `RESERVED` (held for order) → `SOLD` (completed) or `WITHDRAWN` (removed by supplier).
- **Lots (`lot_id`, `queued_at`):** Enqueueing moves selected `STOCKED` items into `AVAILABLE` together as one lot. Queue order uses `queued_at` (or `created_at` fallback) ASC, then row order ASC.
- **Variants (`has_custom_option`):**
  - Plain items (`has_custom_option = false`) can be added in bulk (`MAX_QTY_PER_ADD = 200`).
  - Variant items (`has_custom_option = true`) combine **EX (`1–8`)**, **Plus (`+1–+20`)**, and **Slots (`1–3 รู`)** via `buildVariant()` in `frontend/src/utils/variant.js`.
  - Backend and frontend normalize variant keys with `norm()` (lowercase, collapsed whitespace, trimmed) so matching variants share the same queue.
- **Pricing (`price_cost` vs `base_price`):**
  - Each `stock_items` row may carry its own `price_cost` (custom per-merchant / per-variant price).
  - Effective selling price is `price_cost > 0 ? price_cost : master_items.base_price`. `0` displays as "สอบถาม" / "ทักสอบถามราคากับพ่อค้า".

### 3. Storefront Privacy & Copy Guidelines
- **Never expose supplier identities (`supplier_id`, `username`, `shop_name`) on the public storefront** (`public_catalog` response and `Storefront.jsx`). Customers see item counts, variants, and price options (`offers`), never who owns the stock. Supplier identities are visible only in authenticated admin/supplier views.
- **Thai UI language:** All user-facing labels, errors, toasts, and status texts are in Thai (`utils/format.js` provides `STATUS_LABEL`).
- **Storefront customer wording:** Refer to the seller/contact as **"พ่อค้า"** (not "แอดมิน") in storefront order copy buttons, price inquiry prompts, and customer toast messages.
- **Hidden Portal Entry:** The public storefront intentionally hides the login button; staff/suppliers access login via `#/login` (or `#/admin`, `?login`, `?admin`).

### 4. UI, Motion & Loading Skeletons
- **Page-Matched Skeletons:** Every page using `useAsync()` should pass a matching `variant` to `<Spinner variant="..." />` in `frontend/src/components/ui.jsx` (`storefront`, `overview`, `split-cards`, `split-table`, `queue`, `wizard`, `enqueue`, `mystock`, `table`, `dashboard`). Do not revert to generic centered spinners.
- **Images:** Small game item icons (`<= 256px` and `<= 80KB`) are preserved losslessly by `compressImage()`; `ItemVisual.jsx` frames small/square/portrait icons compactly rather than stretching them across card banners.
- **Motion:** Use Tailwind theme transitions and custom cubic-bezier curves (`cubic-bezier(.16,1,.3,1)`) defined in `tailwind.config.js` and `index.css`, respecting `prefers-reduced-motion`.

---

## Deployment Notes

- **GitHub Pages (`.github/workflows/deploy.yml`):** Triggers on push to `main`. Requires Repository Variable (or Secret) `VITE_API_URL` pointing to the deployed Cloudflare Worker URL.
- **Cloudflare Worker (`worker/`):** Uses `D1` binding `DB` (`store-cabal-db`). Required Wrangler secrets in production: `TOKEN_SECRET`, `PW_SALT`, `ADMIN_INIT_PASSWORD`. Do not commit `.env`, `.dev.vars`, or `.wrangler/` state.
- **Verification before push:** Always run `npm --prefix frontend run build` after frontend edits to confirm Vite bundles cleanly.
