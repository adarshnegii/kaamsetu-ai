# Implementation plan

> Historical remediation proposal. The current prototype behavior is defined in the repository's [API contract](../API_CONTRACT.md) and [demo script](../DEMO_SCRIPT.md).

This plan requires architecture approval. P0 includes all defects that block reliable request scheduling, receipts and reminder delivery. Keep application and existing contract edits for the approved sprint.

| Order | Scope | Codex | Cursor | Dependency and exit | Effort |
|---|---|---|---|---|---|
| 0 | Contract agreement | Agree error/envelope, migration, timezone and financial semantics | Agree TypeScript fixtures and journeys | Resolve decisions below, notify both owners and revise normative docs together | 0.5d shared |
| 1 · P0 | Real-time and request scheduling | Inject clock, migrate volumes, retire clock route/action, implement UTC/IST scheduling and seed/readiness | Replace time resource, remove banner/advance, add dated controls and expiry recovery | Old-volume + clean-start tests, scheduled and immediate E2E, AT02/03/07/11 | 3–4d backend, 2–3d frontend |
| 2 · P0 | Validation and cash | Canonical validators and zero voice clarification, confirm-time race tests | Shared inline feedback for text/money/time, zero disabled, actor-scoped replay revalidation | Can start on schema fixtures alongside slice 1. AT08/09/12 | 1–2d each |
| 3 · P0 | In-app reminder delivery | SQLite notification schema, send confirmation, uniqueness/read routes and migration tests | Worker send copy, customer inbox and readable job link | Share DTOs and mocks early. AT01 | 2–3d backend, 1–2d frontend |
| 4 · P1 | Guided flows and speech | Typed continuation, deterministic extraction and localized outcomes | Editable drafts, actor/route cancellation, field mic and browser voice selection | P0 green, AT04/05/06/10 | 2–4d each |
| 5 | Integrated sign-off | Real-API and migrated DB tests, backend gate | Real-browser journey, Windows manual pass, video rehearsal | All gates, fixture provenance and current docs | 1–2d shared |

Total rough order of magnitude is 16–27 engineering days with parallel work and shared verification. Estimates overlap feature-level entries in the audit and exclude optional LLM work and unscoped public registration. Do not deploy backend retirement ahead of the frontend cutover. Use shared examples to let each owner progress against agreed payloads. Keep Docker/proxies unchanged unless integration exposes a concrete issue.

## Deterministic improvements for this sprint

- Retain existing fixtures and build a labeled corpus from Windows transcripts and synthetic paraphrases. Measure exact intent, normalized field values, clarification and false-positive proposals per locale and operating state. Keep unsupported and adversarial cases alongside positives.
- Separate normalization from raw field preservation. Extract intent and candidate entities as structured values, detect competing intents and restrict fallbacks to the active field or eligible action. Add conservative Hindi/Hinglish aliases and supported spoken numbers. Scope negation and correction to the target action. Reject ambiguous money, missing job context and competing dates. Keep canonical handler validation and explicit review.
- Prefer localized prompt templates keyed by intent/field/error, with editable form recovery. Retain rule-based grammar and test enough variants before expanding. Scope transcription affordances independently from text understanding.

## Optional interpretation layer after remediation

Define an adapter taking locale, bounded transcript and minimum allowed typed context. Return a discriminated structured candidate such as clarify(field, reason), intent(kind, candidate_fields), or unsupported. Schema-validate enums, field types, payload discriminant and limits. Reject additional fields, client/model IDs or asserted authority, freeform money and unsupported transitions. Derive identity and eligible job exclusively from existing actor context. Resolve time and amounts deterministically, require exact disambiguated amounts, display the interpreted proposal, and run ordinary prepare/confirm validators. Model output cannot mutate or confirm.

Dispatch deterministic parser first. Consider fallback assisted interpretation for uncertain intent or extraction when explicitly enabled. Keep financial, scheduling and booking proposals behind strict deterministic evidence and validation. No production provider or required API key in this sprint. Provider opt-in later requires privacy review for transcript transfer, bounded timeout, no request amplification on failure, deterministic fallback on timeout/invalid schema/unavailable provider, redacted operational metrics and tests with an injected fake. Perform any provider call outside SQLite's write lock. Re-resolve actor, idempotency, job/version and clock at transactional preparation. Use a bounded in-flight limit and a timeout shorter than the frontend budget. Compare against the deterministic corpus before rollout.

## Three-minute demo without changing elapsed-time rules

Use a fresh Compose demo volume and synthetic data. Complete a genuine staged service interaction at or after its booked start. Capture booking before the slot starts, then cut to a later recording of the same persisted job after the slot begins, with a caption such as “Recorded later, after the 17:00 IST slot began.” Display absolute IST timestamps on both scenes and never claim the staged service occurred in the time between edits. Alternatively, prepare a previously booked job and identify it as a pre-staged example, showing its persisted booking before completing it. Keep the same job through cash, review, outstanding query and reminder delivery. Reserve the injected clock for test/rehearsal automation. No UI clock advance or shortened booking length.

## Decisions for approval

- Supersede the baseline mandatory simulated clock and draft-only product rules. Approve coordinated 410 retirement, the legacy schedules/availability migration and insert-only fixture generation.
- Approve immediate window of three hours, preserve 60-minute booking, and preserve completion eligibility at start.
- Approve one reminder per ledger revision, the explicit in-app send marker and handling of legacy approved drafts. Prefer requiring a fresh draft for unmigrated snapshots.
- Confirm whether an extra seeded draft worker meets onboarding UAT or a separate provisioning feature is required. Confirm optional public description and copy, per locale.
- Obtain Windows reproduction artifacts and agree the browser/voice matrix. Decide any future schedule horizon, additional language support and provider funding separately.
