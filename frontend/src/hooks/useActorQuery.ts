import { useEffect, useRef, useState } from 'react'
import { useApp } from '../context/AppProvider'
import { humanApiError, isApiError, isRetryableError } from '../lib/api/errors'
import { readPrivate, writePrivate } from '../lib/offline/db'
import type { KaamSetuClient } from '../lib/api/client'

export type QueryState<T> =
  | { status: 'loading' }
  | { status: 'needs-actor' }
  | { status: 'ready'; data: T; fromCache: boolean; savedAt: string }
  | { status: 'missing'; message: string }
  | { status: 'offline'; message: string }
  | { status: 'error'; message: string }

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
    const run = async () => {
      if (readiness !== 'ready' || !online) {
        const cached = await readPrivate<T>(actor, resource).catch(() => null)
        if (cancelled) return
        if (cached) setState({ status: 'ready', data: cached.value, fromCache: true, savedAt: cached.savedAt })
        else {
          setState({
            status: 'offline',
            message:
              readiness === 'ready'
                ? 'You are offline, and this page has not been saved on this phone.'
                : 'KaamSetu is not reachable, and this page has not been saved on this phone.',
          })
        }
        return
      }
      try {
        const data = await fetcherRef.current(client)
        const cacheValue = sanitizeRef.current ? sanitizeRef.current(data) : data
        await writePrivate(actor, resource, cacheValue).catch(() => undefined)
        if (!cancelled) setState({ status: 'ready', data, fromCache: false, savedAt: new Date().toISOString() })
      } catch (error) {
        if (cancelled) return
        if (isApiError(error) && error.status === 404) {
          setState({ status: 'missing', message: humanApiError(error) })
          return
        }
        if (isRetryableError(error)) {
          const cached = await readPrivate<T>(actor, resource).catch(() => null)
          if (cached) {
            setState({ status: 'ready', data: cached.value, fromCache: true, savedAt: cached.savedAt })
            return
          }
        }
        setState({ status: 'error', message: humanApiError(error) })
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [actor, client, dataRevision, online, readiness, reloadToken, resource])

  return { state, reload: () => setReloadToken((token) => token + 1) }
}
