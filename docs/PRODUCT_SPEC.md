# Product specification

## Personas

- **Suresh, plumber.** Uses Hindi and Hinglish on a phone, works across nearby neighborhoods, takes cash and tracks unpaid dues.
- **Meera, customer.** Wants a kitchen pipe repaired today, needs a clear price and time, and controls when her contact is shared.
- **Demo operator.** Switches between synthetic identities to show both sides of one booking and recover from connectivity loss.

## Scope

| Priority | Scope |
| --- | --- |
| P0 | Worker profile, guided completion, voice readback and publishing; customer request and match; slot proposal and confirmation; quote and counter; two-party booking and contact consent; completion, cash ledger, outstanding query, review and in-app reminder delivery |
| P0 | Hindi, Hinglish and English command coverage for the scripted journey; editable text, context-bound amounts, explicit correction and clarification, eligible payment reversal, interruptible synthesis, visible voice and offline states, cached reads and confirmed cash replay |
| P1 | Optional cloud interpretation adapter, broader utterance coverage and additional browser polish |
| Deferred | Production authentication, open registration, GPS/radius matching, calendar integration, payment processing, outbound message delivery, full offline editing and dispute handling |

## Golden journey

Suresh introduces himself through guided voice or editable text and confirms publication. Meera chooses immediate service or schedules a valid IST window. Matching uses profession, service area and availability. The invited worker proposes a slot, the customer confirms it, and the opposite party accepts the current quote to book. Contact sharing requires both parties' consent. Asha's labelled demo booking has a past slot and can be completed immediately with explicit confirmation. After a ₹500 receipt on the ₹600 job, Asha sends a confirmed in-app reminder and Meera opens it from her workspace.

## Screen inventory

| View | Required content and actions |
| --- | --- |
| All routes | Online/offline and pending receipt state |
| Demo entry | Worker/customer identity switch and connection status |
| Worker onboarding | Transcript, missing fields, profile summary, playback controls and publish confirmation |
| Shareable profile | Published name, profession, experience, base area, service areas, availability and visit fee |
| Customer request and matches | Description, profession, service area, local date/time window, matching profiles and invite |
| Job detail for both roles | Time proposal, quote/counter, confirmation, booking, consent, completion, review and eligible confirmed cash reversal |
| Worker earnings | Confirmed cash, outstanding amount, pending offline items and reminder |
| Voice controls across private views | Editable input, listening/processing/speaking/confirmation/offline state and stop playback |

## Acceptance criteria

- Incomplete profiles prompt for missing fields. Publication requires a reviewed summary and an explicit confirmation.
- Today resolves against server time in Asia/Kolkata. The worker may confirm completion at or after the booked start. An unconfirmed area or unavailable worker is excluded from matching. An overlapping booked time cannot be double booked at booking confirmation.
- The final ₹600 includes the ₹300 visit fee. A counter supersedes its predecessor. Booking requires agreement on the same quote and the confirmed time.
- Both parties see contact details only after both independently consent. A completed job accepts one customer review and worker-only cash entries.
- A successful ₹500 cash record yields ₹100 outstanding. An explicit correction supersedes the old proposal. Ambiguity yields a question and no mutation. Reversal on job detail requires explicit confirmation and appends a compensating entry.
- Offline cash is visibly pending until synchronization succeeds. Network retries cannot create duplicate transactions. Reminder approval creates a persisted notification for the associated customer.
- A user can complete the flow with typing even when synthesis voices are unavailable. Clarification and readback appear as text and are announced through accessible live regions. Speech recognition is progressive enhancement and playback is interruptible. Record the demo in desktop Chrome on localhost.

## Prototype limitations

Demo identity switching and headers are spoofable and are not production authentication. Use synthetic data and a trusted demo environment. The parser covers a deliberate command vocabulary. Speech support depends on browser and connection. Wispr Flow may enter text through the editable field as dictation; the prototype claims no official SDK or API integration. Matching uses configured locality names and explicit availability windows. Cash entries track reported receipts and balances.
