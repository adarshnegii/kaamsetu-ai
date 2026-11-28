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
import { sameActor, snapshotActor, type ActorSnapshot } from '../lib/actor'
import { KaamSetuClient } from '../lib/api/client'
import { humanApiError } from '../lib/api/errors'
import { pollUntilReady, readinessActionOnReconnect } from '../lib/api/readiness'
import { deleteOutbox, listOutboxForActor, readClock, saveOutbox, writeClock, writePrivate } from '../lib/offline/db'
import { createReplayScheduler, replayActorStill, runReplay, type ReplayPhase, type ReplayRequest } from '../lib/offline/replay'
import type { OutboxEntry } from '../lib/offline/policy'
import { sanitizeJob } from '../lib/sanitize'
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
  actorEpoch: number
  getActorEpoch: () => number
  isActorCurrent: (epoch: number, actor: ActorSnapshot | null) => boolean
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
  const generationRef = useRef(0)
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
  const [actorEpoch, setActorEpoch] = useState(0)
  const [dataRevision, setDataRevision] = useState(0)
  const [outbox, setOutbox] = useState<OutboxEntry[]>([])
  const [syncState, setSyncState] = useState<SyncState>('idle')
  const [syncMessage, setSyncMessage] = useState<string | null>(null)
  const [syncNonce, setSyncNonce] = useState(0)
  const readinessRef = useRef(readiness)
  const clockRef = useRef(clock)
  const onlineRef = useRef(online)
  const runRef = useRef<(request: ReplayRequest) => Promise<void>>(async () => undefined)
  const schedulerRef = useRef(createReplayScheduler((request) => runRef.current(request)))
  readinessRef.current = readiness
  actorRef.current = actor
  clockRef.current = clock
  onlineRef.current = online

  const commitActor = useCallback((next: Identity | null) => {
    const previous = actorRef.current
    actorRef.current = next
    if (!sameActor(snapshotActor(previous), snapshotActor(next))) {
      generationRef.current += 1
      setActorEpoch(generationRef.current)
      setOutbox([])
      setSyncMessage(null)
      setSyncState('idle')
    }
    setActor(next)
  }, [])

  const refreshClock = useCallback(async () => {
    try {
      const next = await client.clock()
      clockRef.current = next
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
    const epoch = generationRef.current
    const current = snapshotActor(actorRef.current)
    if (!current) {
      if (generationRef.current === epoch) setOutbox([])
      return
    }
    const entries = await listOutboxForActor(current.role, current.id).catch(() => [])
    if (generationRef.current !== epoch || !sameActor(actorRef.current, current)) return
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
      let lastError = 'KaamSetu is not ready yet.'
      const outcome = await pollUntilReady({
        check: async () => {
          try {
            await client.ready()
          } catch (error) {
            lastError = humanApiError(error)
            throw error
          }
        },
        sleep,
        now: () => Date.now(),
        deadlineMs: 12_000,
        isCancelled: () => cancelled,
      })
      if (cancelled) return
      if (outcome !== 'ready') {
        setReadiness('unavailable')
        setReadinessError(lastError)
        const cached = await readClock().catch(() => null)
        if (cancelled) return
        if (cached) {
          setClock(cached)
          setClockSource('cached')
        } else {
          setClockSource('unavailable')
        }
        return
      }
      setReadiness('ready')
      try {
        const list = await client.identities()
        if (cancelled) return
        setIdentities(list.items)
        setIdentitiesError(null)
        const current = actorRef.current
        const kept = current && list.items.some((item) => item.id === current.id && item.role === current.role)
        if (!kept) {
          const stored = readStoredActorId()
          commitActor(list.items.find((item) => item.id === stored) ?? null)
        }
      } catch (error) {
        if (!cancelled) setIdentitiesError(humanApiError(error))
      }
      if (!cancelled) await refreshClock()
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [client, commitActor, readyAttempt, refreshClock])

  useEffect(() => {
    if (!online || readiness !== 'ready') return
    const timer = window.setInterval(() => { void refreshClock() }, 30_000)
    return () => window.clearInterval(timer)
  }, [online, readiness, refreshClock])

  useEffect(() => {
    const onOnline = () => {
      setOnline(true)
      if (readinessActionOnReconnect().recheck) setReadyAttempt((attempt) => attempt + 1)
    }
    const onOffline = () => {
      setOnline(false)
      onlineRef.current = false
      setClockSource((source) => (source === 'live' ? 'cached' : source))
      setSyncState('offline')
    }
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  const applyPhase = useCallback((phase: ReplayPhase) => {
    if (phase.type === 'syncing') {
      setSyncState('syncing')
      setSyncMessage('Updating the confirmed balance. Cash still on this phone is not part of that balance.')
    } else if (phase.type === 'idle') {
      setSyncState('idle')
      setSyncMessage(null)
    } else if (phase.type === 'offline') {
      setSyncState('offline')
    } else if (phase.type === 'blocked' || phase.type === 'interrupted') {
      setSyncState('blocked')
      setSyncMessage(phase.type === 'blocked' ? phase.message : 'Sync stopped because the demo identity changed.')
    } else if (phase.type === 'uncertain' || phase.type === 'refresh-failed') {
      setSyncState('syncing')
      setSyncMessage(phase.message)
    }
  }, [])

  runRef.current = async (request) => {
    await runReplay(request, {
      list: (origin) => listOutboxForActor(origin.role, origin.id),
      save: saveOutbox,
      remove: deleteOutbox,
      confirm: (entry, origin) => client.confirm(entry.proposalId, entry.idempotencyKey, origin),
      refresh: async (origin, jobIds) => {
        const earnings = await client.earnings(undefined, origin)
        await writePrivate(origin, 'earnings', earnings).catch(() => undefined)
        for (const jobId of jobIds) {
          const detail = await client.job(jobId, origin)
          await writePrivate(origin, `job:${jobId}`, sanitizeJob(detail)).catch(() => undefined)
        }
        if (replayActorStill(snapshotActor(actorRef.current), request, generationRef.current) && sameActor(actorRef.current, origin)) {
          setDataRevision((revision) => revision + 1)
          await refreshClock()
        }
      },
      actorStillCurrent: () => replayActorStill(snapshotActor(actorRef.current), request, generationRef.current),
      businessNow: () => clockRef.current?.business_now ?? null,
      online: () => onlineRef.current && navigator.onLine,
      ready: () => readinessRef.current === 'ready',
      onPhase: (phase) => {
        if (!replayActorStill(snapshotActor(actorRef.current), request, generationRef.current)) return
        applyPhase(phase)
      },
      scheduleRetry: () => {
        if (!replayActorStill(snapshotActor(actorRef.current), request, generationRef.current)) return
        window.setTimeout(() => setSyncNonce((nonce) => nonce + 1), 4_000)
      },
    })
    if (!replayActorStill(snapshotActor(actorRef.current), request, generationRef.current)) return
    const entries = await listOutboxForActor(request.actor.role, request.actor.id).catch(() => [])
    if (!replayActorStill(snapshotActor(actorRef.current), request, generationRef.current)) return
    setOutbox(entries)
  }

  useEffect(() => {
    if (!online || readiness !== 'ready' || !actor || !clock?.business_now) {
      if (!online) setSyncState('offline')
      return
    }
    void schedulerRef.current.request({
      actor: { role: actor.role, id: actor.id },
      epoch: generationRef.current,
      businessNow: clock.business_now,
      online: true,
      ready: true,
    })
  }, [actor, clock?.business_now, online, readiness, syncNonce])

  const chooseActor = useCallback(
    (identity: Identity) => {
      try {
        sessionStorage.setItem(DEMO_ACTOR_STORAGE_KEY, identity.id)
      } catch {
        /* session storage can be blocked; the choice still applies in memory */
      }
      commitActor(identity)
    },
    [commitActor],
  )

  const getActorEpoch = useCallback(() => generationRef.current, [])
  const isActorCurrent = useCallback((epoch: number, origin: ActorSnapshot | null) => {
    return epoch === generationRef.current && sameActor(actorRef.current, origin)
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
      actorEpoch,
      getActorEpoch,
      isActorCurrent,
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
      actorEpoch,
      chooseActor,
      client,
      clock,
      clockSource,
      dataRevision,
      getActorEpoch,
      identities,
      identitiesError,
      isActorCurrent,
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
