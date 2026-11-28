import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useApp } from '../context/AppProvider'
import { useScreenVoice } from '../context/VoiceProvider'
import { useActorQuery } from '../hooks/useActorQuery'
import { humanApiError } from '../lib/api/errors'
import { readPublicProfile, writePublicProfile } from '../lib/offline/db'
import { canCacheProfile } from '../lib/sanitize'
import { jobStatusLabel, jobStatusTone, localityLabel, professionLabel } from '../lib/labels'
import { formatInr } from '../lib/money'
import { formatBusinessTime } from '../lib/time'
import type { JobListItem, WorkerProfile } from '../types/api'
import { CustomerHome } from './CustomerHome'
import { Card, EmptyState, ErrorBlock, LoadingBlock, Metric, Notice, StatusPill } from '../components/ui'

export function RoleHome() {
  const { actor } = useApp()
  if (!actor) return <Welcome />
  if (actor.role === 'worker') return <WorkerHome />
  return <CustomerHome />
}

function Welcome() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <p className="font-semibold text-indigo">Awaaz se rozgaar</p>
      <h1 className="text-3xl font-semibold leading-tight">Work, spoken plainly.</h1>
      <p className="text-lg">
        Choose Suresh to publish a profile and run a job, or Meera to request a kitchen pipe repair. Voice prepares the
        next step. A button confirms it.
      </p>
      <Card>
        <h2 className="text-xl font-semibold">How a demo turn works</h2>
        <ol className="mt-3 grid gap-3 sm:grid-cols-3">
          <li className="rounded-xl bg-paper px-3 py-3">
            <p className="font-semibold text-navy">1. Speak or type</p>
            <p className="mt-1">The assistant reads it back. Nothing is saved yet.</p>
          </li>
          <li className="rounded-xl bg-paper px-3 py-3">
            <p className="font-semibold text-navy">2. Check the card</p>
            <p className="mt-1">Price, time, and person stay visible before you decide.</p>
          </li>
          <li className="rounded-xl bg-amber-50 px-3 py-3">
            <p className="font-semibold text-navy">3. Press confirm</p>
            <p className="mt-1">Only the button completes a booking, payment, or profile.</p>
          </li>
        </ol>
      </Card>
    </div>
  )
}

function WorkerHome() {
  const { actor, client, readiness, online, dataRevision } = useApp()
  useScreenVoice({})
  const jobs = useActorQuery('jobs', (api) => api.jobs())
  const earnings = useActorQuery('earnings', (api) => api.earnings())
  const [profile, setProfile] = useState<WorkerProfile | null>(null)
  const [profileError, setProfileError] = useState<string | null>(null)

  useEffect(() => {
    if (!actor) return
    let cancelled = false
    const load = async () => {
      if (readiness !== 'ready' || !online) {
        const cached = await readPublicProfile(actor.id).catch(() => null)
        if (!cancelled) setProfile(cached?.value ?? null)
        return
      }
      try {
        const next = await client.profile(actor.id, 'private')
        if (cancelled) return
        setProfile(next)
        setProfileError(null)
        if (canCacheProfile(next)) await writePublicProfile(next).catch(() => undefined)
      } catch (error) {
        if (!cancelled) setProfileError(humanApiError(error))
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [actor, client, dataRevision, online, readiness])

  if (!actor) return null
  const invitations = jobs.state.status === 'ready' ? jobs.state.data.items.filter((job) => job.status === 'invited') : []
  const active =
    jobs.state.status === 'ready'
      ? jobs.state.data.items.filter((job) => job.status === 'slot_proposed' || job.status === 'slot_confirmed' || job.status === 'booked')
      : []
  const completed = jobs.state.status === 'ready' ? jobs.state.data.items.filter((job) => job.status === 'completed') : []

  const outstanding = earnings.state.status === 'ready' ? earnings.state.data.outstanding_paise : null
  const next =
    profile?.status === 'published'
      ? invitations.length > 0
        ? 'A customer is waiting. Open the invitation and propose a time. You can say: Aaj 5 baje aa sakta hoon.'
        : active.length > 0
          ? 'A job is in progress. Open it to agree the price, finish the work, or record cash.'
          : outstanding !== null && outstanding > 0
            ? 'Cash is still due on a finished job. You can say: Mera kitna paisa pending hai?'
            : 'Nothing is waiting. New invitations will show up here.'
      : 'Tell KaamSetu your trade, areas, and visit charge, then confirm publication.'

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="font-semibold text-indigo">Worker workspace</p>
        <h1 className="text-3xl font-semibold">Namaste, {actor.display_name}</h1>
        <p className="mt-1 text-lg">Your jobs, your price, and the cash still due.</p>
      </div>
      <Card emphasis>
        <h2 className="text-xl font-semibold">Next step</h2>
        <p className="mt-1 text-lg">{next}</p>
      </Card>
      {profileError ? <ErrorBlock message={profileError} /> : null}
      <div className="grid gap-3 md:grid-cols-2">
        {profile?.status === 'published' ? (
          <Card>
            <p className="text-base font-semibold text-grove">Profile published</p>
            <p className="mt-1 text-lg">
              {professionLabel(profile.profession ?? 'plumber')} · {profile.experience_years} years ·{' '}
              {profile.visit_fee_paise !== null ? formatInr(profile.visit_fee_paise) : '—'} visit
            </p>
            <p className="mt-1">{profile.service_areas.map(localityLabel).join(', ')}</p>
            <Link className="mt-3 inline-flex min-h-12 items-center font-semibold text-navy underline" to={`/workers/${actor.id}`}>
              Open public profile
            </Link>
          </Card>
        ) : (
          <Card emphasis>
            <h2 className="text-xl font-semibold">Your profile is still a draft</h2>
            <p className="mt-1">Tell KaamSetu who you are, where you work, and when you are free. Then confirm publication.</p>
            <Link
              className="mt-3 inline-flex min-h-12 items-center rounded-xl bg-navy px-4 font-semibold text-white"
              to="/onboarding"
            >
              Complete your profile
            </Link>
          </Card>
        )}
        {earnings.state.status === 'loading' ? <LoadingBlock label="Loading balances…" /> : null}
        {earnings.state.status === 'error' || earnings.state.status === 'offline' ? (
          <ErrorBlock message={earnings.state.message} onRetry={earnings.reload} />
        ) : null}
        {earnings.state.status === 'ready' ? (
          <>
            {earnings.state.fromCache ? (
              <Notice tone="warn">Showing a saved copy of earnings. Receipts still waiting or syncing are not included.</Notice>
            ) : null}
            <Metric label="Received" value={formatInr(earnings.state.data.net_cash_paise)} hint="From the KaamSetu ledger" />
            <Metric label="Outstanding" value={formatInr(earnings.state.data.outstanding_paise)} hint="Still due on finished jobs" />
          </>
        ) : null}
      </div>
      <JobSection
        title="Invitations"
        empty="No invitations yet. When a customer invites you, the job will show up here."
        suggestion="Mera kitna paisa pending hai?"
        jobs={invitations}
        state={jobs.state}
        onRetry={jobs.reload}
      />
      <JobSection title="Active jobs" empty="No active jobs." jobs={active} state={jobs.state} onRetry={jobs.reload} />
      <JobSection
        title="Completed"
        empty="No completed jobs yet."
        suggestion="Kaam ho gaya"
        jobs={completed}
        state={jobs.state}
        onRetry={jobs.reload}
      />
    </div>
  )
}

function JobSection({
  title,
  empty,
  suggestion,
  jobs,
  state,
  onRetry,
}: {
  title: string
  empty: string
  suggestion?: string
  jobs: JobListItem[]
  state: ReturnType<typeof useActorQuery<unknown>>['state']
  onRetry: () => void
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-2xl font-semibold">{title}</h2>
        {state.status === 'ready' ? <p className="font-semibold text-muted">{jobs.length}</p> : null}
      </div>
      {state.status === 'loading' ? <LoadingBlock label="Loading jobs…" /> : null}
      {state.status === 'offline' || state.status === 'error' ? <ErrorBlock message={state.message} onRetry={onRetry} /> : null}
      {state.status === 'ready' && state.fromCache ? (
        <Notice tone="warn">Showing a saved copy from this phone.</Notice>
      ) : null}
      {state.status === 'ready' && jobs.length === 0 ? <EmptyState title={empty} suggestion={suggestion} /> : null}
      <div className="grid gap-3 xl:grid-cols-2">
        {jobs.map((job) => (
          <Link
            key={job.id}
            to={`/jobs/${job.id}`}
            className="flex items-start justify-between gap-3 rounded-2xl border border-line bg-surface p-4 shadow-card hover:border-indigo"
          >
            <span className="min-w-0">
              <span className="block text-lg font-semibold">{job.description}</span>
              <span className="mt-1 block text-muted">Opened {formatBusinessTime(job.created_at)}</span>
            </span>
            <StatusPill tone={jobStatusTone(job.status)}>{jobStatusLabel(job.status)}</StatusPill>
          </Link>
        ))}
      </div>
    </section>
  )
}
