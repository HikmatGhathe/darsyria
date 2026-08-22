# DarSyria System Architecture

This is the starting point for understanding how DarSyria works as a complete
system. It describes the web frontend, API, PostgreSQL database, external
providers, and production deployment.

For product behavior by buyer, seller, and admin role, read
[`docs/how-it-works.md`](docs/how-it-works.md). For the detailed enquiry relay,
read
[`docs/architecture/buyer-seller-enquiry-email-relay.md`](docs/architecture/buyer-seller-enquiry-email-relay.md).

## The One-Sentence Model

The browser and the Next.js server both call FastAPI; only FastAPI reads or
writes PostgreSQL and talks to private external services.

That boundary is the most important fact in this document. The frontend never
connects directly to the database, never stores authentication tokens in
JavaScript, and never receives private storage credentials.

## Repositories

| Repository | Owns | Does not own |
|---|---|---|
| [`darsyria`](https://github.com/HikmatGhathe/darsyria) | Next.js routes, React UI, localization, browser API clients, server rendering, metadata, and sitemap generation | Business authorization, persistence, email delivery, and storage credentials |
| [`darsyria-api`](https://github.com/HikmatGhathe/darsyria-api) | FastAPI endpoints, business rules, authentication, SQLAlchemy models, Alembic migrations, scheduled work, email, object storage, and AI retrieval | Page layout, browser state, and translated UI copy |

The repositories must be sibling directories for the production Docker Compose
file to build both images:

```text
platform/
  darsyria/       # Next.js frontend
  darsyria-api/   # FastAPI, database, and Docker Compose
```

## System At A Glance

```mermaid
flowchart LR
    U["Buyer, seller, or admin browser"]

    subgraph VM["Azure VM - Docker Compose"]
        C["Caddy<br/>public HTTPS entrypoint"]
        W["Next.js 16<br/>SSR and client UI"]
        A["FastAPI<br/>business API"]
        D[("PostgreSQL 16<br/>pgvector")]

        C -->|"darsyria.me"| W
        C -->|"api.darsyria.me"| A
        W -->|"server REST<br/>http://api:8000"| A
        A -->|"SQLAlchemy<br/>postgres:5432"| D
    end

    U -->|"HTTPS page requests"| C
    U -->|"HTTPS REST + cookies"| C

    A --> R2["Cloudflare R2<br/>images and private documents"]
    A --> RE["Resend<br/>transactional and relay email"]
    A --> GO["Google OAuth"]
    A --> LLM["OpenAI-compatible LLM"]
    A --> SE["Sentry"]
    W --> SE
```

### Network Boundaries

| Caller | Target | Address in production | Purpose |
|---|---|---|---|
| Browser | Next.js | `https://darsyria.me` | Pages, static assets, server-rendered HTML |
| Browser | FastAPI through Caddy | `https://api.darsyria.me` | Client-side reads, commands, uploads, and auth |
| Next.js server | FastAPI | `http://api:8000` | Server-rendered listing, seller, metadata, and sitemap data |
| FastAPI | PostgreSQL | `postgres:5432` | All durable relational and vector data |
| FastAPI | External providers | HTTPS | Email, object storage, OAuth, AI, and monitoring |

Caddy is the only public container entrypoint. The frontend, API, and database
ports are bound to localhost or the private Compose network. PostgreSQL must
never be exposed to the browser or public internet.

## Frontend Architecture

The frontend uses the Next.js App Router. Every user-facing URL starts with a
locale (`/en`, `/de`, or `/ar`), and Arabic pages set `dir="rtl"` at the root.

```text
app/[locale]/        Route pages and layouts
components/          Interactive and reusable React components
lib/api.ts           Browser REST transport and one-time 401 refresh
lib/server-api.ts    Server-only REST transport for SSR
lib/*.ts             Typed clients grouped by backend domain
i18n/                Locale routing helpers
messages/            English, German, and Arabic UI strings
middleware.ts        Locale detection and locale-prefixed routing
public/              Static browser assets
```

### Two Ways The Frontend Calls The API

| Execution mode | Used for | Transport | Authentication |
|---|---|---|---|
| React Server Components | Public listings, seller pages, metadata, and SEO pages | `lib/server-api.ts` uses `INTERNAL_API_URL` | Forwards the incoming browser cookie when one exists |
| Client Components | Login, account actions, favorites, admin tools, uploads, chat, and enquiries | `lib/api.ts` uses `NEXT_PUBLIC_API_URL` | Browser sends httpOnly cookies with `credentials: 'include'` |

`NEXT_PUBLIC_API_URL` is compiled into the browser bundle. `INTERNAL_API_URL`
is runtime-only and lets the Next.js container reach FastAPI by its Compose
service name.

### Server-Rendered Read

```mermaid
sequenceDiagram
    actor Browser
    participant Caddy
    participant Next as Next.js server component
    participant API as FastAPI router
    participant DB as PostgreSQL

    Browser->>Caddy: GET /en/properties/{id}
    Caddy->>Next: Forward page request
    Next->>API: GET /properties/{id} with cookie
    API->>DB: SELECT through SQLAlchemy session
    DB-->>API: Property and image metadata
    API-->>Next: JSON response
    Next-->>Browser: HTML, metadata, and hydrated UI
```

This path makes public content indexable while still allowing an authenticated
owner to see owner-specific state on the same page.

### Browser Command And Session Refresh

```mermaid
sequenceDiagram
    actor Browser
    participant Client as React client component
    participant APIClient as lib/api.ts
    participant API as FastAPI
    participant DB as PostgreSQL

    Browser->>Client: Submit an action
    Client->>APIClient: Call typed domain function
    APIClient->>API: HTTPS JSON request with cookies
    alt Access token is valid
        API->>DB: Authorize and read or write
        API-->>APIClient: JSON result
    else API returns 401
        APIClient->>API: POST /auth/refresh
        API->>DB: Rotate hashed refresh token
        API-->>APIClient: Set new httpOnly cookies
        APIClient->>API: Retry original request once
        API-->>APIClient: JSON result
    end
    APIClient-->>Client: Typed result or ApiError
```

## Backend Architecture

FastAPI is organized by responsibility rather than by page. A normal request
travels through these layers:

```mermaid
flowchart LR
    R["Router<br/>HTTP orchestration"] --> P["Pydantic schema<br/>boundary validation"]
    R --> DEP["Dependency<br/>auth and DB session"]
    R --> S["Service<br/>domain or provider logic"]
    R --> M["SQLAlchemy model"]
    S --> M
    M --> DB[(PostgreSQL)]
    S --> X["External provider"]
```

| Path | Responsibility |
|---|---|
| `app/main.py` | Creates FastAPI, configures middleware, registers routers, and starts maintenance tasks |
| `app/routers/` | HTTP methods, authorization checks, transaction orchestration, and response selection |
| `app/schemas/` | Pydantic request and response contracts |
| `app/services/` | Reusable business logic and adapters for email, R2, OAuth, embeddings, LLMs, and payments |
| `app/models/` | SQLAlchemy table mappings and relationships |
| `app/dependencies.py` | Per-request database session and user/admin authentication |
| `app/config.py` | Environment-backed configuration |
| `alembic/` | Ordered database schema migrations |
| `tests/` | Focused behavior and regression tests |

The backend guide goes deeper into these boundaries:
[`darsyria-api/ARCHITECTURE.md`](https://github.com/HikmatGhathe/darsyria-api/blob/main/ARCHITECTURE.md).

## Database Architecture

PostgreSQL is the system of record. The API creates a SQLAlchemy session per
request in `app/database.py`; `get_db()` closes it after the request. Routers or
services explicitly commit successful writes. Alembic, not application startup
code, owns schema evolution.

The `pgvector` extension lives in the same PostgreSQL instance and stores
knowledge-base embeddings. R2 stores binary objects; PostgreSQL stores only
their keys, URLs, metadata, and ownership records.

### Core Marketplace Relationships

```mermaid
erDiagram
    USERS ||--o{ PROPERTIES : owns
    PROPERTIES ||--o{ PROPERTY_IMAGES : has
    USERS ||--o{ CONVERSATIONS : starts_as_buyer
    USERS ||--o{ CONVERSATIONS : receives_as_seller
    PROPERTIES ||--o{ CONVERSATIONS : concerns
    CONVERSATIONS ||--o{ MESSAGES : contains
    USERS ||--o{ MESSAGES : authors
    USERS ||--o{ FAVORITES : saves
    PROPERTIES ||--o{ FAVORITES : is_saved
    USERS ||--o{ SAVED_SEARCHES : creates
    USERS ||--o{ FOLLOWS : follows
    USERS ||--o{ FOLLOWS : is_followed
    USERS ||--o{ REPORTS : submits
    PROPERTIES o|--o{ REPORTS : may_target
    USERS o|--o{ REPORTS : may_be_targeted
    USERS ||--o{ VERIFICATION_DOCUMENTS : uploads
    PROPERTIES o|--o{ VERIFICATION_DOCUMENTS : may_support
    USERS ||--o{ INVOICES : owes
    PROPERTIES ||--o{ INVOICES : is_billed_for
```

### Knowledge And Identity Relationships

```mermaid
erDiagram
    ARTICLES ||--o{ ARTICLE_CHUNKS : splits_into
    USERS o|--o{ CHAT_MESSAGES : may_author
    USERS ||--o{ REFRESH_TOKENS : owns
```

`magic_link_tokens` and `oauth_states` are short-lived authentication records.
They intentionally do not reference a user because a user may not exist until
authentication succeeds. `inbound_email_events` is a short-retention webhook
audit table with logical, rather than foreign-key, routing to a conversation.
`app_settings` stores small admin-controlled runtime flags.

### Table Ownership By Domain

| Domain | Main tables | Backend source |
|---|---|---|
| Identity | `users`, `magic_link_tokens`, `refresh_tokens`, `oauth_states` | `models/user.py`, auth models, `routers/auth.py` |
| Listings | `properties`, `property_images` | `models/property.py`, `models/property_image.py`, `routers/properties.py` |
| Enquiries | `conversations`, `messages`, `inbound_email_events` | conversation/message models, conversation and webhook routers |
| Discovery | `favorites`, `follows`, `saved_searches` | matching models and routers, `services/digest_service.py` |
| Trust and safety | `reports`, `verification_documents` | report/verification models and admin routers |
| Billing | `invoices`, `app_settings` | billing models, routers, payment/settings services |
| Knowledge | `articles`, `article_chunks`, `chat_messages` | article/chat models, retrieval and chat services |

### Migration Rule

Every persistent schema change needs an Alembic migration in the API
repository. The API container entrypoint runs `alembic upgrade head` before
Uvicorn starts, so an invalid migration prevents the new API process from
serving traffic rather than running against an unknown schema.

## Core Workflows

### Authentication

1. Magic-link login stores only a SHA-256 token hash, emails the raw one-time
   token, and consumes it under a row lock.
2. Google OAuth stores a short-lived state row before redirecting to Google.
3. Successful authentication sets a short-lived JWT access cookie and an
   opaque refresh cookie.
4. Refresh tokens are stored hashed and rotated on every refresh.
5. In production, cookies are `Secure`, httpOnly, and shared across the site
   and API subdomain. JavaScript cannot read either token.

### Listings And Files

1. A seller creates a draft through `POST /properties`.
2. Image uploads go from the browser to FastAPI. The API validates and
   processes the image, stores the object in public R2, and stores metadata in
   `property_images`.
3. Verification documents are intended for a private R2 bucket. The database
   stores an object key, and admins receive only short-lived presigned read
   URLs. Production must set `R2_PRIVATE_BUCKET_NAME` to enforce this boundary.
4. Publishing changes the listing to `active`, records `published_at`, and may
   create an invoice when the runtime billing flag requires payment.

### Buyer-Seller Enquiries

The buyer owns the web thread. FastAPI persists each message, then sends a
localized email to the seller through Resend. The seller replies from their
normal email client to an opaque per-thread relay address. A signed Resend
webhook validates and stores the reply before notifying the buyer.

The detailed states, privacy rules, rate limits, and sequence diagrams are in
[`docs/architecture/buyer-seller-enquiry-email-relay.md`](docs/architecture/buyer-seller-enquiry-email-relay.md).

### AI Assistant

```mermaid
sequenceDiagram
    actor User
    participant Web as Next.js chat UI
    participant API as FastAPI /chat
    participant DB as PostgreSQL + pgvector
    participant Embed as Local fastembed model
    participant LLM as OpenAI-compatible provider

    User->>Web: Ask a Syrian real-estate question
    Web->>API: Message, locale, and recent history
    API->>DB: Store user message
    API->>Embed: Embed the query
    Embed-->>API: Query vector
    API->>DB: Cosine search over article_chunks
    DB-->>API: Relevant curated excerpts
    API->>LLM: Rules, history, question, and excerpts
    LLM-->>API: Grounded answer
    API->>DB: Store answer and usage metadata
    API-->>Web: Answer
```

### Scheduled And Background Work

- FastAPI background tasks send request-triggered email after the database
  write commits.
- A lifespan-created in-process loop sends daily listing digests and performs
  enquiry maintenance.
- This is intentionally a single-replica design today. Multiple API replicas
  would duplicate scheduled work unless the jobs move to a durable queue or
  elected worker.

## Deployment

The API repository owns Docker Compose for the whole application.

```mermaid
flowchart LR
    GH["Push to main"] --> GA["GitHub Actions"]
    GA -->|"SSH"| VM["Azure VM"]
    VM --> PULL["Pull both repositories"]
    PULL --> BUILD["docker compose --profile prod up -d --build"]
    BUILD --> MIG["API entrypoint<br/>alembic upgrade head"]
    MIG --> RUN["Uvicorn, Next.js, PostgreSQL, Caddy"]
```

Both repositories have a deployment workflow because a change in either image
requires Compose to rebuild the complete stack. Caddy obtains TLS certificates
and routes the apex host to Next.js and the `api` subdomain to FastAPI.

Persistent data lives in the `postgres_data` Docker volume. Embedding model
files use a separate cache volume. Database backups must leave the VM; a Docker
volume is persistence, not a backup.

## Configuration Ownership

| Configuration | Read by | Visibility |
|---|---|---|
| `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SITE_URL` | Browser bundle and Next.js | Public; fixed at frontend build time |
| `INTERNAL_API_URL` | Next.js server | Private runtime address |
| `DATABASE_URL` | FastAPI/SQLAlchemy and Alembic | Secret runtime value |
| JWT, OAuth, R2, Resend, and LLM credentials | FastAPI only | Secret runtime values |
| Sentry browser DSN | Frontend | Public by design |

Start from each repository's `.env.example`. Never place backend secrets in a
`NEXT_PUBLIC_*` variable because Next.js includes those values in browser code.

## Local Development

The simplest complete setup uses the API repository's Compose file:

```bash
# darsyria and darsyria-api must be sibling directories
cd darsyria-api
cp .env.example .env
# Fill the required database, signing, R2, and Resend values.
docker compose up --build
```

Then open:

| Service | URL |
|---|---|
| Frontend | `http://localhost:3000` |
| API | `http://localhost:8000` |
| Interactive API docs | `http://localhost:8000/docs` |
| API/database health | `http://localhost:8000/health/db` |

For frontend-only work, run `npm install && npm run dev` in `darsyria` while an
API is available at the URL in `.env.local`.

## Where To Make A Change

| Change | Start here | Usually also update |
|---|---|---|
| New page or visual behavior | `app/[locale]/...`, `components/` | `messages/*.json`, a typed `lib/` client |
| New API operation | Matching `app/routers/*.py` | Pydantic schema, service, tests, frontend client |
| New database field/table | `app/models/*.py` | Alembic migration, schemas, tests |
| New external provider call | `app/services/*.py` | `app/config.py`, `.env.example`, failure handling |
| New authenticated action | Router dependency and ownership checks | `lib/api.ts` caller behavior and 401 handling |
| New public SEO data | Server component or `app/sitemap.ts` | Public API endpoint and metadata |

A normal cross-repository feature is implemented in this order:

1. Define the persisted state and migration.
2. Add or change backend schemas, service logic, and router behavior.
3. Add tests at the backend boundary.
4. Update the typed frontend domain client.
5. Build the page/component and all three translations.
6. Update architecture or operational documentation when a boundary changes.

## Architectural Invariants

- The frontend never accesses PostgreSQL directly.
- Business authorization is enforced in FastAPI, even when the UI hides an
  action.
- Auth tokens stay in httpOnly cookies, never local storage.
- Database schema changes are represented by Alembic migrations.
- Binary files live in R2; database rows hold metadata and ownership.
- Public API responses must not expose private email addresses, storage keys,
  auth tokens, or provider secrets.
- Locale-sensitive user communication supports Arabic, German, and English.
- Email or provider failure must not silently erase already accepted user data.

## Documentation Map

- [`README.md`](README.md): project summary and quick start.
- [`docs/how-it-works.md`](docs/how-it-works.md): behavior by user role.
- [`docs/architecture/buyer-seller-enquiry-email-relay.md`](docs/architecture/buyer-seller-enquiry-email-relay.md): detailed enquiry relay design.
- [`darsyria-api/ARCHITECTURE.md`](https://github.com/HikmatGhathe/darsyria-api/blob/main/ARCHITECTURE.md): API and database implementation guide.
- [`darsyria-api/docs/launch-runbook.md`](https://github.com/HikmatGhathe/darsyria-api/blob/main/docs/launch-runbook.md): production configuration and operations.
