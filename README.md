# DarSyria — Syrian real-estate marketplace for the diaspora

DarSyria is a full-stack, trilingual real-estate marketplace that connects
real-estate companies in Syria with the Syrian diaspora in Europe. It is built
for a real launch: passwordless auth, listing verification, trust & safety
tooling, per-listing invoicing, an AI assistant, and EU (GDPR) compliance.

This repository is the **web frontend**. The backend API lives in a separate
repo: **[darsyria-api](https://github.com/HikmatGhathe/darsyria-api)**.

**New contributor? Start with [ARCHITECTURE.md](ARCHITECTURE.md).** It explains
how the frontend, API, PostgreSQL, external providers, and deployment connect.

Live platform: **[darsyria.me](https://darsyria.me)**.

---

## Highlights

- **Trilingual + RTL** — English, German, and Arabic throughout, with full
  right-to-left layout for Arabic (`next-intl`).
- **SEO-ready SSR** — server-rendered listing pages with per-page metadata,
  canonical/hreflang tags, Open Graph images, and a generated sitemap.
- **Property listings** — create/edit with image upload, structured
  governorate + an optional map pin (Leaflet + OpenStreetMap), and a browse
  experience with filters, sorting, pagination, favorites, and saved searches
  that send a combined daily email digest.
- **Trust & safety** — user reporting of listings/sellers, an admin moderation
  queue, and a two-track **verification** system: companies verify their
  business once; individuals prove ownership per listing (documents stored
  privately, viewed by admins via short-lived signed URLs). Distinct, honest
  "Verified company" vs "Ownership verified" badges.
- **Monetization** — per-listing **invoicing** with an admin "free mode" switch
  (launch free, start charging later without a redeploy), behind a
  payment-provider-agnostic seam ready for Visa/Mastercard via Stripe.
- **Private enquiries** — buyers keep a web thread while sellers answer from
  email through a private relay; neither party's email address is exposed.
- **AI assistant** — a retrieval-augmented chatbot answering questions over a
  curated Syrian real-estate knowledge base (embeddings + pgvector).
- **EU compliance** — Impressum, privacy/terms/cookies pages, cookie consent,
  and GDPR self-service data export + account deletion.
- **Production-grade ops** — rate limiting, Sentry error monitoring, and a
  one-command Dockerized deploy with automatic HTTPS.

## Tech stack

**Frontend (this repo)**
- Next.js 16 (App Router, React Server Components) · React 19 · TypeScript
- `next-intl` (i18n + RTL) · Tailwind CSS · vanilla Leaflet + OpenStreetMap
- Sentry (browser + SSR error monitoring)

**Backend ([darsyria-api](https://github.com/HikmatGhathe/darsyria-api))**
- Python · FastAPI · SQLAlchemy · Alembic
- PostgreSQL 16 + **pgvector** · Pydantic v2
- fastembed (embeddings/RAG) · slowapi (rate limiting)
- Cloudflare R2 (object storage) · Resend (transactional email)
- Docker Compose + Caddy (automatic HTTPS)

**Auth** — passwordless magic-link + Google OAuth, httpOnly cookies with
refresh-token rotation.

## Architecture

The short version:

1. The browser requests pages from Next.js and sends interactive REST calls to
   FastAPI.
2. Next.js Server Components also call FastAPI over the private Docker network
   to render SEO pages.
3. Only FastAPI connects to PostgreSQL, pgvector, R2, Resend, OAuth, and the LLM
   provider.
4. Caddy terminates HTTPS and routes the site host to Next.js and the `api`
   subdomain to FastAPI.

Read **[ARCHITECTURE.md](ARCHITECTURE.md)** for system diagrams, request
sequences, the data model, code maps, deployment, and a change guide.

## Running locally

Prerequisites: Node 22+, and the backend API running (see
[darsyria-api](https://github.com/HikmatGhathe/darsyria-api) — Docker Compose brings
up Postgres + API in one command).

```bash
npm install
cp .env.example .env.local   # set NEXT_PUBLIC_API_URL etc.
npm run dev                  # http://localhost:3000
```

## Docs

- [ARCHITECTURE.md](ARCHITECTURE.md) — start here for the complete frontend,
  backend, database, provider, and deployment architecture.
- [docs/how-it-works.md](docs/how-it-works.md) — how the platform behaves across
  the buyer, seller, and admin roles, and where each capability lives in code.
- [docs/architecture/buyer-seller-enquiry-email-relay.md](docs/architecture/buyer-seller-enquiry-email-relay.md)
  — detailed enquiry relay states, privacy rules, webhooks, and analytics.
- [darsyria-api/ARCHITECTURE.md](https://github.com/HikmatGhathe/darsyria-api/blob/main/ARCHITECTURE.md)
  — backend and PostgreSQL implementation guide.
