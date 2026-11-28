# KaamSetu AI — Awaaz Se Rozgaar

KaamSetu is a Round 2 hackathon prototype for India's informal skilled workforce. Optimize for one reliable worker-to-customer journey. The repository starts at the documentation foundation stage.

## Ownership

| Owner | Responsibility |
| --- | --- |
| Codex | FastAPI, SQLAlchemy/Pydantic, SQLite schema, insert-only seeds, server clock, Docker Compose, production API proxy and backend tests |
| Cursor | React/Vite/TypeScript/Tailwind/Lucide, UX, Vite development proxy, readiness and clock UI, browser speech, IndexedDB and browser tests |
| Both | Shared API contract, integration smoke test and golden demo rehearsal |

Keep edits within the assigned domain and requested scope. Preserve unrelated files and existing work. Coordinate root infrastructure edits and avoid broad formatting or cleanup.

## Required prototype behavior

- A clean checkout starts with `docker compose up --build`, persistent SQLite storage, no manual environment file and no API keys. Optional services degrade gracefully.
- Use synthetic demo identities and contacts. Demo identity switching is not production authentication. Never commit credentials, tokens or real personal information.
- Voice/AI may interpret input and propose an action. Only explicit confirmation followed by deterministic backend validation may execute a critical action.
- Use server UTC for business rules, proposal expiry and operational timestamps. Interpret and display schedules in Asia/Kolkata. Inject time in tests. The demo includes a clearly labelled booking whose slot has started.
- Represent money as integer paise. Format it as INR for users. Calculate balances from persisted records. Use UTC timestamps and display Asia/Kolkata times.
- Support editable dictation and typing, including Wispr Flow as a text input method. Browser recognition may require connectivity. Describe external capabilities only when verified. Reminders need an explicitly confirmed in-app send. Delivery is customer-scoped.
- Use Python 3.12, FastAPI, SQLAlchemy 2.x, Pydantic 2.x, SQLite, React, Vite, TypeScript, Tailwind CSS and Lucide. Keep one backend service and a frontend. Avoid Redis, Celery, Kubernetes, microservices and local LLM infrastructure.

## Engineering conventions

Use typed request, action payload and response schemas with explicit enums. Give each action a dedicated handler and use a shared transactional confirmation service. Keep SQLAlchemy persistence behind application services. Use a single atomic transaction for mutations, money, idempotency and action results. Enable SQLite foreign keys and a bounded busy timeout. Require actor-scoped idempotency keys for preparation and confirmation. Keep frontend API types aligned with the contract. Separate user interface, speech, transport and offline storage. Give actionable errors and accessible labels. Announce clarification and readback in accessible live regions and clear active voice and proposal context on role switches.

## Contract changes

[API_CONTRACT.md](docs/API_CONTRACT.md) governs the wire interface. Before changing a shared field, response, route, error or transition, notify the other agent with the proposed change and affected consumers. Agree on the change, update examples and affected docs, and land coordinated backend, frontend and test changes. Keep additive changes compatible where practical.

## Tests and definition of done

Pytest covers role/ownership, matching, transitions, server-time scheduling and expiry, insert-only restart, stale proposals, money, reversals and idempotent preparation and replay. Assert the normative parser fixtures in the demo script. Playwright covers the golden journey, editable voice input, ambiguity, explicit confirmation and offline recovery. Use deterministic text input for CI and manually check browser speech and interruption in desktop Chrome on localhost. Done means a clean Compose startup, persistent records across a restart, passing owned tests, a rehearsed three-minute demo, current docs and no secrets or unrelated changes.
