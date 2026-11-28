# REST API v1

All paths below are relative to `/api/v1`. JSON is UTF-8. IDs are strings. Timestamps are UTC strings with milliseconds and Z. Monetary fields ending in `_paise` are JSON integers (0–100,000,000 per input amount). Compute and format INR in the UI. Roles are `worker` and `customer`. Professions are `plumber` and `electrician`. Localities are `koramangala`, `indiranagar` and `hsr_layout`. Require valid enums, forbid unknown request fields and use explicit null for nullable response fields.

## Endpoint inventory

| Method and path | Access and purpose |
| --- | --- |
| GET /health | Public process liveness |
| GET /ready | Public database, schema and seed readiness |
| GET /demo/clock | Public simulated business time |
| GET /demo/identities | Public synthetic identity list |
| GET /workers/{worker_id}/profile | Public published profile; owning worker can also see draft |
| GET /jobs | Private role-scoped jobs |
| GET /jobs/{job_id} | Private job detail for participants |
| GET /jobs/{job_id}/matches | Owning customer, requested jobs only |
| GET /earnings | Worker totals and paginated completed jobs |
| POST /voice/interpret | Interpret text into a read, clarification or proposal |
| POST /action-proposals | Prepare an explicit action from structured input |
| POST /action-proposals/{proposal_id}/confirm | Confirm and atomically execute an action |

## Demo identity and authorization

Private routes require both `X-Demo-Role: worker` and `X-Demo-Actor-Id: worker_suresh` or a valid seeded customer pair. An absent, partial or invalid pair on a private route returns 401. A valid identity with a prohibited role returns 403. A private record outside the actor filter returns 404. Resolve identity from headers and seeded identities only. Demo identity switching is spoofable and is not production authentication. Use synthetic identities and contacts only.

| Route or reference | Actor filter |
| --- | --- |
| Job list and detail | Customer: `job.customer_id = actor_id`. Worker: `job.worker_id = actor_id` in `invited`, `slot_proposed`, `slot_confirmed`, `booked` or `completed`. Invitation sets `worker_id`; requested jobs have no worker. |
| Matches | Customer role only, owned job only, `requested` only. Worker receives 403. An owned job in another state returns 409 `invalid_transition`. |
| Earnings and `read_outstanding` | Worker role only, assigned completed jobs with an accepted quotation. Customer receives 403. No eligible jobs yields `{"outstanding_paise":0,"net_cash_paise":0,"items":[],"next_cursor":null}` for earnings and integer zero for the voice read. |
| Voice and form proposals | Enforce the action-table role and the target's ownership on preparation. Resolve context references with the same filters. A quote, receipt or draft ID must belong to the authorized job; a pending proposal must belong to the same actor. Publish targets the acting worker; create assigns the acting customer. |
| Confirmation | Only the proposal's actor role and ID may confirm. Reapply action role, target scope and preconditions in the write transaction before executing. |

Private responses and all requests bearing either demo identity header use `Cache-Control: no-store`, including errors. Profile responses always include `Vary: X-Demo-Role, X-Demo-Actor-Id` and `Cache-Control: no-store`, including anonymous 200/404 and draft responses. Reject partial or invalid profile credentials with 401. An anonymous or non-owner request for a draft returns 404. Never persist a profile miss in the client cache and refetch on navigation or successful publication. Profiles and proposal summaries exclude contact details.

Health returns 200 `{"status":"ok"}`. Ready returns 200 `{"status":"ready"}` when SQLite, schema, seed and clock singleton are available, otherwise 503 with the error envelope and code `not_ready`. Cloud adapter health is independent of readiness. Identity response example (complete seed identity list):

```json
{"items":[{"id":"worker_suresh","role":"worker","display_name":"Suresh"},{"id":"worker_asha","role":"worker","display_name":"Asha"},{"id":"worker_ravi","role":"worker","display_name":"Ravi"},{"id":"customer_meera","role":"customer","display_name":"Meera"}]}
```

## Simulated business clock

`GET /demo/clock` returns 200 with `Cache-Control: no-store`:

```json
{"mode":"simulated","business_now":"2030-01-15T10:00:00.000Z","timezone":"Asia/Kolkata"}
```

Seed date is 2030-01-15. Fresh initialization sets the persisted singleton to 15:30 IST. It remains frozen between successful advances and survives restart. All relative dates, future-slot and availability checks, completion eligibility and proposal expiry use this clock. `created_at`, `updated_at`, consent, quote acceptance and draft approval timestamps record actual operational UTC time. They never drive business eligibility.

On a booked job show an online-only “Advance simulated time to slot start” control to either participant while `slot_start_at > business_now`. Prepare and explicitly confirm `advance_demo_clock` using the ordinary form and confirmation endpoints. Server derives the destination from the booked job, never from user input. Recheck job version, participant, booked state and a strictly later start under the same serialized write lock used by booking and payments. Advancement mutates the singleton only. Repeating the original successful confirmation returns its stored result; a fresh advance to an already reached slot fails with 409 `clock_not_forward` if the job is still booked, or `invalid_transition` if the job is no longer booked. Advancement cannot complete a job or change any booking or financial record. The worker separately prepares and confirms normal completion at or after the slot start.

The demo banner is visible on every route, including public profiles and loading or offline states. Refresh the clock after a successful advance, on startup and on reconnect. When offline show the last known time as cached, or show unavailable when none is known. The local wall clock never substitutes for simulated time. Restart preserves data. `docker compose down -v` destroys the persisted demo volume and is reserved for an intentional clean reset.

## Reads

`GET /workers/worker_suresh/profile` after publication returns:

```json
{"id":"worker_suresh","display_name":"Suresh","status":"published","profession":"plumber","experience_years":8,"base_area":"koramangala","visit_fee_paise":30000,"service_areas":["koramangala","indiranagar"],"availability":[{"starts_at":"2030-01-15T11:30:00.000Z","ends_at":"2030-01-15T14:30:00.000Z"}]}
```

The SPA share URL is `/workers/{worker_id}`; it resolves the public API profile above. Draft responses use the same shape, allow null for unset scalar profile fields and use empty arrays for unset areas/windows. Match response for `GET /jobs/job_1/matches` is `{"items":[{"worker_id":"worker_suresh","display_name":"Suresh","visit_fee_paise":30000}]}`. Match only published workers of the requested profession with the confirmed area and a continuous future 60-minute interval inside the intersection of request and availability after subtracting occupied intervals. Sort by worker ID.

`GET /jobs/job_1` after completion, cash, consent, review and reminder approval:

```json
{
  "id":"job_1","customer_id":"customer_meera","worker_id":"worker_suresh",
  "description":"Kitchen pipe repair","profession":"plumber","service_area":"indiranagar",
  "requested_start_at":"2030-01-15T11:30:00.000Z","requested_end_at":"2030-01-15T14:30:00.000Z",
  "slot_start_at":"2030-01-15T11:30:00.000Z","slot_end_at":"2030-01-15T12:30:00.000Z",
  "status":"completed","version":14,"visit_fee_paise":30000,"accepted_quotation_id":"quote_2",
  "created_at":"2026-11-28T09:00:00.000Z","updated_at":"2026-11-28T09:03:00.000Z",
  "worker_contact_consented_at":"2026-11-28T09:01:10.000Z","customer_contact_consented_at":"2026-11-28T09:01:11.000Z",
  "counterparty_contact":"demo-customer-contact",
  "quotations":[
    {"id":"quote_1","revision":1,"proposed_by_role":"worker","amount_paise":70000,"status":"superseded","accepted_at":null},
    {"id":"quote_2","revision":2,"proposed_by_role":"customer","amount_paise":60000,"status":"accepted","accepted_at":"2026-11-28T09:01:09.000Z"}
  ],
  "transactions":[{"id":"txn_1","kind":"cash_receipt","amount_paise":50000,"reverses_transaction_id":null}],
  "outstanding_paise":10000,
  "review":{"id":"review_1","rating":5,"comment":"Arrived on time"},
  "reminder_drafts":[{"id":"draft_1","amount_paise":10000,"text":"Hello Meera, ₹100 is outstanding for your kitchen pipe repair.","status":"approved"}]
}
```

The example is the worker projection. Customers get `transactions:[]`, `outstanding_paise:null` and `reminder_drafts:[]`. Meera sees `counterparty_contact:"demo-worker-contact"` after mutual consent. Before consent, contact is null. Unassigned worker, unscheduled slot, absent review, unaccepted quote and uncomputed outstanding are null; absent collections are empty. Quote revisions, transactions and drafts are oldest first, with ID as a tie breaker. Outstanding is null until completion.

`GET /jobs?limit=20` example `{"items":[{"id":"job_1","status":"completed","description":"Kitchen pipe repair","created_at":"2026-11-28T09:00:00.000Z"}],"next_cursor":null}`.

`GET /earnings?limit=20` example `{"outstanding_paise":10000,"net_cash_paise":50000,"items":[{"job_id":"job_1","accepted_amount_paise":60000,"net_cash_paise":50000,"outstanding_paise":10000}],"next_cursor":null}`. Totals span all completed jobs even when the list is paginated.

Both lists accept integer `limit` from 1–100 (default 20) and an optional opaque `cursor` returned as `next_cursor`. Sort by job `created_at DESC, id DESC`. Bind cursors to route and actor. Malformed or mismatched cursors yield 422.

## Voice interpretation

Request to `POST /voice/interpret`:

```json
{"text":"500 nahi, 750","locale":"hi-Latn","context":{"job_id":"job_1","pending_proposal_id":"proposal_1","intent":"propose_quote"}}
```

`text` is 1–1000 characters. `locale` is `hi-IN`, `hi-Latn` or `en-IN`. `context` is optional. Its optional keys are `job_id`, `pending_proposal_id`, `intent` (any action kind below or `read_outstanding`), and `profile_input` (partial publish profile payload for guided collection). All context is untrusted. Validate access and target consistency before resolving references. Local dates such as “today” use simulated Asia/Kolkata time. P0 defines evening as 17:00–20:00. For a bare hour in a slot command, enumerate AM and PM candidates on the requested local dates (or the specified date), keeping only candidates whose full 60-minute slot fits the half-open requested window. With exactly one candidate, use it, then independently validate future time and worker availability. With zero or multiple candidates, return clarification for `slot_start_at` and preserve the job context. A clarification may use `job_id` when job context is required but absent. Never infer a job from the actor's other jobs. For a counter, infer `quotation_id` from the authorized job's unique current pending revision if the actor is the counterparty. Bind it in the typed payload and recheck it at confirmation. A job context alone is sufficient for explicit completion, cash and reminder phrases. Amount-only quotes require a quote intent. `advance_demo_clock` is form-only and is excluded from the voice intent enum.

Successful 200 outcome variants:

```json
{"type":"clarification","field":"amount_paise","prompt":"Did you mean ₹500 or ₹750?","partial_payload":{"job_id":"job_1"}}
```

```json
{"type":"read_result","kind":"read_outstanding","data":{"outstanding_paise":10000},"speech_text":"Aapke ₹100 pending hain."}
```

```json
{"type":"proposal","proposal":{"id":"proposal_2","kind":"propose_quote","payload":{"job_id":"job_1","amount_paise":75000},"target_version":4,"expires_at":"2030-01-15T10:30:00.000Z","summary":"Quote ₹750 inclusive for kitchen pipe repair?"}}
```

The clarification illustrates “500 ya 750” in a quote context. The correction request and proposal example assume a slot-confirmed job with an existing action proposal to quote ₹500. `field` is the requested payload field, or one of `intent` for an unrecognized command, `job_id` for missing job context, and `pending_proposal_id` for a correction missing its proposal reference. `partial_payload` contains validated fields already collected. Text is displayable in the selected language; clients branch on discriminators rather than wording. For contextual replacement (“iska amount 700 kar do”) or explicit correction (“500 nahi, 750”), send the pending proposal ID. Require it to match the actor, action, target and current aggregate version and to be unexpired. For explicit correction, the rejected amount must match the proposal amount. Preserve the action and target and supersede the old proposal only once the replacement validates. Clarification follow-ups omit `pending_proposal_id`. Resend the same intent and target context with the answer in the text. To correct a pending proposal, include its ID. A new preparation request uses a new key. To answer a profile clarification, copy the validated partial payload into context.profile_input and send the answer as text. Unclear amounts (e.g. “500 ya 750”) prompt for clarification. Parse exact rupees and optional fractional rupees to paise without floating point. Confirmation words in a transcript never execute a mutation. A confirmation-only transcript returns clarification with `field:"intent"` and `partial_payload:{}`, directing the actor to the explicit control when a proposal is active. Voice outcomes and parser coverage are specified in the [normative fixtures](DEMO_SCRIPT.md#normative-voice-fixtures).

## Structured proposal and confirmation

`POST /action-proposals` uses `{"kind":"record_cash","payload":{"job_id":"job_1","amount_paise":50000}}`. Returns 201 with the same `type:"proposal"` envelope as voice. Each proposal sets `expires_at = business_now + 30 minutes` at preparation. It is expired at `business_now >= expires_at`. A clock jump can expire older proposals. A clock advance is checked against its expiry before advancing. `target_version` is null for job creation and captures observed aggregate version otherwise.

The action table defines the closed, discriminated payload schemas. Every payload key shown is required and non-null; omitted keys are invalid, except in voice clarification partials. Values follow the JSON types shown, with IDs, enums and timestamps validated as specified above. It also gives exact execution result examples. Structured request wraps the payload with its action kind as shown above. `confirm` returns 200 with `{"proposal_id":"proposal_3","kind":"record_cash","result":{"job_id":"job_1","version":11,"transaction_id":"txn_1","outstanding_paise":10000}}`. Example identifiers and versions are illustrative.

| Kind | Actor and precondition | Payload example | Result example |
| --- | --- | --- | --- |
| publish_profile | Worker owns draft | `{"display_name":"Suresh","profession":"plumber","experience_years":8,"base_area":"koramangala","visit_fee_paise":30000,"service_areas":["koramangala","indiranagar"],"availability":[{"starts_at":"2030-01-15T11:30:00.000Z","ends_at":"2030-01-15T14:30:00.000Z"}]}` | `{"worker_id":"worker_suresh","status":"published","version":2}` |
| create_job | Customer; request start strictly after simulated time; window at least 60 minutes | `{"description":"Kitchen pipe repair","profession":"plumber","service_area":"indiranagar","requested_start_at":"2030-01-15T11:30:00.000Z","requested_end_at":"2030-01-15T14:30:00.000Z"}` | `{"job_id":"job_1","status":"requested","version":1}` |
| invite_worker | Owning customer; match must still qualify | `{"job_id":"job_1","worker_id":"worker_suresh"}` | `{"job_id":"job_1","status":"invited","version":2}` |
| propose_slot | Invited worker; valid available 60-minute slot | `{"job_id":"job_1","slot_start_at":"2030-01-15T11:30:00.000Z"}` | `{"job_id":"job_1","status":"slot_proposed","version":3}` |
| confirm_slot | Owning customer; exact proposed slot still available | `{"job_id":"job_1"}` | `{"job_id":"job_1","status":"slot_confirmed","version":4}` |
| propose_quote | Assigned worker; slot confirmed and no quotation yet | `{"job_id":"job_1","amount_paise":70000}` | `{"job_id":"job_1","quotation_id":"quote_1","quotation_status":"pending","version":5}` |
| counter_quote | Opposite participant; latest pending revision | `{"job_id":"job_1","quotation_id":"quote_1","amount_paise":60000}` | `{"job_id":"job_1","quotation_id":"quote_2","quotation_status":"pending","version":6}` |
| accept_quote | Opposite participant; latest pending revision and slot available | `{"job_id":"job_1","quotation_id":"quote_2"}` | `{"job_id":"job_1","quotation_id":"quote_2","quotation_status":"accepted","status":"booked","version":7}` |
| consent_contact | Participant; booked or completed; one consent per actor | `{"job_id":"job_1"}` | `{"job_id":"job_1","contact_shared":false,"version":8}` |
| advance_demo_clock | Either participant; booked with slot start strictly after simulated time; form only | `{"job_id":"job_1"}` | `{"mode":"simulated","business_now":"2030-01-15T11:30:00.000Z","timezone":"Asia/Kolkata"}` |
| complete_job | Assigned worker; booked and slot start reached | `{"job_id":"job_1"}` | `{"job_id":"job_1","status":"completed","version":10}` |
| record_cash | Assigned worker; completed and sufficient outstanding | `{"job_id":"job_1","amount_paise":50000}` | `{"job_id":"job_1","version":11,"transaction_id":"txn_1","outstanding_paise":10000}` |
| reverse_cash | Assigned worker; completed and eligible unreversed receipt | `{"job_id":"job_1","transaction_id":"txn_1"}` | `{"job_id":"job_1","version":15,"transaction_id":"txn_2","outstanding_paise":60000}` |
| submit_review | Owning customer; completed and no prior review | `{"job_id":"job_1","rating":5,"comment":"Arrived on time"}` | `{"job_id":"job_1","review_id":"review_1","version":12}` |
| create_reminder_draft | Assigned worker; completed with positive outstanding | `{"job_id":"job_1"}` | `{"job_id":"job_1","draft_id":"draft_1","status":"draft","version":13}` |
| approve_reminder_draft | Assigned worker; current draft and balance | `{"job_id":"job_1","draft_id":"draft_1"}` | `{"job_id":"job_1","draft_id":"draft_1","status":"approved","version":14}` |

Bound display names to 1–80, job descriptions to 1–500 and review comments to 0–500 characters after trimming. Experience and rating are integers (0–80 and 1–5 respectively). Require distinct service areas and at least one availability interval ending in the future. Confirmation readback includes target and relevant slot or accepted amount, or draft text for approval. The second distinct consent returns `{"proposal_id":"proposal_consent_2","kind":"consent_contact","result":{"job_id":"job_1","contact_shared":true,"version":9}}`. Refetch job detail to obtain contact. A fresh attempt by the same consenting actor returns 409 `consent_already_granted`. A fresh attempt to review an already reviewed job returns 409 `review_already_exists`. Check duplicates at preparation and again at confirmation. An already-prepared proposal invalidated by a concurrent change may instead return `stale_proposal`; a retry using the original successful confirmation key always replays that response. `contact_shared` means both consent flags are set; either synthetic contact value may still be null. The reminder amount is the positive current job outstanding, derived from the accepted quote minus net cash. Its text template is `Hello {customer_display_name}, {formatted_outstanding_inr} is outstanding for your {job_description}.` Use INR grouping, omit decimal places for whole rupees and use exactly two digits otherwise. Use the stored description with its initial letter lowercased for the template. Store the resulting text and amount as a snapshot; store the resulting job version on the draft. Approval requires that exact version and amount. Approval is local only.

## Idempotency and confirmation

Require a UUID `Idempotency-Key` on all three POST routes. A missing or invalid key returns 422. Missing key example:

```json
{"error":{"code":"validation_error","message":"Invalid request.","details":[{"field":"headers.Idempotency-Key","message":"Required"}]}}
```

Confirm using `POST /action-proposals/proposal_3/confirm`, header `Idempotency-Key: 02a54c43-44e2-4c39-94ba-b5a1e2d0bda5` and exact body `{"confirmed":true}`. Require a strict boolean true. Generate a fresh UUID per intentional preparation or confirmation and reuse it for network retries of that operation only.

Scope keys across all three routes to the validated actor role and ID. Normalize UUID keys to lowercase. Fingerprint with SHA-256 over UTF-8 bytes of uppercase method, newline, resolved request path (including proposal ID; no origin or query), newline, and canonical request JSON. Canonical JSON sorts object keys recursively by Unicode code point, preserves array order and original string code points, escapes quotes and backslash, uses the short JSON escapes for backspace, tab, line feed, form feed and carriage return, uses lowercase four-digit Unicode escapes for the other U+0000–U+001F controls, emits other Unicode directly (including slashes), rejects lone surrogates, uses compact separators, lowercase literals and base-10 integers. Reject duplicate JSON keys, non-integer numbers and unknown fields. Preserve omission versus explicit null wherever null is accepted. Whitespace and object member order do not affect the fingerprint.

After identity and request validation, look up the actor key inside the serialized write transaction before current proposal or target preconditions. Same fingerprint returns exactly the original status and JSON body, including read results, clarifications, and superseded or expired proposals from preparation. The client uses a fresh key to ask for a fresh result. A different valid fingerprint returns 409 `idempotency_conflict`. Store successful preparation, including correction and supersession if applicable, with its response and key atomically. Store successful confirmation and its ledger/business writes, proposal outcome and response with its key atomically. Failures reserve no key. A new key on an executed proposal returns 409 `already_executed`, and a superseded one returns 409 `superseded_proposal` before expiry checks. Replay of a successful confirmation creates no new writes, even after later expiry or state changes.

Use typed action payloads with dedicated handlers behind a shared transactional confirmation service. On fresh confirmation, after replay lookup, recheck authorization, entity version, proposal status/expiry and action constraints, including ledger totals, inside the mutation transaction. Use current simulated time from that transaction. On preparation, read a consistent state snapshot and validate it under the write lock before persisting the outcome. Optional adapter calls must stay outside the write transaction. Check proposal ownership before exposing its state.

## States and errors

Job transitions are `requested → invited → slot_proposed → slot_confirmed → booked → completed`. A counter creates a new pending quote and supersedes the prior pending quote atomically, leaving the job slot-confirmed. Only acceptance by the opposite participant of the exact current pending revision books the job. The proposal or counter records its author’s assent and acceptance supplies the other participant’s assent to that same revision. `pending → superseded` on counter and `pending → accepted` on acceptance. Both are terminal quote states. Proposing a slot acts as worker acceptance. Customer slot confirmation records agreement on time. The latest quote's proposer and accepting counterparty agree on the same inclusive total. Consent, cash, reversals, reviews and drafts do not move job status.

```json
{"error":{"code":"stale_proposal","message":"The job changed. Refresh and confirm a new proposal.","details":[]}}
```

`code` is a stable string. `details` is an array of `{"field":"payload.amount_paise","message":"Expected an integer"}` objects. Normalize FastAPI validation errors to this shape.

| HTTP | Codes |
| --- | --- |
| 401 | invalid_identity |
| 403 | forbidden |
| 404 | not_found |
| 409 | invalid_transition, slot_unavailable, amount_exceeds_outstanding, stale_proposal, superseded_proposal, already_executed, idempotency_conflict, clock_not_forward, consent_already_granted, review_already_exists |
| 410 | expired_proposal |
| 422 | validation_error |
| 500 | internal_error |
| 503 | not_ready, database_busy |
