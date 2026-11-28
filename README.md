# KaamSetu AI — Awaaz Se Rozgaar

KaamSetu is a planned voice-first service marketplace and business management tool for India's informal skilled workforce. The Round 2 prototype centers on Suresh, a plumber who publishes a profile, negotiates and completes a booking, records a partial cash payment and asks for his outstanding balance.

**Status: Foundation stage.** This repository contains architecture and product documentation. Application code and Docker Compose setup are pending. The planned startup command is `docker compose up --build`, with no keys or local environment file required.

The planned frontend uses React, Vite, TypeScript, Tailwind and Lucide, with browser speech and IndexedDB. FastAPI, SQLAlchemy and SQLite provide a versioned API and persistent storage. A deterministic multilingual parser proposes actions, with an optional cloud adapter. Demo identity switching uses synthetic identities and contacts and is not production authentication.

The planned recording uses desktop Chrome on localhost, with editable text available throughout. Fresh demo data starts at 15:30 IST on the fixed seed date. A confirmed participant action advances simulated business time to a booked slot start, and completion has its own confirmation. Restarts preserve the clock and demo progress. Once Compose is implemented, `docker compose down -v` will delete the demo volume and is reserved for an intentional reset.

- [Product spec](docs/PRODUCT_SPEC.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Data model](docs/DATA_MODEL.md)
- [API contract](docs/API_CONTRACT.md)
- [Demo script](docs/DEMO_SCRIPT.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Agent instructions](AGENTS.md)
