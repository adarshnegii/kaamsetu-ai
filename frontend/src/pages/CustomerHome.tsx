import { Link, useNavigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useApp } from '../context/AppProvider'
import { useScreenVoice, useVoice } from '../context/VoiceProvider'
import { useActorQuery } from '../hooks/useActorQuery'
import { resultJobId, jobStatusLabel, jobStatusTone, localityLabel, professionLabel } from '../lib/labels'
import { eveningWindow, formatWindow } from '../lib/time'
import { LOCALITIES, PROFESSIONS, type Locality, type Profession } from '../types/api'
import { Button, Card, EmptyState, ErrorBlock, Field, LoadingBlock, Notice, SelectInput, StatusPill, TextArea } from '../components/ui'

export function CustomerHome() {
  const { actor } = useApp()
  useScreenVoice({})
  if (!actor) return <p>Choose a demo identity to continue.</p>
  if (actor.role !== 'customer') return <p>Switch to a customer demo identity to request a service.</p>
  return <CustomerHomeBody />
}

function CustomerHomeBody() {
  const { actor, clock } = useApp()
  const voice = useVoice()
  const { onCommitted, prepare } = voice
  const navigate = useNavigate()
  const jobs = useActorQuery('jobs', (api) => api.jobs())
  const [description, setDescription] = useState('')
  const [profession, setProfession] = useState<Profession>('plumber')
  const [area, setArea] = useState<Locality>('indiranagar')
  const [start, setStart] = useState<string | null>(null)
  const [end, setEnd] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    if (!clock) return
    const window = eveningWindow(clock.business_now)
    setStart(window.start)
    setEnd(window.end)
  }, [clock])

  useEffect(() => {
    return onCommitted((response) => {
      const jobId = resultJobId(response.result)
      if (response.kind === 'create_job' && jobId) navigate(`/jobs/${jobId}`)
    })
  }, [navigate, onCommitted])

  if (!actor) return null

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="font-semibold text-indigo">Customer workspace</p>
        <h1 id="request" className="text-3xl font-semibold">
          What should we get done?
        </h1>
        <p className="mt-1 text-lg">
          Speak or type the request, then confirm it. Example: Indiranagar mein aaj shaam kitchen pipe repair ke liye
          plumber chahiye.
        </p>
      </div>
      <Card emphasis>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (!start || !end) {
              setFormError('Simulated business time is unavailable, so the evening window cannot be set yet.')
              return
            }
            const trimmed = description.trim()
            if (trimmed.length < 1 || trimmed.length > 500) {
              setFormError('Describe the work in 1 to 500 characters.')
              return
            }
            setFormError(null)
            void prepare({
                kind: 'create_job',
                payload: {
                  description: trimmed,
                  profession,
                  service_area: area,
                  requested_start_at: start,
                  requested_end_at: end,
                },
              })
              .catch(() => undefined)
          }}
        >
          <Field label="What needs doing?">
            <TextArea value={description} onChange={(event) => setDescription(event.target.value)} />
          </Field>
          <Field label="Profession">
            <SelectInput value={profession} onChange={(event) => setProfession(event.target.value as Profession)}>
              {PROFESSIONS.map((item) => (
                <option key={item} value={item}>
                  {professionLabel(item)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="Area">
            <SelectInput value={area} onChange={(event) => setArea(event.target.value as Locality)}>
              {LOCALITIES.map((item) => (
                <option key={item} value={item}>
                  {localityLabel(item)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <p>
            {start && end && clock
              ? `Requested window: ${formatWindow(start, end, clock.business_now)}`
              : 'Waiting for the demo clock to set today’s evening window.'}
          </p>
          {formError ? <Notice tone="warn">{formError}</Notice> : null}
          <Button type="submit" variant="accent">
            Prepare request
          </Button>
        </form>
      </Card>
      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-semibold">Your requests</h2>
        {jobs.state.status === 'loading' ? <LoadingBlock label="Loading requests…" /> : null}
        {jobs.state.status === 'error' || jobs.state.status === 'offline' ? (
          <ErrorBlock message={jobs.state.message} onRetry={jobs.reload} />
        ) : null}
        {jobs.state.status === 'ready' && jobs.state.fromCache ? <Notice tone="warn">Showing a saved copy from this phone.</Notice> : null}
        {jobs.state.status === 'ready' && jobs.state.data.items.length === 0 ? (
          <EmptyState
            title="No requests yet."
            suggestion="Indiranagar mein aaj shaam kitchen pipe repair ke liye plumber chahiye."
          />
        ) : null}
        <div className="grid gap-3 xl:grid-cols-2">
          {jobs.state.status === 'ready'
            ? jobs.state.data.items.map((job) => (
                <Link
                  key={job.id}
                  to={`/jobs/${job.id}`}
                  className="flex items-start justify-between gap-3 rounded-2xl border border-line bg-surface p-4 shadow-card hover:border-indigo"
                >
                  <span className="block text-lg font-semibold">{job.description}</span>
                  <StatusPill tone={jobStatusTone(job.status)}>{jobStatusLabel(job.status)}</StatusPill>
                </Link>
              ))
            : null}
        </div>
      </section>
    </div>
  )
}
