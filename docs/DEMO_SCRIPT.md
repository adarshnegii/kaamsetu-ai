# Demo script

## Start

Run `docker compose up --build` and open `http://127.0.0.1:8080` in desktop Chrome. Compose uses a separate revised volume and restarts retain progress. Start with synthetic Suresh, Asha and Meera. Use a separate Compose project and a free `KAAMSETU_PORT` for a fresh rehearsal.

## Three-minute submission video

| Time | Show | Expected |
|---|---|---|
| 0:00–0:40 | Choose Suresh and start voice onboarding. Say “My name is Suresh, plumber based in Koramangala, eight years experience, visit fee 300 rupees, serving Koramangala and Indiranagar; available now.” Review and confirm. | A published profile with service areas and charge. |
| 0:40–1:15 | Choose Meera, open the customer workspace, dictate or type “Leaking kitchen pipe”, choose Indiranagar and a future IST window or immediate service, and confirm. Open matches. | A dated request and matching worker when the published availability overlaps. |
| 1:15–2:30 | Choose Asha and open **Demo booking · Bathroom tap repair**. Explain this was seeded with a past slot and ₹600 agreed price. Confirm completion and record ₹500 cash, then ask “Mera kitna paisa pending hai?” | Actual server time makes completion eligible. Outstanding becomes ₹100. |
| 2:30–3:00 | Prepare and confirm the reminder draft, review and confirm sending, then switch to Meera and open the reminder. | One in-app reminder linked to the same completed booking. |

For the offline rehearsal, disconnect after cash preparation, confirm locally, reconnect before expiry, and verify exactly one receipt posts. Keep the actual recording time separate from the seeded job's past date.

## Normative voice fixtures

These historical checkpoints are exercised by the deterministic backend fixture, whose clock is controlled by the tests. The live demo follows the recording above. Suresh is `worker_suresh` (worker), Meera is `customer_meera` (customer). The fixture aliases `job_1`, `quote_1`, `P500` and `P750` stand for the IDs returned by the corresponding preceding actions. In the table, contexts and payloads are JSON objects. Use `hi-Latn` for the main sequence. Context notation `intent:publish_profile`, `profile_input:PROFILE_BASE` denotes the object with those two keys and the expanded profile fragment as the second value. Clarification payloads are `partial_payload`; for a read, the object is response `data`. The clarification column gives the required field and meaning of `prompt`; wording may be localized. Each utterance gets a new preparation key.

Profile context aliases are complete JSON fragments to place under `context.profile_input`:

- `PROFILE_BASE` = `{"display_name":"Suresh","profession":"plumber","experience_years":8,"base_area":"koramangala","visit_fee_paise":30000}`
- `PROFILE_AREAS` = `{"display_name":"Suresh","profession":"plumber","experience_years":8,"base_area":"koramangala","visit_fee_paise":30000,"service_areas":["koramangala","indiranagar"]}`

| Exact transcript | Actor / role | Required context | Response type | Action kind | Typed payload or read data | Clarification | Confirm? | State after confirmation |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Main Suresh hoon, Koramangala mein plumber hoon, aath saal ka experience hai, visit charge teen sau rupaye. | Suresh / worker | `{"intent":"publish_profile"}` | clarification | publish_profile | PROFILE_BASE | `service_areas`: ask which areas he serves | No | Draft unchanged |
| Koramangala aur Indiranagar | Suresh / worker | `intent:publish_profile`, `profile_input:PROFILE_BASE` | clarification | publish_profile | PROFILE_AREAS | `availability`: ask which dates and times he is available | No | Draft unchanged |
| Aaj shaam 5 se 8 baje. | Suresh / worker | `intent:publish_profile`, `profile_input:PROFILE_AREAS` | proposal | publish_profile | `{"display_name":"Suresh","profession":"plumber","experience_years":8,"base_area":"koramangala","visit_fee_paise":30000,"service_areas":["koramangala","indiranagar"],"availability":[{"starts_at":"2030-01-15T11:30:00.000Z","ends_at":"2030-01-15T14:30:00.000Z"}]}` | — | Yes | Worker published |
| Indiranagar mein aaj shaam kitchen pipe repair ke liye plumber chahiye. | Meera / customer | `{}` | proposal | create_job | `{"description":"Kitchen pipe repair","profession":"plumber","service_area":"indiranagar","requested_start_at":"2030-01-15T11:30:00.000Z","requested_end_at":"2030-01-15T14:30:00.000Z"}` | — | Yes | Job requested |
| Aaj 5 baje aa sakta hoon. | Suresh / worker | `{"job_id":"job_1","intent":"propose_slot"}` after invite | proposal | propose_slot | `{"job_id":"job_1","slot_start_at":"2030-01-15T11:30:00.000Z"}` | — | Yes | Job slot_proposed |
| 500 ya 750 | Suresh / worker | `{"job_id":"job_1","intent":"propose_quote"}` on slot_confirmed job | clarification | propose_quote | `{"job_id":"job_1"}` | `amount_paise`: ask ₹500 or ₹750 | No | No quote |
| 500 rupaye | Suresh / worker | `{"job_id":"job_1","intent":"propose_quote"}`, no pending ID | proposal | propose_quote | `{"job_id":"job_1","amount_paise":50000}` | — | Required to execute; withhold in demo | If confirmed, pending ₹500 quote; in demo only P500 exists |
| 500 nahi, 750 | Suresh / worker | `{"job_id":"job_1","intent":"propose_quote","pending_proposal_id":"P500"}` | proposal | propose_quote | `{"job_id":"job_1","amount_paise":75000}` | — | Required to execute; withhold in demo | If confirmed, pending ₹750 quote; in demo P750 supersedes P500 during preparation |
| iska amount 700 kar do | Suresh / worker | `{"job_id":"job_1","intent":"propose_quote","pending_proposal_id":"P750"}` | proposal | propose_quote | `{"job_id":"job_1","amount_paise":70000}` | — | Yes | P750 superseded in preparation; pending quote_1 at ₹700 after confirm, job slot_confirmed |
| 600 rupaye offer karungi | Meera / customer | `{"job_id":"job_1","intent":"counter_quote"}`; latest pending quote_1 | proposal | counter_quote | `{"job_id":"job_1","quotation_id":"quote_1","amount_paise":60000}` | — | Yes | quote_1 superseded; quote_2 pending at ₹600; job slot_confirmed |
| Kaam ho gaya | Suresh / worker | `{"job_id":"job_1"}`; booked, fixture time 17:00 | proposal | complete_job | `{"job_id":"job_1"}` | — | Yes | Job completed; ₹600 outstanding |
| 500 rupaye cash mile. | Suresh / worker | `{"job_id":"job_1"}`; completed, ₹600 outstanding | proposal | record_cash | `{"job_id":"job_1","amount_paise":50000}` | — | Yes, queued offline in demo | One receipt; ₹100 outstanding after replay |
| Mera kitna paisa pending hai? | Suresh / worker | `{}` after receipt | read_result | read_outstanding | `{"outstanding_paise":10000}` | — | No | No mutation |
| Payment reminder ka draft banao. | Suresh / worker | `{"job_id":"job_1"}`; completed, ₹100 outstanding | proposal | create_reminder_draft | `{"job_id":"job_1"}` | — | Yes | Draft created for 10000 paise, status draft |

Invitation, slot confirmation, acceptance of quote_2, consent, review and reminder sending use explicit form actions. “Arrived on time” is typed review content. Tests control the fixture clock directly or through the legacy test-only action.

### Required parser variations and rejection fixtures

Recognize intent and entity patterns across locales. Normalize Unicode (NFKC), Indic digits, case and whitespace for interpretation, while preserving the editable transcript. Recognize supported spoken number words, currency markers and mixed-language phrases. Use tokens and context, including negation and alternatives, so a changed word order or polite wording can still work. Parse exact paise. Run these fixtures independently from equivalent checkpoints in the table above.

| Locale | Transcript | Actor and context | Required result |
| --- | --- | --- | --- |
| hi-IN | आज ५ बजे आ सकता हूँ | Suresh, invited job_1, propose_slot, 17:00–20:00 request | Same propose_slot payload as the scripted slot |
| hi-IN | मुझे ₹५०० नकद मिले | Suresh, completed job_1 before cash | Same record_cash payload as the scripted receipt |
| hi-IN | मेरा कितना पैसा बाकी है? | Suresh, after receipt, no job needed | read_outstanding with 10000 paise |
| hi-Latn | Mujhe bas paanch sau rupaye cash mile | Suresh, completed job_1 before cash | Same record_cash payload |
| hi-Latn | 500 ya 750 | Suresh, slot-confirmed job_1, propose_quote | Amount clarification, no proposal |
| en-IN | I can come at 5 today | Suresh, invited job_1, propose_slot, 17:00–20:00 request | Same propose_slot payload |
| en-IN | I can come at 5 today | Suresh, independent fixture with business time 03:00 and invited job with local 04:00–20:00 request | `slot_start_at` clarification since both interpretations fit the request window |
| en-IN | I can come at 5 today | Suresh, invited job, local 18:00–20:00 request | `slot_start_at` clarification since neither interpretation fits |
| en-IN | I received 500 rupees in cash | Suresh, completed job_1 before cash | Same record_cash payload |
| en-IN | How much am I owed? | Suresh, after receipt, no job needed | read_outstanding with 10000 paise |
| en-IN | Make a payment reminder draft | Suresh, completed job_1 after receipt | Same create_reminder_draft payload |
| en-IN | I received 500 rupees in cash | Suresh, no job context | `job_id` clarification, no guessed job or proposal |
| hi-Latn | 500 nahi, 750 | Suresh, quote context but no pending ID | `pending_proposal_id` clarification, no supersession |
| en-IN | Yes, confirm | Suresh with active cash proposal | `intent` clarification directing to the explicit confirmation control; no execution |

When a valid context reference belongs to another actor, return the documented authorization error instead of using it for interpretation. Verify that role switching clears the active proposal and transcript. Old actor-scoped keys and outbox entries remain isolated.
