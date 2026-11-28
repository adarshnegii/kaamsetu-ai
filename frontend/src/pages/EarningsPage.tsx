import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useApp } from '../context/AppProvider'
import { useScreenVoice } from '../context/VoiceProvider'
import { useActorQuery } from '../hooks/useActorQuery'
import { humanApiError } from '../lib/api/errors'
import { formatInr } from '../lib/money'
import { isPendingReceipt, isSyncingReceipt, sumPaise } from '../lib/offline/policy'
import type { EarningsItem } from '../types/api'
import { Button, ErrorBlock, LoadingBlock, Metric, Notice } from '../components/ui'

export function EarningsPage() {
  const { actor, outbox } = useApp()
  useScreenVoice({})
  const { client } = useApp()
  const earnings = useActorQuery('earnings', (api) => api.earnings())
  const [more, setMore] = useState<EarningsItem[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [moreError, setMoreError] = useState<string | null>(null)
  useEffect(() => {
    if (earnings.state.status === 'ready') {
      setCursor(earnings.state.data.next_cursor)
      setMore([])
    }
  }, [earnings.state])
  if (!actor) return <p>Choose a demo identity to continue.</p>
  if (actor.role !== 'worker') return <p>Switch to a worker demo identity to see earnings.</p>

  const pending = sumPaise(outbox.filter(isPendingReceipt))
  const syncing = sumPaise(outbox.filter(isSyncingReceipt))

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="font-semibold text-indigo">Worker workspace</p>
        <h1 className="text-3xl font-semibold">Earnings</h1>
        <p className="mt-1 text-lg">Ask “Mera kitna paisa pending hai?” Balances come from KaamSetu, not from this phone.</p>
      </div>
      {earnings.state.status === 'loading' ? <LoadingBlock label="Loading earnings…" /> : null}
      {earnings.state.status === 'error' || earnings.state.status === 'offline' ? (
        <ErrorBlock message={earnings.state.message} onRetry={earnings.reload} />
      ) : null}
      {earnings.state.status === 'ready' ? (
        <>
          {earnings.state.fromCache ? (
            <Notice tone="warn">Showing a saved copy. It does not include receipts still waiting to sync.</Notice>
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Metric label="Received" value={formatInr(earnings.state.data.net_cash_paise)} hint="Confirmed cash, after reversals" />
            <Metric label="Outstanding" value={formatInr(earnings.state.data.outstanding_paise)} hint="Still due on finished jobs" />
          </div>
            <Notice tone={pending > 0 || syncing > 0 ? 'warn' : 'info'}>
            {pending > 0
              ? `${formatInr(pending)} is waiting to sync on this phone and is not included in the outstanding balance.`
              : null}{' '}
            {syncing > 0
              ? `${formatInr(syncing)} has been sent and is not in the outstanding balance until KaamSetu returns the updated ledger.`
              : null}
            {pending === 0 && syncing === 0 ? 'No cash receipts are waiting on this phone.' : null}
          </Notice>
          <section className="flex flex-col gap-3">
            <h2 className="text-2xl font-semibold">By job</h2>
            {earnings.state.data.items.length === 0 ? <p>No completed paid jobs yet.</p> : null}
            {[...earnings.state.data.items, ...more].map((item) => (
              <Link key={item.job_id} to={`/jobs/${item.job_id}`} className="rounded-2xl border border-line bg-surface p-4 shadow-card hover:border-indigo">
                <span className="block text-lg font-semibold">Open job</span>
                <span className="mt-1 block">Accepted {formatInr(item.accepted_amount_paise)}</span>
                <span className="block">Received {formatInr(item.net_cash_paise)}</span>
                <span className="block">Outstanding {formatInr(item.outstanding_paise)}</span>
              </Link>
            ))}
          </section>
          {moreError ? <Notice tone="warn">{moreError}</Notice> : null}
          {cursor ? (
            <Button
              variant="quiet"
              onClick={() => {
                void client
                  .earnings(cursor)
                  .then((page) => {
                    setMore((current) => [...current, ...page.items])
                    setCursor(page.next_cursor)
                    setMoreError(null)
                  })
                  .catch((error) => setMoreError(humanApiError(error)))
              }}
            >
              Load more jobs
            </Button>
          ) : null}
        </>
      ) : null}
    </div>
  )
}
