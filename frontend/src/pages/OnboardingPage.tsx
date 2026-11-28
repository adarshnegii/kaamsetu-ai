import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useApp } from '../context/AppProvider'
import { useScreenVoice, useVoice } from '../context/VoiceProvider'
import { humanApiError } from '../lib/api/errors'
import { localityLabel, professionLabel } from '../lib/labels'
import { formatInr, rupeesToPaise } from '../lib/money'
import { canCacheProfile } from '../lib/sanitize'
import { writePublicProfile } from '../lib/offline/db'
import { formatWindow, kolkataInputs, scheduledInstant } from '../lib/time'
import {
  LOCALITIES,
  PROFESSIONS,
  type Locality,
  type Profession,
  type PublishProfilePayload,
  type WorkerProfile,
} from '../types/api'
import { Button, Card, ErrorBlock, Field, LoadingBlock, Notice, SelectInput, TextInput } from '../components/ui'

type ProfileForm = {
  display_name: string
  profession: Profession
  experience_years: string
  base_area: Locality
  visit_fee: string
  service_areas: Locality[]
  startDate: string
  start: string
  endDate: string
  end: string
}

export function OnboardingPage() {
  const { actor } = useApp()
  const [profile, setProfile] = useState<WorkerProfile | null>(null)
  const published = profile?.status === 'published'
  useScreenVoice(published ? {} : { intent: 'publish_profile' })
  if (!actor) return <p>Choose a demo identity to continue.</p>
  if (actor.role !== 'worker') return <p>Switch to a worker demo identity to edit a profile.</p>
  return <OnboardingBody profile={profile} setProfile={setProfile} />
}

function OnboardingBody({
  profile,
  setProfile,
}: {
  profile: WorkerProfile | null
  setProfile: (profile: WorkerProfile | null) => void
}) {
  const { actor, client, clock, readiness, online, dataRevision } = useApp()
  const voice = useVoice()
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<ProfileForm | null>(null)

  useEffect(() => {
    if (!actor || readiness !== 'ready' || !online) return
    let cancelled = false
    client
      .profile(actor.id, 'private')
      .then((next) => {
        if (cancelled) return
        setProfile(next)
        setError(null)
        if (canCacheProfile(next)) void writePublicProfile(next).catch(() => undefined)
      })
      .catch((loadError) => {
        if (!cancelled) setError(humanApiError(loadError))
      })
    return () => {
      cancelled = true
    }
  }, [actor, client, dataRevision, online, readiness, setProfile])

  useEffect(() => {
    if (!actor || form) return
    setForm({
      display_name: actor.display_name,
      profession: 'plumber',
      experience_years: '',
      base_area: 'koramangala',
      visit_fee: '',
      service_areas: [],
      startDate: '',
      start: '',
      endDate: '',
      end: '',
    })
  }, [actor, form])

  useEffect(() => {
    if (!clock) return
    setForm((previous) => {
      if (!previous || previous.startDate || previous.endDate) return previous
      const now = Date.parse(clock.business_now)
      const start = kolkataInputs(new Date(now).toISOString())
      const end = kolkataInputs(new Date(now + 3 * 60 * 60_000).toISOString())
      return { ...previous, startDate: start.date, start: start.time, endDate: end.date, end: end.time }
    })
  }, [actor, clock])

  if (!actor || !form) return <LoadingBlock label="Loading profile…" />
  if (readiness !== 'ready') return <LoadingBlock label="Waiting for KaamSetu…" />
  if (error && !profile) return <ErrorBlock message={error} />

  const heard = voice.state.profileInput
  const proposalPayload = voice.state.proposal?.kind === 'publish_profile' ? voice.state.proposal.payload : null

  if (profile?.status === 'published') {
    return (
      <div className="flex flex-col gap-4">
        <p className="font-semibold text-grove">Profile published</p>
        <h1 className="text-3xl font-semibold">Your profile is live</h1>
        <ProfileSummary profile={profile} businessNow={clock?.business_now ?? null} />
        <Link className="inline-flex min-h-12 items-center font-semibold text-navy underline" to={`/workers/${actor.id}`}>
          Open public profile
        </Link>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="font-semibold text-indigo">Worker workspace</p>
      <h1 className="text-3xl font-semibold">Introduce yourself</h1>
      <p className="text-lg">
        Example: Main Suresh hoon, Koramangala mein plumber hoon, aath saal ka experience hai, visit charge teen sau
        rupaye.
      </p>
      <div>
        <Button variant="accent" onClick={voice.startOnboarding}>Start voice onboarding</Button>
        <p className="mt-2">Answer one question at a time in the voice assistant, or introduce yourself in one message.</p>
      </div>
      {heard ? (
        <Card>
          <h2 className="text-xl font-semibold">Heard so far</h2>
          <PartialSummary partial={heard} businessNow={clock?.business_now ?? null} />
        </Card>
      ) : null}
      {proposalPayload && 'display_name' in proposalPayload ? (
        <Card>
          <h2 className="text-xl font-semibold">Review before you confirm</h2>
          <PartialSummary partial={proposalPayload} businessNow={clock?.business_now ?? null} />
        </Card>
      ) : null}
      <Card>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            const built = buildPublish(form, clock?.business_now ?? null)
            if (!built.ok) {
              setError(built.message)
              return
            }
            setError(null)
            void voice.prepare({ kind: 'publish_profile', payload: built.payload }).catch(() => undefined)
          }}
        >
          <Field label="Name">
            <TextInput value={form.display_name} onChange={(event) => setForm({ ...form, display_name: event.target.value })} />
          </Field>
          <Field label="Profession">
            <SelectInput
              value={form.profession}
              onChange={(event) => setForm({ ...form, profession: event.target.value as Profession })}
            >
              {PROFESSIONS.map((item) => (
                <option key={item} value={item}>
                  {professionLabel(item)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="Years of experience" hint="Whole years, 0 to 80.">
            <TextInput
              inputMode="numeric"
              value={form.experience_years}
              onChange={(event) => setForm({ ...form, experience_years: event.target.value })}
            />
          </Field>
          <Field label="Home base">
            <SelectInput
              value={form.base_area}
              onChange={(event) => setForm({ ...form, base_area: event.target.value as Locality })}
            >
              {LOCALITIES.map((item) => (
                <option key={item} value={item}>
                  {localityLabel(item)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="Visit charge" hint="Rupees, such as 300.">
            <TextInput inputMode="decimal" value={form.visit_fee} onChange={(event) => setForm({ ...form, visit_fee: event.target.value })} />
          </Field>
          <fieldset>
            <legend className="mb-2 font-semibold">Service areas</legend>
            <div className="flex flex-col gap-2">
              {LOCALITIES.map((area) => (
                <label key={area} className="flex min-h-12 items-center gap-3">
                  <input
                    type="checkbox"
                    checked={form.service_areas.includes(area)}
                    onChange={() =>
                      setForm({
                        ...form,
                        service_areas: form.service_areas.includes(area)
                          ? form.service_areas.filter((item) => item !== area)
                          : [...form.service_areas, area],
                      })
                    }
                  />
                  {localityLabel(area)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Availability start date (IST)">
              <TextInput type="date" value={form.startDate} onChange={(event) => setForm({ ...form, startDate: event.target.value })} />
            </Field>
            <Field label="Available from (IST)">
              <TextInput type="time" value={form.start} onChange={(event) => setForm({ ...form, start: event.target.value })} />
            </Field>
            <Field label="Availability end date (IST)">
              <TextInput type="date" value={form.endDate} onChange={(event) => setForm({ ...form, endDate: event.target.value })} />
            </Field>
            <Field label="Available until (IST)">
              <TextInput type="time" value={form.end} onChange={(event) => setForm({ ...form, end: event.target.value })} />
            </Field>
          </div>
          {error ? <Notice tone="warn">{error}</Notice> : null}
          <Button type="submit">Review and prepare publication</Button>
        </form>
      </Card>
    </div>
  )
}

function buildPublish(
  form: ProfileForm,
  businessNow: string | null,
): { ok: true; payload: PublishProfilePayload } | { ok: false; message: string } {
  const name = form.display_name.trim()
  if ([...name].length < 1 || [...name].length > 80) return { ok: false, message: 'Enter a name between 1 and 80 characters.' }
  if (!/^\d+$/.test(form.experience_years.trim())) return { ok: false, message: 'Enter whole years of experience from 0 to 80.' }
  const years = Number(form.experience_years)
  if (!Number.isInteger(years) || years < 0 || years > 80) return { ok: false, message: 'Enter whole years of experience from 0 to 80.' }
  const fee = rupeesToPaise(form.visit_fee, true)
  if (fee === null) return { ok: false, message: 'Enter a visit charge in rupees, such as 300.' }
  if (form.service_areas.length === 0) return { ok: false, message: 'Choose at least one service area.' }
  if (!businessNow) return { ok: false, message: 'Server time is unavailable. Reconnect to check availability.' }
  const start = scheduledInstant(form.startDate, form.start)
  const end = scheduledInstant(form.endDate, form.end)
  if (!start || !end) return { ok: false, message: 'Enter a start and end time.' }
  if (Date.parse(end) <= Date.parse(start)) return { ok: false, message: 'Availability must end after it starts.' }
  if (Date.parse(end) <= Date.parse(businessNow)) return { ok: false, message: 'Availability must end in the future.' }
  return {
    ok: true,
    payload: {
      display_name: name,
      profession: form.profession,
      experience_years: years,
      base_area: form.base_area,
      visit_fee_paise: fee,
      service_areas: [...new Set(form.service_areas)],
      availability: [{ starts_at: start, ends_at: end }],
    },
  }
}

function PartialSummary({
  partial,
  businessNow,
}: {
  partial: {
    display_name?: string
    profession?: Profession
    experience_years?: number
    base_area?: Locality
    visit_fee_paise?: number
    service_areas?: Locality[]
    availability?: { starts_at: string; ends_at: string }[]
  }
  businessNow: string | null
}) {
  return (
    <dl className="mt-2 grid grid-cols-1 gap-2">
      <Item term="Name" value={partial.display_name ?? 'Still needed'} />
      <Item term="Profession" value={partial.profession ? professionLabel(partial.profession) : 'Still needed'} />
      <Item term="Experience" value={partial.experience_years !== undefined ? `${partial.experience_years} years` : 'Still needed'} />
      <Item term="Base" value={partial.base_area ? localityLabel(partial.base_area) : 'Still needed'} />
      <Item term="Visit charge" value={partial.visit_fee_paise !== undefined ? formatInr(partial.visit_fee_paise) : 'Still needed'} />
      <Item term="Areas" value={partial.service_areas && partial.service_areas.length > 0 ? partial.service_areas.map(localityLabel).join(', ') : 'Still needed'} />
      <Item
        term="Availability"
        value={
          partial.availability && partial.availability.length > 0
            ? partial.availability.map((window) => formatWindow(window.starts_at, window.ends_at, businessNow)).join('; ')
            : 'Still needed'
        }
      />
    </dl>
  )
}

function ProfileSummary({ profile, businessNow }: { profile: WorkerProfile; businessNow: string | null }) {
  return (
    <PartialSummary
      businessNow={businessNow}
      partial={{
        display_name: profile.display_name ?? undefined,
        profession: profile.profession ?? undefined,
        experience_years: profile.experience_years ?? undefined,
        base_area: profile.base_area ?? undefined,
        visit_fee_paise: profile.visit_fee_paise ?? undefined,
        service_areas: profile.service_areas,
        availability: profile.availability,
      }}
    />
  )
}

function Item({ term, value }: { term: string; value: string }) {
  return (
    <div>
      <dt className="text-base text-muted">{term}</dt>
      <dd className="text-lg font-semibold">{value}</dd>
    </div>
  )
}
