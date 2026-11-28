import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useApp } from '../context/AppProvider'
import { useScreenVoice } from '../context/VoiceProvider'
import { useActorQuery } from '../hooks/useActorQuery'
import { humanApiError } from '../lib/api/errors'
import { readPublicProfile, writePublicProfile } from '../lib/offline/db'
import { canCacheProfile } from '../lib/sanitize'
import { jobStatusLabel, localityLabel, professionLabel } from '../lib/labels'
import { formatInr } from '../lib/money'
import type { JobListItem, WorkerProfile } from '../types/api'
import { CustomerHome } from './CustomerHome'
import { Card, ErrorBlock, LoadingBlock, Notice, StatusPill } from '../components/ui'

export function RoleHome() {
  const { actor } = useApp()
  if (!actor) return <Welcome />
  if (actor.role === 'worker') return <WorkerHome />
  return <CustomerHome />
}

function Welcome() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-3xl font-semibold leading-tight">Work, spoken plainly.</h1>
      <p className="text-lg">
        Choose Suresh to publish a profile and run a job, or Meera to request a kitchen pipe repair. Voice prepares the
        next step. A button confirms it.
      </p>
    </div>
  )
}

function WorkerHome() {
  const { actor, client, readiness, online, dataRevision } = useApp()
  useScreenVoice({})
  const jobs = useActorQuery('jobs', (api) => api.jobs())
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

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-3xl font-semibold">Namaste, {actor.display_name}</h1>
      <p className="text-lg">Your jobs, your price, and the cash still due.</p>
      {profileError ? <ErrorBlock message={profileError} /> : null}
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
        <Card>
          <h2 className="text-xl font-semibold">Your profile is still a draft</h2>
          <p className="mt-1">Tell KaamSetu who you are, where you work, and when you are free. Then confirm publication.</p>
          <Link
            className="mt-3 inline-flex min-h-12 items-center rounded-2xl bg-navy px-4 font-semibold text-white"
            to="/onboarding"
          >
            Complete your profile
          </Link>
        </Card>
      )}
      <JobSection title="Invitations" empty="No invitations yet. When a customer invites you, the job will show up here." jobs={invitations} state={jobs.state} onRetry={jobs.reload} />
      <JobSection title="Active jobs" empty="No active jobs." jobs={active} state={jobs.state} onRetry={jobs.reload} />
      <JobSection title="Completed" empty="No completed jobs yet." jobs={completed} state={jobs.state} onRetry={jobs.reload} />
    </div>
  )
}

function JobSection({
  title,
  empty,
  jobs,
  state,
  onRetry,
}: {
  title: string
  empty: string
  jobs: JobListItem[]
  state: ReturnType<typeof useActorQuery<unknown>>['state']
  onRetry: () => void
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-2xl font-semibold">{title}</h2>
      {state.status === 'loading' ? <LoadingBlock label="Loading jobs…" /> : null}
      {state.status === 'offline' || state.status === 'error' ? <ErrorBlock message={state.message} onRetry={onRetry} /> : null}
      {state.status === 'ready' && state.fromCache ? (
        <Notice tone="warn">Showing a saved copy from this phone.</Notice>
      ) : null}
      {state.status === 'ready' && jobs.length === 0 ? <p>{empty}</p> : null}
      {jobs.map((job) => (
        <Link key={job.id} to={`/jobs/${job.id}`} className="rounded-3xl border border-line bg-white p-4 shadow-card">
          <span className="block text-lg font-semibold">{job.description}</span>
          <StatusPill>{jobStatusLabel(job.status)}</StatusPill>
        </Link>
      ))}
    </section>
  )
}
