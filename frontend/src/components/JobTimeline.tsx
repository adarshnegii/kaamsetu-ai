import { roleLabel } from '../lib/labels'
import { formatInr } from '../lib/money'
import { formatBusinessTime, formatWindow } from '../lib/time'
import type { JobDetail } from '../types/api'

type TimelineItem = {
  id: string
  title: string
  detail?: string
}

export function buildJobTimeline(
  job: JobDetail,
  names: { customer: string; worker: string | null },
  businessNow: string | null,
): TimelineItem[] {
  const items: TimelineItem[] = [
    {
      id: 'requested',
      title: 'Request posted',
      detail: `${names.customer} · ${formatWindow(job.requested_start_at, job.requested_end_at, businessNow)}`,
    },
  ]
  if (job.worker_id) {
    items.push({
      id: 'worker',
      title: 'Worker joined this job',
      detail: names.worker ?? job.worker_id,
    })
  }
  if (job.slot_start_at && job.slot_end_at) {
    const agreed = job.status === 'slot_confirmed' || job.status === 'booked' || job.status === 'completed'
    items.push({
      id: 'slot',
      title: agreed ? 'Appointment agreed' : 'Appointment suggested',
      detail: formatWindow(job.slot_start_at, job.slot_end_at, businessNow),
    })
  }
  for (const quote of [...job.quotations].sort((left, right) => left.revision - right.revision)) {
    const agreed = quote.status === 'accepted'
    const detail = [
      `Revision ${quote.revision}`,
      quote.status === 'superseded' ? 'Replaced by a later offer' : quote.status === 'pending' ? 'Waiting for a response' : 'Agreed',
      quote.accepted_at ? formatBusinessTime(quote.accepted_at) : null,
    ]
      .filter((part): part is string => Boolean(part))
      .join(' · ')
    items.push({
      id: quote.id,
      title: `${roleLabel(quote.proposed_by_role)} ${agreed ? 'price agreed' : 'price offer'} ${formatInr(quote.amount_paise)}`,
      detail,
    })
  }
  if (job.status === 'booked' || job.status === 'completed') {
    items.push({
      id: 'booking',
      title: job.status === 'completed' ? 'Booking finished' : 'Booking in place',
    })
  }
  if (job.worker_contact_consented_at) {
    items.push({
      id: 'worker-consent',
      title: 'Worker allowed contact sharing',
      detail: formatBusinessTime(job.worker_contact_consented_at),
    })
  }
  if (job.customer_contact_consented_at) {
    items.push({
      id: 'customer-consent',
      title: 'Customer allowed contact sharing',
      detail: formatBusinessTime(job.customer_contact_consented_at),
    })
  }
  if (job.status === 'completed') {
    items.push({ id: 'done', title: 'Work marked complete' })
  }
  for (const transaction of job.transactions) {
    items.push({
      id: transaction.id,
      title:
        transaction.kind === 'cash_receipt'
          ? `Cash entered ${formatInr(transaction.amount_paise)}`
          : `Cash entry reversed ${formatInr(transaction.amount_paise)}`,
      detail: transaction.reverses_transaction_id ? 'Offsets an earlier receipt' : undefined,
    })
  }
  if (job.review) {
    items.push({
      id: job.review.id,
      title: `Customer left ${job.review.rating} of 5`,
    })
  }
  for (const draft of job.reminder_drafts) {
    items.push({
      id: draft.id,
      title: draft.status === 'approved' ? 'Reminder kept in KaamSetu' : 'Reminder draft saved',
      detail: formatInr(draft.amount_paise),
    })
  }
  return items
}

export function JobTimeline({
  job,
  customerName,
  workerName,
  businessNow,
}: {
  job: JobDetail
  customerName: string
  workerName: string | null
  businessNow: string | null
}) {
  const items = buildJobTimeline(job, { customer: customerName, worker: workerName }, businessNow)
  return (
    <aside className="job-timeline rounded-2xl border border-line bg-surface p-4 shadow-card" aria-label="Job history">
      <h2 className="text-xl font-semibold">What has happened</h2>
      <p className="mt-1 text-muted">Only steps KaamSetu has recorded.</p>
      <ol className="mt-4">
        {items.map((item, index) => {
          const latest = index === items.length - 1
          return (
            <li key={item.id} className="relative pb-4 pl-6 last:pb-0">
              <span
                className={latest ? 'absolute left-0 top-1.5 h-3 w-3 rounded-full bg-saffron' : 'absolute left-0 top-1.5 h-3 w-3 rounded-full bg-grove'}
                aria-hidden="true"
              />
              {index < items.length - 1 ? (
                <span className="absolute bottom-0 left-[5px] top-4 w-0.5 bg-line" aria-hidden="true" />
              ) : null}
              <p className="font-semibold">{item.title}</p>
              {item.detail ? <p className="text-muted">{item.detail}</p> : null}
            </li>
          )
        })}
      </ol>
    </aside>
  )
}
