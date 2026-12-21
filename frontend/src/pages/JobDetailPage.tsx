import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useApp } from '../context/AppProvider'
import { useScreenVoice, useVoice } from '../context/VoiceProvider'
import { useActorQuery } from '../hooks/useActorQuery'
import { humanApiError } from '../lib/api/errors'
import { jobStatusLabel, jobStatusTone, localityLabel, professionLabel, roleLabel } from '../lib/labels'
import { formatInr, rupeesToPaise } from '../lib/money'
import { isPendingReceipt, isSyncingReceipt, sumPaise } from '../lib/offline/policy'
import { sanitizeJob } from '../lib/sanitize'
import { formatWindow, isStrictlyAfter, kolkataInputs, scheduledInstant } from '../lib/time'
import { screenContextForJob } from '../lib/voice/context'
import type { JobDetail, MatchItem } from '../types/api'
import { JobTimeline } from '../components/JobTimeline'
import { Button, Card, ErrorBlock, Field, LoadingBlock, Notice, StatusPill, TextArea, TextInput } from '../components/ui'

export function JobDetailPage() {
  const { jobId = '' } = useParams()
  const { actor } = useApp()
  const query = useActorQuery(`job:${jobId}`, (api) => api.job(jobId), sanitizeJob)
  const screen = actor && query.state.status === 'ready' ? screenContextForJob(query.state.data, actor.role) : {}
  useScreenVoice(screen)

  if (!actor) return <p>Choose a demo identity to open this job.</p>
  if (query.state.status === 'loading') return <LoadingBlock label="Loading job…" />
  if (query.state.status === 'missing') return <ErrorBlock message="This job is not on your list." />
  if (query.state.status === 'offline' || query.state.status === 'error' || query.state.status === 'needs-actor') {
    return <ErrorBlock message={query.state.status === 'needs-actor' ? 'Choose a demo identity.' : query.state.message} onRetry={query.reload} />
  }
  return <JobBody job={query.state.data} fromCache={query.state.fromCache} />
}

function JobBody({ job, fromCache }: { job: JobDetail; fromCache: boolean }) {
  const { actor, clock, identities, outbox } = useApp()
  if (!actor) return null
  const forJob = outbox.filter((entry) => entry.jobId === job.id)
  const pendingForJob = forJob.filter(isPendingReceipt)
  const syncingForJob = forJob.filter(isSyncingReceipt)
  const businessNow = clock?.business_now ?? null
  const accepted =
    job.quotations.find((quote) => quote.id === job.accepted_quotation_id) ??
    job.quotations.find((quote) => quote.status === 'accepted')
  const slotReady = Boolean(job.slot_start_at && businessNow && !isStrictlyAfter(job.slot_start_at, businessNow))

  return (
    <div className="job-layout">
    <div className="flex min-w-0 flex-col gap-4">
      <div>
        <p className="text-base font-semibold text-muted">{professionLabel(job.profession)} · {localityLabel(job.service_area)}</p>
        <h1 className="text-3xl font-semibold">{job.description}</h1>
        <div className="mt-2">
          <StatusPill tone={jobStatusTone(job.status)}>{jobStatusLabel(job.status)}</StatusPill>
        </div>
      </div>
      {fromCache ? <Notice tone="warn">Showing a saved copy. Contact details and reminder text stay hidden until you are online.</Notice> : null}
      <Card>
        <p>Customer: {nameOf(identities, job.customer_id)}</p>
        <p>Worker: {job.worker_id ? nameOf(identities, job.worker_id) : 'Not assigned yet'}</p>
        <p>Requested: {formatWindow(job.requested_start_at, job.requested_end_at, businessNow)}</p>
        {job.slot_start_at && job.slot_end_at ? <p>Slot: {formatWindow(job.slot_start_at, job.slot_end_at, businessNow)}</p> : null}
        {job.visit_fee_paise !== null ? <p>Visit charge included in the price: {formatInr(job.visit_fee_paise)}</p> : null}
        {accepted ? <p>Agreed price {formatInr(accepted.amount_paise)}</p> : null}
        {actor.role === 'worker' && job.outstanding_paise !== null ? (
          <p className="mt-2 text-2xl font-semibold">Outstanding {formatInr(job.outstanding_paise)}</p>
        ) : null}
      </Card>
      {pendingForJob.length > 0 ? (
        <Notice tone="warn">
          {formatInr(sumPaise(pendingForJob))} cash is waiting to sync and is not included in the outstanding balance.
        </Notice>
      ) : null}
      {syncingForJob.length > 0 ? (
        <Notice tone="warn">
          {formatInr(sumPaise(syncingForJob))} cash was sent and is not in the outstanding balance until the ledger
          refreshes.
        </Notice>
      ) : null}

      <Matches job={job} />
      <SlotPanel job={job} />
      <QuotePanel job={job} />
      {job.status === 'booked' || job.status === 'completed' ? <ConsentPanel job={job} fromCache={fromCache} /> : null}
      {job.status === 'booked' && actor.role === 'worker' ? (
        <Card>
          <h2 className="text-xl font-semibold">Completion</h2>
          <p className="mt-1">Say “Kaam ho gaya”, then confirm. </p>
          {slotReady ? (
            <PrepareButton
              className="mt-3"
              label="Mark the job complete"
              onPrepare={(prepare) => prepare({ kind: 'complete_job', payload: { job_id: job.id } })}
            />
          ) : (
            <p className="mt-2">Completion opens when the booked slot starts.</p>
          )}
        </Card>
      ) : null}
      {job.status === 'completed' && actor.role === 'worker' ? <LedgerPanel job={job} /> : null}
      {job.status === 'completed' && actor.role === 'customer' ? (
        <Notice>Payment records stay with the worker. You can leave one review.</Notice>
      ) : null}
      {job.status === 'completed' ? <ReviewPanel job={job} /> : null}
      {job.status === 'completed' && actor.role === 'worker' ? <ReminderPanel job={job} fromCache={fromCache} /> : null}
    </div>
    <JobTimeline
      job={job}
      customerName={nameOf(identities, job.customer_id)}
      workerName={job.worker_id ? nameOf(identities, job.worker_id) : null}
      businessNow={businessNow}
    />
    </div>
  )
}

function nameOf(identities: { id: string; display_name: string }[], id: string): string {
  return identities.find((identity) => identity.id === id)?.display_name ?? id
}

function Matches({ job }: { job: JobDetail }) {
  const { actor, client, dataRevision } = useApp()
  const [items, setItems] = useState<MatchItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (actor?.role !== 'customer' || job.status !== 'requested') return
    let cancelled = false
    client
      .matches(job.id)
      .then((result) => {
        if (!cancelled) setItems(result.items)
      })
      .catch((loadError) => {
        if (!cancelled) setError(humanApiError(loadError))
      })
    return () => {
      cancelled = true
    }
  }, [actor?.role, client, dataRevision, job.id, job.status])

  if (actor?.role !== 'customer' || job.status !== 'requested') return null
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-2xl font-semibold">Matching workers</h2>
      {error ? <ErrorBlock message={error} /> : null}
      {items === null && !error ? <LoadingBlock label="Finding workers…" /> : null}
      {items && items.length === 0 ? <p>No published worker fits this profession, area, and time.</p> : null}
      {items?.map((match) => (
        <Card key={match.worker_id} emphasis>
          <h3 className="text-xl font-semibold">{match.display_name}</h3>
          <p>Visit charge {formatInr(match.visit_fee_paise)}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link className="inline-flex min-h-12 items-center rounded-2xl border border-line bg-white px-4 font-semibold" to={`/workers/${match.worker_id}`}>
              View profile
            </Link>
            <PrepareButton
              label={`Invite ${match.display_name}`}
              onPrepare={(prepare) =>
                prepare({ kind: 'invite_worker', payload: { job_id: job.id, worker_id: match.worker_id } })
              }
            />
          </div>
        </Card>
      ))}
    </section>
  )
}

function SlotPanel({ job }: { job: JobDetail }) {
  const { actor } = useApp()
  const [time, setTime] = useState('17:00')
  const [error, setError] = useState<string | null>(null)
  const [date, setDate] = useState('')
  if (!actor) return null
  if (job.status === 'invited' && actor.role === 'worker') {
    return (
      <Card emphasis>
        <h2 className="text-xl font-semibold">Propose a time</h2>
        <p className="mt-1">Say “Aaj 5 baje aa sakta hoon”, or pick a time inside the request window. The slot is one hour.</p>
        <Field label="Slot date (IST)">
          <TextInput type="date" value={date || kolkataInputs(job.requested_start_at).date} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field label="Start time">
          <TextInput type="time" value={time} onChange={(event) => setTime(event.target.value)} />
        </Field>
        {error ? <Notice tone="warn">{error}</Notice> : null}
        <PrepareButton
          className="mt-3"
          label="Prepare time proposal"
          onPrepare={(prepare) => {
            const slot = scheduledInstant(date || kolkataInputs(job.requested_start_at).date, time)
            if (!slot) {
              setError('Choose a valid start time.')
              return
            }
            setError(null)
            return prepare({ kind: 'propose_slot', payload: { job_id: job.id, slot_start_at: slot } })
          }}
        />
      </Card>
    )
  }
  if (job.status === 'slot_proposed' && actor.role === 'customer' && job.slot_start_at && job.slot_end_at) {
    return (
      <Card emphasis>
        <h2 className="text-xl font-semibold">Confirm this time</h2>
        <p className="mt-1">{formatWindow(job.slot_start_at, job.slot_end_at, null)}</p>
        <PrepareButton
          className="mt-3"
          label="Prepare time confirmation"
          onPrepare={(prepare) => prepare({ kind: 'confirm_slot', payload: { job_id: job.id } })}
        />
      </Card>
    )
  }
  return null
}

function QuotePanel({ job }: { job: JobDetail }) {
  const { actor } = useApp()
  const [amount, setAmount] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (!actor) return null
  if (job.quotations.length === 0 && job.status !== 'slot_confirmed') return null
  const pending = job.quotations.find((quote) => quote.status === 'pending')
  const canPropose = job.status === 'slot_confirmed' && actor.role === 'worker' && !pending && job.quotations.length === 0
  const canCounter = Boolean(pending && job.status === 'slot_confirmed' && pending.proposed_by_role !== actor.role)
  const canAccept = canCounter

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-2xl font-semibold">Price</h2>
      {job.quotations.length === 0 ? <p>No quotation yet.</p> : null}
      {job.quotations.map((quote) => (
        <Card
          key={quote.id}
          className={quote.status === 'pending' ? 'border-amber-300' : quote.status === 'accepted' ? 'border-grove' : undefined}
        >
          <p className="text-lg font-semibold">
            {formatInr(quote.amount_paise)} · revision {quote.revision}
          </p>
          <p>
            {roleLabel(quote.proposed_by_role)} · {quote.status}
          </p>
        </Card>
      ))}
      {pending && pending.proposed_by_role === actor.role ? <p>Waiting for the other person to accept or counter.</p> : null}
      {canPropose || canCounter ? (
        <Card emphasis>
          <Field label={canCounter ? 'Counteroffer in rupees' : 'Quotation in rupees'} hint="The visit charge is included, not added on top.">
            <TextInput inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
          </Field>
          {error ? <Notice tone="warn">{error}</Notice> : null}
          <PrepareButton
            className="mt-3"
            label={canCounter ? 'Prepare counteroffer' : 'Prepare quotation'}
            onPrepare={(prepare) => {
              const paise = rupeesToPaise(amount, true)
              if (paise === null) {
                setError('Enter a rupee amount such as 700 or 600.50.')
                return
              }
              setError(null)
              if (canCounter && pending) {
                return prepare({
                  kind: 'counter_quote',
                  payload: { job_id: job.id, quotation_id: pending.id, amount_paise: paise },
                })
              }
              return prepare({ kind: 'propose_quote', payload: { job_id: job.id, amount_paise: paise } })
            }}
          />
        </Card>
      ) : null}
      {canAccept && pending ? (
        <PrepareButton
          label={`Prepare to accept ${formatInr(pending.amount_paise)} and book`}
          onPrepare={(prepare) =>
            prepare({ kind: 'accept_quote', payload: { job_id: job.id, quotation_id: pending.id } })
          }
        />
      ) : null}
    </section>
  )
}

function ConsentPanel({ job, fromCache }: { job: JobDetail; fromCache: boolean }) {
  const { actor } = useApp()
  if (!actor) return null
  const mine = actor.role === 'worker' ? job.worker_contact_consented_at : job.customer_contact_consented_at
  return (
    <Card emphasis={!mine}>
      <h2 className="text-xl font-semibold">Contact</h2>
      {fromCache ? <p className="mt-2">Contact details are not saved on this phone.</p> : null}
      {!fromCache && job.counterparty_contact ? (
        <p className="mt-2 text-lg font-semibold">Demo contact: {job.counterparty_contact}</p>
      ) : null}
      {!fromCache && !job.counterparty_contact && mine ? (
        <p className="mt-2">Your consent is saved. Contact stays hidden until you both agree.</p>
      ) : null}
      {!mine ? (
        <PrepareButton
          className="mt-3"
          label="Prepare contact consent"
          onPrepare={(prepare) => prepare({ kind: 'consent_contact', payload: { job_id: job.id } })}
        />
      ) : null}
    </Card>
  )
}

function LedgerPanel({ job }: { job: JobDetail }) {
  const [amount, setAmount] = useState('')
  const paise = rupeesToPaise(amount)
  const outstanding = job.outstanding_paise ?? 0
  const error = paise === null ? (amount ? 'Enter a positive amount in rupees with up to two decimal places.' : null)
    : paise > outstanding ? `Enter at most ${formatInr(outstanding)}, the amount still outstanding.` : null
  const reversed = new Set(
    job.transactions.map((transaction) => transaction.reverses_transaction_id).filter((id): id is string => Boolean(id)),
  )
  const recordedNet = job.transactions.reduce(
    (sum, transaction) => sum + (transaction.kind === 'cash_receipt' ? transaction.amount_paise : -transaction.amount_paise),
    0,
  )
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-2xl font-semibold">Cash</h2>
      <p>Say “500 rupaye cash mile”, check the readback, then confirm. Outstanding updates only after KaamSetu accepts it.</p>
      {job.transactions.length > 0 ? <p className="text-lg font-semibold">Net recorded in this ledger {formatInr(recordedNet)}</p> : null}
      {job.transactions.length === 0 ? <p>No cash recorded yet.</p> : null}
      {job.transactions.map((transaction) => (
        <Card key={transaction.id}>
          <p className="text-lg font-semibold">
            {transaction.kind === 'cash_receipt' ? 'Receipt' : 'Reversal'} {formatInr(transaction.amount_paise)}
          </p>
          {transaction.kind === 'cash_receipt' && !reversed.has(transaction.id) ? (
            <PrepareButton
              className="mt-3"
              variant="danger"
              label={`Reverse this ${formatInr(transaction.amount_paise)} receipt`}
              onPrepare={(prepare) =>
                prepare({ kind: 'reverse_cash', payload: { job_id: job.id, transaction_id: transaction.id } })
              }
            />
          ) : null}
        </Card>
      ))}
      <Card emphasis>
        <Field label="Cash received, in rupees">
          <TextInput inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </Field>
        {error ? <Notice tone="warn">{error}</Notice> : null}
        <PrepareButton
          className="mt-3"
          label="Prepare cash receipt"
          disabled={paise === null || paise > outstanding}
          onPrepare={(prepare) => {
            if (paise === null || paise > outstanding) return
            return prepare({ kind: 'record_cash', payload: { job_id: job.id, amount_paise: paise } })
          }}
        />
      </Card>
    </section>
  )
}

function ReviewPanel({ job }: { job: JobDetail }) {
  const { actor } = useApp()
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (!actor) return null
  if (job.review) {
    return (
      <Card>
        <h2 className="text-xl font-semibold">Review</h2>
        <p className="mt-1">
          {job.review.rating} of 5. {job.review.comment}
        </p>
      </Card>
    )
  }
  if (actor.role !== 'customer') return null
  return (
    <Card>
      <h2 className="text-xl font-semibold">Review</h2>
      <fieldset className="mt-2">
        <legend className="font-semibold">Stars</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5].map((value) => (
            <label key={value} className="inline-flex min-h-12 items-center gap-2 rounded-full border border-line bg-white px-3">
              <input type="radio" name="rating" checked={rating === value} onChange={() => setRating(value)} />
              {value} {value === 1 ? 'star' : 'stars'}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Comment">
        <TextArea value={comment} onChange={(event) => setComment(event.target.value)} />
      </Field>
      {error ? <Notice tone="warn">{error}</Notice> : null}
      <PrepareButton
        className="mt-3"
        label="Prepare review"
        onPrepare={(prepare) => {
          const trimmed = comment.trim()
          if (rating < 1 || rating > 5) {
            setError('Choose a rating from 1 to 5.')
            return
          }
          if ([...trimmed].length > 500) {
            setError('Keep the comment within 500 characters.')
            return
          }
          setError(null)
          return prepare({ kind: 'submit_review', payload: { job_id: job.id, rating, comment: trimmed } })
        }}
      />
    </Card>
  )
}

function ReminderPanel({ job, fromCache }: { job: JobDetail; fromCache: boolean }) {
  const outstanding = job.outstanding_paise ?? 0
  // Drafts are oldest first; each new draft changes the job version.
  const latest = job.reminder_drafts.at(-1)
  const currentDraft =
    latest?.status === 'draft' && outstanding > 0 && latest.amount_paise === outstanding ? latest : null
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-2xl font-semibold">Reminder draft</h2>
      <p>Send a payment reminder to the customer’s KaamSetu workspace.</p>
      {job.reminder_drafts.map((draft) => (
        <Card key={draft.id}>
          <p className="font-semibold">
            {draft.status === 'approved' ? 'Approved' : 'Draft'} · {formatInr(draft.amount_paise)}
          </p>
          <p className="mt-2">{fromCache && draft.text === '' ? 'Reminder text is hidden offline.' : draft.text}</p>
          {draft.status === 'draft' && draft !== currentDraft ? (
            <p className="mt-2 font-semibold text-amberInk">
              Outdated draft. This reminder cannot be sent.
              {draft === latest && outstanding > 0
                ? ` Prepare a new draft for ${formatInr(outstanding)}.`
                : null}
            </p>
          ) : null}
          {draft === currentDraft && !fromCache ? (
            <PrepareButton
              className="mt-3"
              label="Review and send reminder"
              onPrepare={(prepare) =>
                prepare({ kind: 'approve_reminder_draft', payload: { job_id: job.id, draft_id: draft.id } })
              }
            />
          ) : null}
        </Card>
      ))}
      {outstanding > 0 ? (
        <PrepareButton
          label="Prepare reminder draft"
          onPrepare={(prepare) => prepare({ kind: 'create_reminder_draft', payload: { job_id: job.id } })}
        />
      ) : (
        <p>A reminder needs an outstanding balance.</p>
      )}
    </section>
  )
}

function PrepareButton({
  label,
  onPrepare,
  className,
  variant = 'primary',
  disabled = false,
}: {
  label: string
  onPrepare: (prepare: ReturnType<typeof useVoice>['prepare']) => Promise<void> | void
  className?: string
  variant?: 'primary' | 'quiet' | 'danger' | 'accent'
  disabled?: boolean
}) {
  const voice = useVoice()
  return (
    <Button
      className={className}
      variant={variant}
      disabled={disabled}
      onClick={() => {
        void Promise.resolve(onPrepare(voice.prepare)).catch(() => undefined)
      }}
    >
      {label}
    </Button>
  )
}
