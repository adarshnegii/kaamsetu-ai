import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useApp } from '../context/AppProvider'
import { humanApiError, isApiError } from '../lib/api/errors'
import { readPublicProfile, writePublicProfile } from '../lib/offline/db'
import { localityLabel, professionLabel } from '../lib/labels'
import { formatInr } from '../lib/money'
import { canCacheProfile } from '../lib/sanitize'
import { formatWindow } from '../lib/time'
import type { WorkerProfile } from '../types/api'
import { Button, Card, ErrorBlock, LoadingBlock, Notice } from '../components/ui'

export function PublicProfilePage() {
  const { workerId = '' } = useParams()
  const { client, clock, readiness, online } = useApp()
  const [profile, setProfile] = useState<WorkerProfile | null>(null)
  const [fromCache, setFromCache] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setMissing(false)
      setMessage(null)
      if (!online || readiness === 'unavailable') {
        const cached = await readPublicProfile(workerId).catch(() => null)
        if (cancelled) return
        if (cached && cached.value.status === 'published') {
          setProfile(cached.value)
          setFromCache(true)
        } else {
          setProfile(null)
          setMessage(
            online
              ? 'KaamSetu is not reachable, and this profile has not been saved on this phone.'
              : 'This profile is not available offline.',
          )
        }
        return
      }
      if (readiness !== 'ready') return
      try {
        const next = await client.profile(workerId, 'public')
        if (cancelled) return
        if (canCacheProfile(next)) await writePublicProfile(next).catch(() => undefined)
        setProfile(next)
        setFromCache(false)
      } catch (error) {
        if (cancelled) return
        if (isApiError(error) && error.status === 404) {
          setProfile(null)
          setMissing(true)
          return
        }
        const cached = await readPublicProfile(workerId).catch(() => null)
        if (cached && cached.value.status === 'published') {
          setProfile(cached.value)
          setFromCache(true)
          return
        }
        setMessage(humanApiError(error))
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [client, online, readiness, workerId])

  const sharePath = `/workers/${workerId}`

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <p className="text-base font-semibold text-indigo">Public profile</p>
      {fromCache ? <Notice tone="warn">Showing a saved public profile from this phone.</Notice> : null}
      {!profile && !missing && !message ? <LoadingBlock label="Loading profile…" /> : null}
      {missing ? (
        <Card>
          <h1 className="text-3xl font-semibold">This profile is not published</h1>
          <p className="mt-2">Draft profiles stay private. Contact details are never shown here.</p>
        </Card>
      ) : null}
      {message ? <ErrorBlock message={message} /> : null}
      {profile ? (
        <Card>
          <h1 className="text-3xl font-semibold">{profile.display_name}</h1>
          <p className="mt-1 text-lg">
            {profile.profession ? professionLabel(profile.profession) : 'Profession not set'}
            {profile.experience_years !== null ? ` · ${profile.experience_years} years` : ''}
          </p>
          <dl className="mt-4 grid gap-3">
            <div>
              <dt className="text-muted">Visit charge</dt>
              <dd className="text-3xl font-semibold">{profile.visit_fee_paise !== null ? formatInr(profile.visit_fee_paise) : '—'}</dd>
            </div>
            <div>
              <dt className="text-muted">Based in</dt>
              <dd className="text-lg font-semibold">{profile.base_area ? localityLabel(profile.base_area) : '—'}</dd>
            </div>
            <div>
              <dt className="text-muted">Works in</dt>
              <dd className="text-lg font-semibold">
                {profile.service_areas.length > 0 ? profile.service_areas.map(localityLabel).join(', ') : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Available</dt>
              <dd className="text-lg font-semibold">
                {profile.availability.length > 0
                  ? profile.availability
                      .map((window) => formatWindow(window.starts_at, window.ends_at, clock?.business_now ?? null))
                      .join('; ')
                  : '—'}
              </dd>
            </div>
          </dl>
          <p className="mt-4 break-all text-base">Share link: {sharePath}</p>
          <Button
            className="mt-3"
            variant="quiet"
            onClick={() => {
              const url = new URL(sharePath, window.location.origin).toString()
              void navigator.clipboard
                ?.writeText(url)
                .then(() => setCopied(true))
                .catch(() => setCopied(false))
            }}
          >
            {copied ? 'Link copied' : 'Copy public link'}
          </Button>
        </Card>
      ) : null}
    </div>
  )
}
