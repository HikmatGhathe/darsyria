# Buyer-Seller Enquiry Email Relay

**Status:** Implemented; production activation requires inbound MX verification.

**Repositories:**

- [`darsyria`](https://github.com/HikmatGhathe/darsyria): buyer-facing Next.js experience.
- [`darsyria-api`](https://github.com/HikmatGhathe/darsyria-api): FastAPI, PostgreSQL, Resend relay, and analytics.

## Context

Buyers need a platform conversation, while sellers should answer from the email
client they already use. The relay must preserve both email addresses, attach
the buyer's legal context to each outbound enquiry, and record measurable lead
outcomes.

The implementation extends the existing `conversations` table instead of
introducing a second thread concept. In this document, "thread" and
"conversation" refer to the same persisted record.

## Goals

- Keep the buyer's complete enquiry history in DarSyria.
- Deliver buyer messages to the seller's registered email address.
- Route a seller's normal email reply back into the buyer's thread.
- Never expose either party's email address to the other party.
- Record delivery, reply rate, and time to first reply.
- Support Arabic, German, and English, including RTL email and thread layout.

## Non-Goals

- Seller-side web inbox.
- Real-time chat, WebSockets, typing, or presence.
- Attachments, push notifications, WhatsApp, or a moderation queue.
- A seller-facing analytics dashboard.

## System Architecture

```mermaid
flowchart LR
    B[Buyer browser] --> FE[Next.js frontend]
    FE -->|Authenticated HTTPS| API[FastAPI API]
    API --> DB[(PostgreSQL)]

    API -->|Seller enquiry| RS[Resend sending API]
    RS --> SE[Seller mailbox]

    SE -->|Reply| MX[mail.darsyria.me MX]
    MX --> RI[Resend inbound]
    RI -->|Signed email.received webhook| API

    API -->|Reply notification| RS
    RS --> BE[Buyer mailbox]

    OP[Admin/operator] -->|Scoped analytics query| API
```

### Trust Boundaries

1. The browser is untrusted. Authentication, ownership, length limits, legal
   profile completeness, and rate limits are enforced again by FastAPI.
2. Reply tokens are bearer-like routing secrets. They are 256-bit random values,
   never returned by the API, and accepted only with an exact seller-address
   match.
3. Resend webhook requests are untrusted until their signature is verified over
   the raw request body.
4. PostgreSQL is the source of truth for message state, idempotency, and
   analytics. Email delivery alone never creates an unrecorded conversation.

## Component Responsibilities

| Component | Responsibility |
|---|---|
| Listing contact component | Authentication continuation, legal-profile completion, 10-2000 character composer, and navigation to the persisted thread. |
| Buyer inbox and thread | Buyer-only list/detail views, unread replies, chronological messages, RTL rendering, polling, and follow-up messages. |
| Conversation API | Authorization, persisted rate limits, row locking, thread/message writes, counters, status, and relay scheduling. |
| Enquiry email service | Locale selection, legal-context rendering, privacy redaction, Reply-To generation, and Resend idempotency keys. |
| Resend webhook | Signature verification, delivery updates, inbound routing, sender validation, duplicate suppression, and buyer notification. |
| Reply parser | Plain-text preference, HTML-to-text conversion, quote/signature removal, and a 2000-character storage cap. |
| Analytics API | Platform, seller, and listing enquiry count, reply rate, unanswered count, and median first-response time. |
| Maintenance task | Marks unreplied threads unanswered after 14 days and deletes expired inbound audit records. |

## Buyer Enquiry Sequence

```mermaid
sequenceDiagram
    actor Buyer
    participant Web as Next.js
    participant API as FastAPI
    participant DB as PostgreSQL
    participant Resend
    actor Seller

    Buyer->>Web: Select Contact seller
    alt Buyer is signed out
        Web->>API: Start magic-link or Google login with safe return path
        API-->>Web: Return to listing with composer open
    end
    Web->>API: POST /conversations
    API->>DB: Lock buyer; validate profile and rate limits
    API->>DB: Insert/reuse conversation and insert pending message
    DB-->>API: Commit persisted thread and message
    API-->>Web: 201 with buyer thread
    Web-->>Buyer: Open thread
    API->>Resend: Send localized seller email
    Resend-->>Seller: Message + legal context + listing link
    Resend->>API: Signed delivery webhook
    API->>DB: Update message delivery and thread status
```

### Transaction Boundary

The conversation and buyer message commit before the outbound email call. A
provider outage therefore leaves a visible, auditable message with
`delivery_status = failed` instead of losing the enquiry.

Outbound sending currently uses a FastAPI background task with a stable Resend
idempotency key. This keeps request latency low, but it is not a durable queue.
A later scale-up should move pending relays to an outbox worker without changing
the API or data model.

## Seller Reply Sequence

```mermaid
sequenceDiagram
    actor Seller
    participant Resend
    participant API as Signed webhook
    participant DB as PostgreSQL
    actor Buyer

    Seller->>Resend: Reply to thread-{token}@mail.darsyria.me
    Resend->>API: email.received metadata
    API->>API: Verify signature and recipient shape
    API->>DB: Lock retained audit event and conversation
    API->>DB: Resolve token and verify expiry
    API->>DB: Compare From address with registered seller
    API->>Resend: Retrieve full received email
    API->>API: Prefer text; strip quotes/signature; ignore attachments
    API->>DB: Insert seller_to_buyer message and first-reply metrics
    API->>Resend: Send buyer notification with thread link
    Resend-->>Buyer: Seller replied notification
```

Unknown recipients, unknown or expired tokens, sender mismatches, empty replies,
and rate-limit violations are logged and acknowledged without storing a
message. A temporary Resend retrieval failure returns a retryable error.

## Data Model

```mermaid
erDiagram
    USERS ||--o{ CONVERSATIONS : buyer
    USERS ||--o{ CONVERSATIONS : seller
    PROPERTIES ||--o{ CONVERSATIONS : concerns
    CONVERSATIONS ||--o{ MESSAGES : contains
    CONVERSATIONS ||--o{ INBOUND_EMAIL_EVENTS : routes

    USERS {
        uuid id PK
        string email
        string nationality
        string country_of_residence
        boolean has_dual_citizenship
        string language_preference
    }

    CONVERSATIONS {
        uuid id PK
        uuid property_id FK
        uuid buyer_id FK
        uuid seller_id FK
        string reply_token UK
        datetime reply_token_expires_at
        string status
        datetime first_reply_at
        integer message_count
        datetime created_at
        datetime last_message_at
    }

    MESSAGES {
        uuid id PK
        uuid conversation_id FK
        uuid sender_id FK
        string direction
        text body
        string delivery_status
        string outbound_email_id UK
        string inbound_message_id UK
        datetime read_at
        datetime created_at
    }

    INBOUND_EMAIL_EVENTS {
        uuid id PK
        string provider_message_id UK
        string webhook_id
        jsonb raw_payload
        string processing_status
        string rejection_reason
        datetime expires_at
    }
```

The inbound audit record references a conversation logically through the token
in its retained payload; rejected events may not resolve to any conversation,
so there is intentionally no database foreign key.

## State Machines

### Conversation

```mermaid
stateDiagram-v2
    [*] --> sent
    sent --> delivered: initial seller email delivered
    sent --> replied: seller reply arrives first
    delivered --> replied: seller reply arrives
    sent --> unanswered: no reply after 14 days
    delivered --> unanswered: no reply after 14 days
    unanswered --> replied: late seller reply arrives
```

### Message Delivery

Buyer messages progress through `pending`, `sent`, `delayed`, `delivered`, or
`failed`. Seller replies are stored as `received`. Delivery updates are ranked
so out-of-order webhooks cannot downgrade `delivered` back to `sent`.

## API Surface

| Method and path | Purpose |
|---|---|
| `POST /conversations` | Create a new enquiry or append to the unique existing listing/buyer/seller thread. |
| `GET /conversations` | List the authenticated buyer's enquiries. |
| `GET /conversations/by-property/{property_id}` | Resolve an existing buyer thread before opening a composer. |
| `GET /conversations/{conversation_id}` | Return one buyer-owned thread and its messages. |
| `POST /conversations/{conversation_id}/messages` | Persist and relay a buyer follow-up. |
| `POST /conversations/{conversation_id}/read` | Mark seller replies as read. |
| `POST /webhooks/resend` | Receive signed delivery and inbound-email events. |
| `GET /admin/enquiries/analytics` | Query platform-wide or optional listing/seller metrics. |

Authentication endpoints accept a sanitized internal `next` path so magic-link
and Google flows can return to the same listing or thread without introducing
an open redirect.

## Limits and Concurrency

- Maximum 5 newly created conversations per buyer in a rolling 24 hours.
- Maximum 20 total messages in one conversation in a rolling 24 hours.
- Buyer rows are locked while enforcing the new-thread limit.
- Conversation rows are locked while enforcing per-thread limits and counters.
- Inbound audit rows serialize duplicate webhook deliveries.
- Unique provider IDs provide a final database idempotency boundary.

## Privacy and Security Controls

- The seller's email is absent from buyer API responses and UI labels.
- Buyer email addresses found in message or legal-profile text are redacted
  before seller delivery.
- Seller emails contain only the buyer message, legal context, and listing link,
  followed by relay instructions.
- Buyer reply notifications contain a thread link, not the seller's reply body.
- Reply tokens are renewed on buyer activity and expire after the configured TTL.
- Raw inbound payloads are retained for a short configured period, defaulting
  to 14 days.
- Attachments are ignored and never downloaded in this version.

## Localization

Seller email language comes from `language_preference`; an unset or unsupported
value defaults to Arabic. Buyer notifications prefer `language_preference`,
then the account locale, then English. Arabic HTML declares `dir="rtl"`, and
message bodies in the web thread use automatic text direction.

## Analytics

The admin endpoint computes:

- Enquiries received: conversation count.
- Reply rate: conversations with `first_reply_at` divided by all conversations.
- Median first-response time: PostgreSQL `percentile_cont(0.5)` over
  `first_reply_at - created_at`.
- Unanswered enquiries: conversations marked after the 14-day threshold.

All metrics can be filtered by `property_id`, `seller_id`, both, or neither.

## Deployment Requirements

The API requires:

```text
RESEND_WEBHOOK_SECRET=<Resend signing secret>
INBOUND_EMAIL_DOMAIN=mail.darsyria.me
REPLY_TOKEN_TTL_DAYS=365
INBOUND_EVENT_RETENTION_DAYS=14
```

`mail.darsyria.me` must be a Resend receiving-only domain. Its MX record belongs
on the `mail` subdomain, not the apex, so existing domain mail is unaffected.
The webhook subscribes to:

```text
email.received
email.sent
email.delivered
email.delivery_delayed
email.failed
email.bounced
```

Production activation must wait until Resend verifies the receiving MX record.

## Verification Strategy

- Unit tests cover token entropy, legal-profile tri-state behavior, message
  bounds, redirect safety, recipient parsing, email privacy, localization,
  Resend tag shapes, and English/German/Arabic reply parsing.
- Alembic is tested from the committed production head with seeded legacy
  conversations, including upgrade, downgrade, backfills, and re-upgrade.
- Frontend validation includes TypeScript, targeted ESLint, and a production
  Next.js build.
- A release-candidate API image is smoke-tested against disposable PostgreSQL,
  including route precedence and authentication boundaries.

## Future Evolution

1. Replace process-local background sends with a durable outbox worker.
2. Add operator tooling for failed outbound relays and rejected inbound events.
3. Add seller-facing analytics using the existing aggregate endpoint.
4. Add attachments only with explicit malware scanning and storage policy.
5. Revisit WhatsApp delivery after business-account verification.
