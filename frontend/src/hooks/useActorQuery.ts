import { useEffect, useRef, useState } from 'react'
import { useApp } from '../context/AppProvider'
import { humanApiError, isApiError, isRetryableError } from '../lib/api/errors'
import { readPrivate, writePrivate } from '../lib/offline/db'
import type { KaamSetuClient } from '../lib/api/client'
import type { Readiness } from '../context/AppProvider'
import type { Identity } from '../types/api'

export type QueryState<T> =
  | { status: 'loading' }
  | { status: 'needs-actor' }
  | { status: 'ready'; data: T; fromCache: boolean; savedAt: string }
  | { status: 'missing'; message: string }
  | { status: 'offline'; message: string }
  | { status: 'error'; message: string }

type CacheRecord<T> = { value: T; savedAt: string }

export async function loadActorQuery<T>(input: {
  actor: Identity
  online: boolean
  readiness: Readiness
  fetcher: () => Promise<T>
  readCache: () => Promise<CacheRecord<T> | null>
  writeCache: (value: T) => Promise<void>
  isCurrent: () => boolean
  sanitize?: (value: T) => T
}): Promise<QueryState<T> | 'stale'> {
  if (!input.isCurrent()) return 'stale'
  if (input.readiness !== 'ready' || !input.online) {
    const cached = await input.readCache().catch(() => null)
    if (!input.isCurrent()) return 'stale'
    if (cached) return { status: 'ready', data: cached.value, fromCache: true, savedAt: cached.savedAt }
    return {
      status: 'offline',
      message:
        input.readiness === 'ready'
          ? 'You are offline, and this page has not been saved on this phone.'
          : 'KaamSetu is not reachable, and this page has not been saved on this phone.',
    }
  }
  try {
    const data = await input.fetcher()
    if (!input.isCurrent()) return 'stale'
    const cacheValue = input.sanitize ? input.sanitize(data) : data
    await input.writeCache(cacheValue).catch(() => undefined)
    if (!input.isCurrent()) return 'stale'
    return { status: 'ready', data, fromCache: false, savedAt: new Date().toISOString() }
  } catch (error) {
    if (!input.isCurrent()) return 'stale'
    if (isApiError(error) && error.status === 404) {
      return { status: 'missing', message: humanApiError(error) }
    }
    if (isRetryableError(error)) {
      const cached = await input.readCache().catch(() => null)
      if (!input.isCurrent()) return 'stale'
      if (cached) return { status: 'ready', data: cached.value, fromCache: true, savedAt: cached.savedAt }
    }
    return { status: 'error', message: humanApiError(error) }
  }
}

export function useActorQuery<T>(
  resource: string,
  fetcher: (client: KaamSetuClient) => Promise<T>,
  sanitize?: (value: T) => T,
): { state: QueryState<T>; reload: () => void } {
  const { actor, client, online, readiness, dataRevision } = useApp()
  const fetcherRef = useRef(fetcher)
  const sanitizeRef = useRef(sanitize)
  fetcherRef.current = fetcher
  sanitizeRef.current = sanitize
  const actorKey = actor ? `${actor.role}:${actor.id}` : null
  const actorKeyRef = useRef(actorKey)
  actorKeyRef.current = actorKey
  const [reloadToken, setReloadToken] = useState(0)
  const [state, setState] = useState<QueryState<T>>({ status: 'loading' })

  useEffect(() => {
    setState({ status: 'loading' })
  }, [actor?.id, actor?.role, resource])

  useEffect(() => {
    if (!actor) {
      setState({ status: 'needs-actor' })
      return
    }
    let cancelled = false
    const actorAtStart = actor
    const keyAtStart = actorKey
    const run = async () => {
      const result = await loadActorQuery({
        actor: actorAtStart,
        online,
        readiness,
        fetcher: () => fetcherRef.current(client),
        readCache: async () => readPrivate<T>(actorAtStart, resource),
        writeCache: (value) => writePrivate(actorAtStart, resource, value),
        sanitize: sanitizeRef.current,
        isCurrent: () => !cancelled && actorKeyRef.current === keyAtStart,
      })
      if (result === 'stale' || cancelled || actorKeyRef.current !== keyAtStart) return
      setState(result)
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [actor, actorKey, client, dataRevision, online, readiness, reloadToken, resource])

  return { state, reload: () => setReloadToken((token) => token + 1) }
}
