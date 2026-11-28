# Architecture

One Compose project serves a React SPA and Python 3.12 FastAPI API with SQLite on a named volume. The frontend service serves the built assets and proxies `/api/v1` to FastAPI on the same origin. SQLAlchemy 2.x owns persistence, Pydantic 2.x validates input and output. Initialize schema and insert missing synthetic fixtures under stable IDs at startup. Never overwrite persisted seed records or progress. Use a named SQLite volume, enable foreign keys and a bounded busy timeout on every connection, and acquire the SQLite write lock before evaluating mutation preconditions.

Use relative `/api/v1` URLs in the client. In development configure Vite to proxy that prefix to FastAPI. In the production frontend server proxy that prefix before applying the SPA fallback to client-side routes, including direct visits to `/workers/{worker_id}`. Serve existing assets normally. Serve the app shell even if the API is unavailable. Poll `GET /api/v1/ready` until ready and gate private API traffic, including outbox replay, on readiness. Show loading while checking, then a recoverable startup error with retry after a bounded wait. A reconnect rechecks readiness before resuming private calls.

The server uses UTC wall time for scheduling, eligibility and 30-minute proposal expiry. Constructor injection supports deterministic test checkpoints. Forms collect IST dates and times; requests and persistence use UTC instants. Immediate requests open a three-hour search window from confirmation. Scheduled requests require a future start and a window of at least an hour. The normal UI has no simulated time controls. A labelled pre-booked seed gives the demo a genuine past slot and completion still requires confirmation. Compose uses a separate revised volume and keeps earlier volumes on disk.

```mermaid
flowchart LR
    User --> UI[React UI and editable voice input]
    UI <--> Speech[Browser speech recognition and synthesis]
    UI <--> IDB[(IndexedDB cache and outbox)]
    UI --> Proxy[Frontend same-origin proxy]
    Proxy --> API[FastAPI routes and identity]
    API --> Parser[Deterministic interpretation]
    Parser -. optional .-> Cloud[Cloud LLM adapter]
    API --> Services[Action and query services]
    Services --> SQLite[(SQLite named volume)]
```

## Voice and confirmation

Use recognition when available or accept typed/dictated text in the same editable field. Keep local missing-field answers until a complete action can be proposed. Interpretation receives current screen context, resolves actor-owned references server-side and returns either a read result, clarification, or a normalized proposal. Resolve “iska” against the explicit job context. Handle “500 nahi, 750” as replacement only with a pending monetary proposal bound to the same actor and context. Language or amount ambiguity triggers clarification. Interpretations may store proposal metadata but never change a business record. Read back the exact amount and target and display a dedicated confirmation control. Stop synthesis immediately on Stop, new input or role change. Confirmation is a deliberate control press. Speech alone cannot execute. Announce clarifications and readbacks in accessible live regions, with visible text available throughout. Missing synthesis voices leave the text and controls usable. Desktop Chrome on localhost is the recording target. Recognition is progressive enhancement; editable typing and Wispr Flow-compatible dictation remain available.

```mermaid
sequenceDiagram
    actor User
    participant Browser
    participant API
    participant DB
    User->>Browser: Edit transcript and submit
    Browser->>API: Interpret text with context
    alt Missing or ambiguous input
        API-->>Browser: Clarification
        Browser-->>User: Ask and retain context
    else Valid mutation proposal
        API->>DB: Store immutable proposal
        API-->>Browser: Readback and proposal ID
        User->>Browser: Confirm using explicit control
        Browser->>API: Confirm proposal with idempotency key
        API->>DB: Validate and atomically execute
        API-->>Browser: Return committed result
    end
```

Manual forms use typed action payloads and the same proposal service. Use dedicated action handlers behind a shared transactional confirmation service. Each POST operation has an actor-scoped idempotency key. A retry returns its original successful response; correction supersession and idempotency are persisted together. Corrections supersede prior proposals atomically when a valid replacement is created. A superseded, expired or stale proposal cannot execute. The browser refreshes after conflict and asks for a fresh confirmation. Clarification follow-ups omit pending proposal IDs and carry partial profile input where relevant. Corrections include a pending proposal ID. Role changes clear active voice, transcript, clarification and proposal state and cancel playback.

## Offline

Cache last successful private reads per role and identity with a fetched timestamp. Keep public data separate. Cache only safe job and earnings projections and strip contacts and reminder text before persistence. Keep draft profiles and profile misses out of the cache. The loaded app supports offline recovery without browser speech. Loading a fresh app while offline is outside P0. Only already-prepared cash receipt proposals can be confirmed offline. Save the proposal ID, displayed summary, identity, idempotency key and queue status to IndexedDB before showing pending. Mark confirmed balances from the server and show pending receipts separately. Replay in order under the originating identity, with the same key and body, only while that identity is active. Stop the replay runner on actor mismatch without adopting or deleting another actor’s queue. Never use the device clock to expire a queued proposal. Sample server time at startup, reconnect and periodically, and treat confirmation as authoritative. Persist whether transmission has been attempted before sending. An expired entry never sent is ineligible for replay. An attempted entry may retry only the original request to recover a possibly committed response; the server rejects first execution after expiry. Stop on a terminal expiry response. Network and retryable server errors retain the entry. Expired/stale/invalid entries stop automatic retries and require a fresh online proposal and explicit confirmation. After successful replay, refresh job and earnings data before clearing the pending indicator.

## Optional interpretation

The deterministic parser is the default and handles P0 commands. The optional server-side cloud adapter may supply schema-validated intent candidates when deterministic interpretation cannot resolve a command. Use a short timeout. Empty or partial configuration, timeout, invalid output and provider errors fall back to deterministic clarification or manual forms. Constrain all adapter output to the same allowlisted schemas and actor permissions. Keep it away from database credentials, tools, business writes and confirmation. Send only the current minimally necessary text, exclude contact and financial or identity context from cloud requests, and retain no raw transcripts in logs.

## Privacy and access

Use synthetic identities and contact data. Role headers are a demo convention and can be spoofed. Enforce ownership consistently on the server and restrict the prototype to trusted demonstrations. Publish only profile fields. Return contact through job detail after two-party consent. Use no-store for all profile responses, private data and requests carrying demo headers. Vary profile responses by both demo identity headers, including on misses, and refetch after publication. Keep contacts out of profile and proposal responses. Keep private responses out of shared HTTP caches and clear role-specific UI state on switching, with IndexedDB records isolated per identity. Bound text and amounts, validate enum values, use parameterized persistence and keep optional keys server-side. Avoid logging credentials, contact and transcripts.


## In-app reminders

The existing approval proposal reviews the send. Confirmation checks worker/job ownership, completed state, current version and outstanding amount. It approves the draft and inserts one customer notification in the same SQLite transaction as the confirmation result and key. Draft ID and job/ledger revision are unique. The customer workspace polls its actor-scoped inbox while online. Notification snapshots carry the worker name, amount at send time and an owned job link. They are private and stay out of IndexedDB.
