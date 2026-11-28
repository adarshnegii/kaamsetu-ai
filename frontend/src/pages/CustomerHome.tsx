import { recognitionAvailable, startRecognition, type RecognitionSession } from '../lib/voice/speech'
import { formatInr } from '../lib/money'
import { Link, useNavigate } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../context/AppProvider'
import { useScreenVoice, useVoice } from '../context/VoiceProvider'
import { useActorQuery } from '../hooks/useActorQuery'
import { resultJobId, jobStatusLabel, jobStatusTone, localityLabel, professionLabel } from '../lib/labels'
import { kolkataInputs, scheduledInstant } from '../lib/time'
import { LOCALITIES, PROFESSIONS, type Locality, type Profession } from '../types/api'
import { Button, Card, EmptyState, ErrorBlock, Field, LoadingBlock, Notice, SelectInput, StatusPill, TextArea, TextInput } from '../components/ui'

export function CustomerHome() {
  const { actor } = useApp()
  useScreenVoice({ intent: 'create_job' })
  if (!actor) return <p>Choose a demo identity to continue.</p>
  if (actor.role !== 'customer') return <p>Switch to a customer demo identity to request a service.</p>
  return <CustomerHomeBody key={actor.id} />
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
  const [scheduleMode, setScheduleMode] = useState<'immediate' | 'scheduled'>('immediate')
  const [schedule, setSchedule] = useState({ date: '', start: '', endDate: '', end: '' })
  const scheduleInitialized = useRef(false)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    if (!clock || scheduleInitialized.current) return
    scheduleInitialized.current = true
    const now = Date.parse(clock.business_now)
    const start = kolkataInputs(new Date(now + 15 * 60_000).toISOString())
    const end = kolkataInputs(new Date(now + 135 * 60_000).toISOString())
    setSchedule({ date: start.date, start: start.time, endDate: end.date, end: end.time })
  }, [clock])

  useEffect(() => {
    return onCommitted((response) => {
      const jobId = resultJobId(response.result)
      if (response.kind === 'create_job' && jobId) navigate(`/jobs/${jobId}`)
    })
  }, [navigate, onCommitted])

  const descriptionLength = [...description.trim()].length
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
            const trimmed = description.trim()
            if ([...trimmed].length < 10 || [...trimmed].length > 500) {
              setFormError('Describe the work in 10 to 500 characters.')
              return
            }
            const payload = { description: trimmed, profession, service_area: area, schedule_mode: scheduleMode }
            if (scheduleMode === 'scheduled') {
              const start = scheduledInstant(schedule.date, schedule.start)
              const end = scheduledInstant(schedule.endDate, schedule.end)
              if (!start || !clock || Date.parse(start) <= Date.parse(clock.business_now)) {
                setFormError('Choose a valid start date and time in the future (IST).')
                return
              }
              if (!end || Date.parse(end) - Date.parse(start) < 60 * 60_000) {
                setFormError('Choose an end date and time at least 60 minutes after the start.')
                return
              }
              Object.assign(payload, { requested_start_at: start, requested_end_at: end })
            }
            setFormError(null)
            void prepare({ kind: 'create_job', payload }).catch(() => undefined)
          }}
        >
          <Field label="What needs doing?">
            <TextArea value={description} onChange={(event) => setDescription(event.target.value)} />
          </Field>
          <DescriptionDictation onText={(text) => setDescription((previous) => [previous.trimEnd(), text].filter(Boolean).join(' '))} />
          <p className="text-sm text-muted">{descriptionLength} / 500 characters · minimum 10</p>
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
          <Field label="When do you need service?">
            <SelectInput value={scheduleMode} onChange={(event) => setScheduleMode(event.target.value === 'scheduled' ? 'scheduled' : 'immediate')}>
              <option value="immediate">As soon as possible · next three hours</option>
              <option value="scheduled">Schedule a window</option>
            </SelectInput>
          </Field>
          {scheduleMode === 'scheduled' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Start date (IST)"><TextInput type="date" value={schedule.date} onChange={(event) => setSchedule({ ...schedule, date: event.target.value })} /></Field>
              <Field label="Start time (IST)"><TextInput type="time" value={schedule.start} onChange={(event) => setSchedule({ ...schedule, start: event.target.value })} /></Field>
              <Field label="End date (IST)"><TextInput type="date" value={schedule.endDate} onChange={(event) => setSchedule({ ...schedule, endDate: event.target.value })} /></Field>
              <Field label="End time (IST)"><TextInput type="time" value={schedule.end} onChange={(event) => setSchedule({ ...schedule, end: event.target.value })} /></Field>
            </div>
          )}
          {formError ? <Notice tone="warn">{formError}</Notice> : null}
          <Button type="submit" variant="accent" disabled={descriptionLength < 10 || descriptionLength > 500}>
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
      <CustomerReminders key={actor.id} />
    </div>
  )
}

function CustomerReminders() {
  const { actor, client, online, readiness, dataRevision } = useApp()
  const [inbox, setInbox] = useState<Awaited<ReturnType<typeof client.notifications>> | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!actor || !online || readiness !== 'ready') return
    let current = true
    const load = () => {
      void client.notifications(actor).then((items) => {
        if (current) { setInbox(items); setError(false) }
      }).catch(() => { if (current) setError(true) })
    }
    load()
    const timer = window.setInterval(load, 15_000)
    return () => { current = false; window.clearInterval(timer) }
  }, [actor, client, online, readiness, dataRevision])
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-2xl font-semibold">Payment reminders</h2>
      {!online ? <p>Go online to see your reminders.</p> : error ? <p>Reminders are temporarily unavailable.</p> :
        inbox?.items.length === 0 ? <p>No payment reminders yet.</p> : null}
      {online && !error && inbox?.items.map((item) => (
        <Card key={item.id}>
          <p>{item.worker_name} sent a reminder for {formatInr(item.amount_paise)} outstanding when sent.</p>
          <Link className="font-semibold text-indigo underline" to={`/jobs/${item.job_id}`}>View associated job</Link>
        </Card>
      ))}
    </section>
  )
}


function DescriptionDictation({ onText }: { onText: (text: string) => void }) {
  const { online } = useApp()
  const voice = useVoice()
  const session = useRef<RecognitionSession | null>(null)
  const generation = useRef(0)
  const [listening, setListening] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => () => {
    generation.current += 1
    session.current?.stop()
  }, [])

  function toggle() {
    if (session.current) {
      session.current.stop()
      return
    }
    voice.stopListening()
    voice.stopSpeaking()
    const current = ++generation.current
    let final = ''
    setMessage('')
    setListening(true)
    session.current = startRecognition(voice.state.locale, {
      onPartial: (text) => { if (generation.current === current) setMessage(text) },
      onFinal: (text) => { if (generation.current === current) final = text },
      onError: (error) => {
        if (generation.current !== current) return
        generation.current += 1
        session.current = null
        setListening(false)
        setMessage(error)
      },
      onEnd: () => {
        if (generation.current !== current) return
        session.current = null
        setListening(false)
        if (final) onText(final)
        setMessage('')
      },
    })
    if (!session.current) setListening(false)
  }

  return (
    <div>
      <Button type="button" variant="quiet" disabled={!online || !recognitionAvailable()} onClick={toggle}>
        {listening ? 'Stop dictating description' : 'Dictate description'}
      </Button>
      <p role="status" className="text-sm text-muted">
        {message || (listening ? 'Listening to the description…' : 'You can also type or dictate with Wispr Flow in the field.')}
      </p>
    </div>
  )
}
