# Demo script

## Seed and run setup

Use a clean demo database or a fresh Compose project and volume. Keep the original volume for persistence testing. Use the fixed seed date 2030-01-15 in Asia/Kolkata. Insert missing fixtures by stable ID and preserve every existing record. A fresh volume initializes the simulated business clock at 15:30 IST. Restart keeps the clock and records. Use `docker compose down -v` only for an intentional destructive reset. All seeded windows below are local. Reuse stable fixture IDs so a restart preserves progress. The two seeded requests are browseable examples. The golden request is created during the demo.

| Worker | Status | Profession, experience, base | Confirmed areas | Today availability | Visit fee |
| --- | --- | --- | --- | --- | --- |
| worker_suresh (Suresh) | draft | Unset until onboarding | Empty | Empty | Unset |
| worker_asha (Asha) | published | plumber, 5 years, hsr_layout | hsr_layout | 17:00–20:00 | 25000 paise |
| worker_ravi (Ravi) | published | electrician, 6 years, indiranagar | indiranagar | 17:00–20:00 | 20000 paise |

Meera (`customer_meera`) owns both seeded `requested` jobs. Use `demo-worker-contact` for Suresh and `demo-customer-contact` for Meera. Other worker contacts can be null.

| Job ID | Description | Profession | Area | Today window |
| --- | --- | --- | --- | --- |
| seed_job_tap | Leaking bathroom tap | plumber | hsr_layout | 17:00–20:00 |
| seed_job_switch | Replace kitchen switch | electrician | indiranagar | 17:00–20:00 |

Record in desktop Chrome on localhost. Keep the “Simulated business time” banner visible throughout. The seeded time stays at 15:30 IST until the confirmed clock advance. Use the editable input for any line, including dictation through Wispr Flow. Press the explicit confirmation control after each valid mutation readback unless the script calls for correction first.

## Three-minute submission video

| Video time | Operator actions and exact example input | Expected UI and persisted outcome |
| --- | --- | --- |
| 0:00–0:32 | As Suresh, “Main Suresh hoon, Koramangala mein plumber hoon, aath saal ka experience hai, visit charge teen sau rupaye.” Answer “Koramangala aur Indiranagar” and “Aaj shaam 5 se 8 baje.” Play the summary, interrupt it, review and confirm publish. | Missing service areas and availability are prompted sequentially. Published profile shows 8 years, the two areas and ₹300. Open its public link. |
| 0:32–0:58 | As Meera, “Indiranagar mein aaj shaam kitchen pipe repair ke liye plumber chahiye.” Confirm, invite Suresh and switch roles. As Suresh, “Aaj 5 baje aa sakta hoon.” As Meera, confirm the proposed slot through the job screen. | New request becomes invited, then slot_proposed, then slot_confirmed. Suresh is the only match. Slot is 17:00–18:00 IST. |
| 0:58–1:36 | As Suresh in the quote context, enter “500 ya 750” and show the clarification. Then “500 rupaye”, “500 nahi, 750” and “iska amount 700 kar do” before pressing confirm. As Meera, “600 rupaye offer karungi” and confirm the counter. As Suresh, accept and confirm the latest quote. | Clarification produces no quote. Older action proposals become superseded. Only ₹700 and ₹600 quote revisions persist. After Meera confirms the counter, the ₹700 revision is superseded, the ₹600 revision is pending and the job remains slot_confirmed. Suresh’s acceptance of the ₹600 revision books the job, inclusive of ₹300. |
| 1:36–2:00 | Confirm contact sharing in each role. As Suresh, confirm “Advance simulated time to slot start” using the job control. Then say “Kaam ho gaya” and confirm completion separately. | Contact stays hidden after the first consent and appears after the second. The banner moves to 17:00 IST. Job moves to completed. Worker outstanding is ₹600. |
| 2:00–2:30 | As Suresh, “500 rupaye cash mile.” Wait for readback, disconnect, then confirm. Reconnect under Suresh before simulated expiry. | Offline badge and pending receipt appear. Confirmed outstanding remains ₹600 while offline. Replay creates a single 50000-paise receipt and shows ₹100 after refresh. Repeat the same confirmation request during rehearsal to verify no extra receipt. |
| 2:30–3:00 | As Meera, submit five stars with the typed comment “Arrived on time”. As Suresh, “Mera kitna paisa pending hai?” Then “Payment reminder ka draft banao.” Confirm creation, review the preview and approve it. | One review linked to the completed job. Actual pending amount is ₹100. Draft amount is 10000 paise and status becomes approved. No delivery is shown. |

Optional rehearsal after capture: from job detail, explicitly reverse the ₹500 cash receipt, observe one reversal and ₹600 outstanding, then confirm a fresh ₹500 receipt to return to ₹100. Check the historical approved draft remains visible with its original snapshot. In an offline failure rehearsal, use a controlled backend clock fixture for expiry, or change the job from another browser session before replay. Verify the queue asks for a fresh online confirmation and creates no receipt.

## Normative voice fixtures

Run with the deterministic adapter and the fixed seed snapshot. Suresh is `worker_suresh` (worker), Meera is `customer_meera` (customer). The fixture aliases `job_1`, `quote_1`, `P500` and `P750` stand for the IDs returned by the corresponding preceding actions. In the table, contexts and payloads are JSON objects. Use `hi-Latn` for the main sequence. Context notation `intent:publish_profile`, `profile_input:PROFILE_BASE` denotes the object with those two keys and the expanded profile fragment as the second value. Clarification payloads are `partial_payload`; for a read, the object is response `data`. The clarification column gives the required field and meaning of `prompt`; wording may be localized. Each utterance gets a new preparation key.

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
| Kaam ho gaya | Suresh / worker | `{"job_id":"job_1"}`; booked, simulated time 17:00 | proposal | complete_job | `{"job_id":"job_1"}` | — | Yes | Job completed; ₹600 outstanding |
| 500 rupaye cash mile. | Suresh / worker | `{"job_id":"job_1"}`; completed, ₹600 outstanding | proposal | record_cash | `{"job_id":"job_1","amount_paise":50000}` | — | Yes, queued offline in demo | One receipt; ₹100 outstanding after replay |
| Mera kitna paisa pending hai? | Suresh / worker | `{}` after receipt | read_result | read_outstanding | `{"outstanding_paise":10000}` | — | No | No mutation |
| Payment reminder ka draft banao. | Suresh / worker | `{"job_id":"job_1"}`; completed, ₹100 outstanding | proposal | create_reminder_draft | `{"job_id":"job_1"}` | — | Yes | Draft created for 10000 paise, status draft |

Invitation, slot confirmation, acceptance of quote_2, consent, clock advance, review and reminder approval use explicit form actions. “Arrived on time” is typed review content. “Advance simulated time to slot start” is a UI control label.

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
