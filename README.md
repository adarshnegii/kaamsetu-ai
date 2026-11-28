# KaamSetu AI — Awaaz Se Rozgaar

Voice-assisted booking and cash tracking for synthetic workers and customers. The prototype runs locally using one backend, one frontend and persistent SQLite.

## Run

```sh
docker compose up --build
```

Open **http://127.0.0.1:8080** in desktop Chrome. Compose starts without an environment file or API keys. Set `KAAMSETU_PORT` if 8080 is already in use. The revised prototype uses a fresh named SQLite volume, `realtime-demo-data`. Any earlier volume and its records remain on disk.

- Pick **Suresh** and open onboarding. Start voice onboarding or type answers in the assistant. Review and confirm publication.
- Pick **Meera** and create a request for the next three hours or an explicitly dated IST window. The description supports browser dictation and editable text.
- Pick **Asha** and open **Demo booking · Bathroom tap repair**. Its slot has already passed. Confirm completion, record ₹500 cash, create a reminder draft, then review and confirm sending. Pick Meera to see the ₹100 reminder and open the associated job.

Browser recognition and synthesis depend on available browser and operating-system capabilities. The editable fields also accept text from external dictation tools such as Wispr Flow. Demo identities are synthetic and intended for localhost.

See the [demo script](docs/DEMO_SCRIPT.md), [architecture](docs/ARCHITECTURE.md) and [API contract](docs/API_CONTRACT.md).
