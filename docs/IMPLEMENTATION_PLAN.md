# Implementation plan

Budget is 20 elapsed hackathon hours with Codex and Cursor working in parallel. The P0 path takes precedence over the optional cloud adapter.

| Hours | Codex | Cursor | Checkpoint |
| --- | --- | --- | --- |
| 0–2 | Pin schemas, Compose topology, SQLite initialization, insert-only seed and persisted clock | Set up React shell, Vite proxy, readiness gate and typed API client | Agree on schemas, stable seed IDs, frozen business time and demo sequence |
| 2–6 | Identity, profile, jobs, matching, production proxy and SPA fallback, idempotent proposals and transactional execution | Role switch, profile/onboarding, request, matching, persistent clock banner and editable transcript | Compose smoke test; publish and invite from UI |
| 6–10 | Slots, quote/counter/accept, consent, confirmed clock advancement and completion; transition tests | Job detail and two-role negotiation, clock and completion controls | Demonstrate pending counter, mutual acceptance, consent and simulated time advance |
| 10–14 | Ledger, review, reminder drafts, normative voice parser fixtures in all three locales and idempotency coverage | Earnings, review, reminder, speech states, accessible live regions and actor-scoped IndexedDB replay | Run full journey with text input; verify ledger after offline replay |
| 14–17 | Concurrency, restart and clean-checkout tests; address backend integration defects | Playwright golden and offline cases; browser speech/correction rehearsal | Verify no duplicate writes, stale handling and persistence after restart |
| 17–20 | Fix P0 blockers and verify command, logs and fixture reset | Fix P0 UX blockers and capture three-minute demo | Clean Compose startup, passing tests and complete demo recording |

Dependency order is identity, durable storage and clock → readiness, proposals and profile → request and matching → slot and negotiation → consent and completion → ledger, review and reminders. Cursor can build against documented fixtures before each backend route lands. Integrate each vertical slice when its API is available. Only add P1 work after the P0 tests and demo pass.

## P0 acceptance checklist

- [ ] Clean `docker compose up --build` without keys or a manual env file, live and ready endpoints work, SQLite data survives restart.
- [ ] Seed rows are insert-only. Restart preserves the clock and all demo records.
- [ ] Both proxies resolve relative API URLs, public profile routes have SPA fallback, and private calls wait for readiness with recoverable startup errors.
- [ ] Publish a reviewed Suresh profile and show a shareable public route with safe profile caching and no contact leakage.
- [ ] Match the Indiranagar request, confirm 17:00 IST and book only after Suresh accepts the current pending ₹600 inclusive counter.
- [ ] Require consent from each party and hide contact until both consent.
- [ ] Keep the simulated time banner visible and confirm one forward advance to the booked slot. Reject unauthorized and repeated advances and verify completion separately.
- [ ] Complete the job, record ₹500, display ₹100 outstanding and link one review.
- [ ] Interpret the Hindi outstanding query, create and explicitly approve a local reminder draft.
- [ ] Demonstrate missing fields, context, correction, ambiguity and interrupted playback with editable text fallback and accessible live regions. Role switches clear voice and proposal state.
- [ ] Reconnect and replay a confirmed offline receipt once; surface expiry and stale conflicts.
- [ ] Verify worker-scoped cash reversal and completion, actor filters, zero totals, duplicate reviews and consent, concurrency, expiry and preparation/confirmation idempotency in Pytest.
- [ ] Pass Playwright golden and offline paths and rehearse the three-minute recording in desktop Chrome on localhost.
