import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { KaamSetuClient } from '../lib/api/client'
import { humanApiError, isRetryableError } from '../lib/api/errors'
import { deleteOutbox, listOutboxForActor, readClock, saveOutbox, writeClock } from '../lib/offline/db'
import { decideReplay, type OutboxEntry } from '../lib/offline/policy'
import { DEMO_ACTOR_STORAGE_KEY, type Clock, type Identity } from '../types/api'

export type Readiness = 'checking' | 'ready' | 'unavailable'
export type ClockSource = 'live' | 'cached' | 'unavailable'
export type SyncState = 'idle' | 'syncing' | 'blocked' | 'offline'

type AppContextValue = {
  readiness: Readiness
  readinessError: string | null
  retryReady: () => void
  online: boolean
  clock: Clock | null
  clockSource: ClockSource
  refreshClock: () => Promise<void>
  identities: Identity[]
  identitiesError: string | null
  actor: Identity | null
  chooseActor: (identity: Identity) => void
  client: KaamSetuClient
  dataRevision: number
  bumpData: () => void
  outbox: OutboxEntry[]
  refreshOutbox: () => Promise<void>
  saveQueuedReceipt: (entry: OutboxEntry) => Promise<void>
  dismissBlocked: (key: string) => Promise<void>
  syncState: SyncState
  syncMessage: string | null
  syncNow: () => void
}

const AppContext = createContext<AppContextValue | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const actorRef = useRef<Identity | null>(null)
  const client = useMemo(() => new KaamSetuClient(() => actorRef.current), [])
  const [readiness, setReadiness] = useState<Readiness>('checking')
  const [readinessError, setReadinessError] = useState<string | null>(null)
  const [readyAttempt, setReadyAttempt] = useState(0)
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  const [clock, setClock] = useState<Clock | null>(null)
  const [clockSource, setClockSource] = useState<ClockSource>('unavailable')
  const [identities, setIdentities] = useState<Identity[]>([])
  const [identitiesError, setIdentitiesError] = useState<string | null>(null)
  const [actor, setActor] = useState<Identity | null>(null)
  const [dataRevision, setDataRevision] = useState(0)
  const [outbox, setOutbox] = useState<OutboxEntry[]>([])
  const [syncState, setSyncState] = useState<SyncState>('idle')
  const [syncMessage, setSyncMessage] = useState<string | null>(null)
  const [syncNonce, setSyncNonce] = useState(0)
  const readinessRef = useRef(readiness)
  const syncingRef = useRef(false)
  const clockRef = useRef(clock)
  readinessRef.current = readiness
  actorRef.current = actor
  clockRef.current = clock

  const refreshClock = useCallback(async () => {
    try {
      const next = await client.clock()
      setClock(next)
      setClockSource(navigator.onLine ? 'live' : 'cached')
      await writeClock(next).catch(() => undefined)
    } catch {
      const cached = await readClock().catch(() => null)
      if (cached) {
        setClock(cached)
        setClockSource('cached')
      } else {
        setClock(null)
        setClockSource('unavailable')
      }
    }
  }, [client])

  const refreshOutbox = useCallback(async () => {
    const current = actorRef.current
    if (!current) {
      setOutbox([])
      return
    }
    const entries = await listOutboxForActor(current.role, current.id).catch(() => [])
    setOutbox(entries)
  }, [])

  useEffect(() => {
    void refreshOutbox()
  }, [actor?.id, actor?.role, refreshOutbox])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setReadiness('checking')
      setReadinessError(null)
      const deadline = Date.now() + 12_000
      let lastError = 'KaamSetu is not ready yet.'
      while (!cancelled && Date.now() < deadline) {
        try {
          await client.ready()
          if (cancelled) return
          setReadiness('ready')
          try {
            const list = await client.identities()
            if (cancelled) return
            setIdentities(list.items)
            setIdentitiesError(null)
            setActor((current) => {
              if (current && list.items.some((item) => item.id === current.id && item.role === current.role)) return current
              const stored = readStoredActorId()
              return list.items.find((item) => item.id === stored) ?? null
            })
          } catch (error) {
            if (!cancelled) setIdentitiesError(humanApiError(error))
          }
          await refreshClock()
          return
        } catch (error) {
          lastError = humanApiError(error)
          await sleep(1500)
        }
      }
      if (cancelled) return
      setReadiness('unavailable')
      setReadinessError(lastError)
      const cached = await readClock().catch(() => null)
      if (cached) {
        setClock(cached)
        setClockSource('cached')
      } else {
        setClockSource('unavailable')
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [client, readyAttempt, refreshClock])

  useEffect(() => {
    const onOnline = () => {
      setOnline(true)
      if (readinessRef.current === 'ready') void refreshClock()
      else setReadyAttempt((attempt) => attempt + 1)
    }
    const onOffline = () => {
      setOnline(false)
      setClockSource((source) => (source === 'live' ? 'cached' : source))
      setSyncState('offline')
    }
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [refreshClock])

  useEffect(() => {
    if (!online || readiness !== 'ready' || !actor || !clock?.business_now) return
    let cancelled = false
    const run = async () => {
      if (syncingRef.current) return
      syncingRef.current = true
      setSyncState('syncing')
      let synced = false
      try {
        const entries = await listOutboxForActor(actor.role, actor.id)
        if (cancelled) return
        if (entries.length === 0) {
          setOutbox([])
          setSyncState('idle')
          setSyncMessage(null)
          return
        }
        for (const entry of entries) {
          if (cancelled || actorRef.current?.id !== actor.id || actorRef.current.role !== actor.role) {
            setSyncMessage('Sync stopped because the demo identity changed.')
            return
          }
          const businessNow = clockRef.current?.business_now ?? null
          const decision = decideReplay(entry, {
            actorRole: actor.role,
            actorId: actor.id,
            businessNow,
            online: navigator.onLine,
            ready: true,
          })
          if (decision === 'stop-actor') {
            setSyncMessage('Sync stopped because the demo identity changed.')
            return
          }
          if (decision === 'wait') {
            setSyncState('offline')
            return
          }
          if (decision === 'stop-blocked') {
            setSyncState('blocked')
            setSyncMessage(entry.blockedReason ?? 'A queued receipt needs a new online confirmation.')
            setOutbox(entries)
            return
          }
          if (decision === 'block-expired') {
            const blocked: OutboxEntry = {
              ...entry,
              status: 'blocked',
              blockedReason: 'This receipt expired before it was sent. Record it again while online.',
            }
            await saveOutbox(blocked)
            setOutbox(entries.map((item) => (item.key === blocked.key ? blocked : item)))
            setSyncState('blocked')
            setSyncMessage(blocked.blockedReason)
            return
          }
          const attempted: OutboxEntry = { ...entry, transmissionAttempted: true }
          await saveOutbox(attempted)
          try {
            await client.confirm(entry.proposalId, entry.idempotencyKey)
            await deleteOutbox(entry.key)
            synced = true
          } catch (error) {
            if (isRetryableError(error)) {
              setOutbox(entries.map((item) => (item.key === attempted.key ? attempted : item)))
              setSyncState('idle')
              setSyncMessage('The connection dropped during sync. The receipt is still waiting.')
              window.setTimeout(() => setSyncNonce((nonce) => nonce + 1), 4000)
              return
            }
            const blocked: OutboxEntry = {
              ...attempted,
              status: 'blocked',
              blockedReason: `${humanApiError(error)} Prepare the receipt again and confirm it while online.`,
            }
            await saveOutbox(blocked)
            setOutbox(entries.map((item) => (item.key === blocked.key ? blocked : item)))
            setSyncState('blocked')
            setSyncMessage(blocked.blockedReason)
            return
          }
        }
        const remaining = await listOutboxForActor(actor.role, actor.id)
        if (!cancelled) {
          setOutbox(remaining)
          setSyncState(remaining.some((entry) => entry.status === 'blocked') ? 'blocked' : 'idle')
          setSyncMessage(null)
        }
        if (synced) {
          setDataRevision((revision) => revision + 1)
          await refreshClock()
        }
      } finally {
        syncingRef.current = false
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [actor, client, clock?.business_now, online, readiness, refreshClock, syncNonce])

  const chooseActor = useCallback((identity: Identity) => {
    try {
      sessionStorage.setItem(DEMO_ACTOR_STORAGE_KEY, identity.id)
    } catch {
      /* session storage can be blocked; the choice still applies in memory */
    }
    setActor(identity)
  }, [])

  const value = useMemo<AppContextValue>(
    () => ({
      readiness,
      readinessError,
      retryReady: () => setReadyAttempt((attempt) => attempt + 1),
      online,
      clock,
      clockSource,
      refreshClock,
      identities,
      identitiesError,
      actor,
      chooseActor,
      client,
      dataRevision,
      bumpData: () => setDataRevision((revision) => revision + 1),
      outbox,
      refreshOutbox,
      saveQueuedReceipt: async (entry) => {
        await saveOutbox(entry)
        await refreshOutbox()
        setSyncNonce((nonce) => nonce + 1)
      },
      dismissBlocked: async (key) => {
        await deleteOutbox(key)
        await refreshOutbox()
        setSyncNonce((nonce) => nonce + 1)
      },
      syncState: online ? syncState : 'offline',
      syncMessage,
      syncNow: () => setSyncNonce((nonce) => nonce + 1),
    }),
    [
      actor,
      chooseActor,
      client,
      clock,
      clockSource,
      dataRevision,
      identities,
      identitiesError,
      online,
      outbox,
      readiness,
      readinessError,
      refreshClock,
      refreshOutbox,
      syncMessage,
      syncState,
    ],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext)
  if (!value) throw new Error('useApp must be used inside AppProvider.')
  return value
}

function readStoredActorId(): string | null {
  try {
    return sessionStorage.getItem(DEMO_ACTOR_STORAGE_KEY)
  } catch {
    return null
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms)
  })
}
