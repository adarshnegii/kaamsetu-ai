import type { Clock, Earnings, JobDetail, JobList, Role, WorkerProfile } from '../../types/api'
import { outboxKey, type OutboxEntry } from './policy'

const DB_NAME = 'kaamsetu'
const DB_VERSION = 1

type CacheRecord<T> = { savedAt: string; value: T }

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available on this phone.'))
      return
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      for (const name of ['privateReads', 'publicReads', 'outbox', 'clock']) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB failed to open.'))
  })
}

function withStore<T>(
  storeName: 'privateReads' | 'publicReads' | 'outbox' | 'clock',
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode)
        const request = run(tx.objectStore(storeName))
        let settled = false
        const fail = (error: unknown) => {
          if (settled) return
          settled = true
          db.close()
          reject(error instanceof Error ? error : new Error('IndexedDB request failed.'))
        }
        request.onerror = () => fail(request.error)
        tx.onerror = () => fail(tx.error)
        tx.oncomplete = () => {
          if (settled) return
          settled = true
          db.close()
          resolve(request.result)
        }
      }),
  )
}

function actorPrefix(actor: { role: Role; id: string }): string {
  return `${actor.role}:${actor.id}:`
}

export async function writePrivate<T>(actor: { role: Role; id: string }, resource: string, value: T): Promise<void> {
  const record: CacheRecord<T> = { savedAt: new Date().toISOString(), value }
  await withStore('privateReads', 'readwrite', (store) => store.put(record, `${actorPrefix(actor)}${resource}`))
}

export async function readPrivate<T>(
  actor: { role: Role; id: string },
  resource: string,
): Promise<CacheRecord<T> | null> {
  const value = await withStore<CacheRecord<T> | undefined>('privateReads', 'readonly', (store) =>
    store.get(`${actorPrefix(actor)}${resource}`),
  )
  return value ?? null
}

export async function writePublicProfile(profile: WorkerProfile): Promise<void> {
  const record: CacheRecord<WorkerProfile> = { savedAt: new Date().toISOString(), value: profile }
  await withStore('publicReads', 'readwrite', (store) => store.put(record, `profile:${profile.id}`))
}

export async function readPublicProfile(workerId: string): Promise<CacheRecord<WorkerProfile> | null> {
  const value = await withStore<CacheRecord<WorkerProfile> | undefined>('publicReads', 'readonly', (store) =>
    store.get(`profile:${workerId}`),
  )
  return value ?? null
}

export async function writeClock(clock: Clock): Promise<void> {
  await withStore('clock', 'readwrite', (store) => store.put(clock, 'last'))
}

export async function readClock(): Promise<Clock | null> {
  const value = await withStore<Clock | undefined>('clock', 'readonly', (store) => store.get('last'))
  return value ?? null
}

export async function saveOutbox(entry: OutboxEntry): Promise<void> {
  await withStore('outbox', 'readwrite', (store) => store.put(entry, entry.key))
}

export async function deleteOutbox(key: string): Promise<void> {
  await withStore('outbox', 'readwrite', (store) => store.delete(key))
}

export async function listOutbox(): Promise<OutboxEntry[]> {
  const values = await withStore<OutboxEntry[]>('outbox', 'readonly', (store) => store.getAll())
  return values.slice().sort((left, right) => left.queuedAt.localeCompare(right.queuedAt))
}

export async function listOutboxForActor(role: Role, actorId: string): Promise<OutboxEntry[]> {
  const values = await listOutbox()
  return values.filter((entry) => entry.actorRole === role && entry.actorId === actorId)
}

export function cashOutboxEntry(input: {
  actor: { role: Role; id: string }
  proposalId: string
  idempotencyKey: string
  summary: string
  amountPaise: number
  jobId: string
  expiresAt: string
  transmissionAttempted: boolean
}): OutboxEntry {
  return {
    key: outboxKey(input.actor.role, input.actor.id, input.proposalId),
    actorRole: input.actor.role,
    actorId: input.actor.id,
    proposalId: input.proposalId,
    idempotencyKey: input.idempotencyKey,
    summary: input.summary,
    amountPaise: input.amountPaise,
    jobId: input.jobId,
    expiresAt: input.expiresAt,
    status: 'queued',
    blockedReason: null,
    transmissionAttempted: input.transmissionAttempted,
    queuedAt: new Date().toISOString(),
  }
}

export type CachedJobs = CacheRecord<JobList>
export type CachedJob = CacheRecord<JobDetail>
export type CachedEarnings = CacheRecord<Earnings>
