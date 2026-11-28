import { describe, expect, it, afterEach } from 'vitest'
import { ApiRequestError, isRetryableError } from './api/errors'
import { KaamSetuClient } from './api/client'
import { pollUntilReady, readinessActionOnReconnect } from './api/readiness'
import { loadActorQuery } from '../hooks/useActorQuery'
import { resolveIdempotencyKey, SecureIdError, createIdempotencyKey } from './idempotency'
import { createSingleFlight } from './singleFlight'
import { createReplayScheduler, runReplay, type ReplayPhase, type ReplayRequest } from './offline/replay'
import type { OutboxEntry } from './offline/policy'
import { shouldSubmitTranscriptKey } from './voice/input'
import { executeConfirm, executeInterpret, executePrepare } from './voice/flows'
import type { VoiceEvent } from './voice/machine'
import type { ActorSnapshot } from './actor'
import type { Proposal } from '../types/api'

/**
 * Mocked frontend reliability tests.
 * Delayed responses and storage are fixtures. They do not talk to the API or IndexedDB.
 */

const suresh: ActorSnapshot = { role: 'worker', id: 'worker_suresh' }
const meera: ActorSnapshot = { role: 'customer', id: 'customer_meera' }

const proposal: Proposal = {
  id: 'proposal_3',
  kind: 'record_cash',
  payload: { job_id: 'job_1', amount_paise: 50000 },
  target_version: 11,
  expires_at: '2030-01-15T12:00:00.000Z',
  summary: 'Record ₹500 cash for Suresh?',
}

function receipt(overrides: Partial<OutboxEntry> = {}): OutboxEntry {
  return {
    key: 'worker:worker_suresh:proposal_3',
    actorRole: 'worker',
    actorId: 'worker_suresh',
    proposalId: 'proposal_3',
    idempotencyKey: '02a54c43-44e2-4c39-94ba-b5a1e2d0bda5',
    summary: 'Record ₹500 cash?',
    amountPaise: 50000,
    jobId: 'job_1',
    expiresAt: '2030-01-15T12:00:00.000Z',
    status: 'queued',
    blockedReason: null,
    transmissionAttempted: false,
    queuedAt: '2026-11-28T09:02:00.000Z',
    ...overrides,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

async function waitUntil(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  throw new Error('timed out waiting for the mocked async fixture')
}

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('mocked frontend reliability', () => {
  it('1. drops a delayed interpretation after the actor switches', async () => {
    const responseGate = deferred<{
      type: 'read_result'
      kind: 'read_outstanding'
      data: { outstanding_paise: number }
      speech_text: string
    }>()
    const published: VoiceEvent[] = []
    const spoken: string[] = []
    const actors: string[] = []
    let current: ActorSnapshot = suresh
    const outcome = executeInterpret({
      body: { text: 'Mera kitna paisa pending hai?', locale: 'hi-Latn', context: {} },
      idempotencyKey: 'key-suresh',
      actor: suresh,
      screenIntent: undefined,
      interpret: async (_body, _key, actor) => {
        actors.push(actor.id)
        return responseGate.promise
      },
      isCurrent: () => current.id === suresh.id,
      publish: (event) => published.push(event),
      announce: (text) => spoken.push(text),
    })
    current = meera
    responseGate.resolve({
      type: 'read_result',
      kind: 'read_outstanding',
      data: { outstanding_paise: 10000 },
      speech_text: 'Suresh still has ₹100 outstanding.',
    })
    const result = await outcome
    expect(result.requestSent).toBe(true)
    expect(result.stale).toBe(true)
    expect(actors).toEqual(['worker_suresh'])
    expect(published).toEqual([])
    expect(spoken).toEqual([])
  })

  it('2. drops a delayed preparation after the actor switches', async () => {
    const responseGate = deferred<{ proposal: Proposal }>()
    const published: VoiceEvent[] = []
    const spoken: string[] = []
    const actors: string[] = []
    let current: ActorSnapshot = suresh
    const outcome = executePrepare({
      body: { kind: 'record_cash', payload: { job_id: 'job_1', amount_paise: 50000 } },
      idempotencyKey: 'key-prepare',
      actor: suresh,
      propose: async (_body, _key, actor) => {
        actors.push(actor.id)
        return responseGate.promise
      },
      isCurrent: () => current.id === suresh.id,
      publish: (event) => published.push(event),
      announce: (text) => spoken.push(text),
    })
    current = meera
    responseGate.resolve({
      proposal: { ...proposal, summary: 'Suresh private cash proposal' },
    })
    const result = await outcome
    expect(result.requestSent).toBe(true)
    expect(result.stale).toBe(true)
    expect(actors).toEqual(['worker_suresh'])
    expect(published).toEqual([])
    expect(spoken).toEqual([])
  })

  it('3. drops delayed confirmation feedback after the actor switches', async () => {
    const responseGate = deferred<{ proposal_id: string; kind: 'record_cash'; result: { outstanding_paise: number } }>()
    const published: VoiceEvent[] = []
    const navigated: string[] = []
    const actors: string[] = []
    let current: ActorSnapshot = suresh
    const outcome = executeConfirm({
      proposal,
      actor: suresh,
      idempotencyKey: proposal.id,
      online: true,
      isCurrent: () => current.id === suresh.id,
      confirm: async (proposalId, key, actor) => {
        actors.push(`${actor.id}:${proposalId}:${key}`)
        return responseGate.promise
      },
      saveQueuedReceipt: async () => undefined,
      publish: (event) => published.push(event),
      notify: (response) => navigated.push(response.proposal_id),
      onConfirmed: async () => undefined,
      onStaleBusinessState: () => undefined,
    })
    current = meera
    responseGate.resolve({
      proposal_id: 'proposal_3',
      kind: 'record_cash',
      result: { outstanding_paise: 10000 },
    })
    const result = await outcome
    expect(result.requestSent).toBe(true)
    expect(result.stale).toBe(true)
    expect(actors).toEqual(['worker_suresh:proposal_3:proposal_3'])
    expect(published).toEqual([])
    expect(navigated).toEqual([])
  })

  it('4. does not send a queued receipt when the actor changes during replay preparation', async () => {
    const entry = receipt()
    const store = new Map<string, OutboxEntry>([[entry.key, entry]])
    const saveGate = deferred<void>()
    let saveStarted = false
    let active: ActorSnapshot = suresh
    const confirmed: string[] = []
    const resultPromise = runReplay(request(), {
      list: async () => [...store.values()],
      save: async (next) => {
        saveStarted = true
        await saveGate.promise
        store.set(next.key, next)
      },
      remove: async (key) => {
        store.delete(key)
      },
      confirm: async (next) => {
        confirmed.push(`${next.proposalId}:${next.idempotencyKey}`)
      },
      refresh: async () => undefined,
      actorStillCurrent: () => active.id === suresh.id,
      businessNow: () => '2030-01-15T10:00:00.000Z',
      online: () => true,
      ready: () => true,
      onPhase: () => undefined,
      scheduleRetry: () => undefined,
    })
    await waitUntil(() => saveStarted)
    active = meera
    saveGate.resolve()
    await resultPromise
    expect(confirmed).toEqual([])
    const saved = store.get(entry.key)
    expect(saved?.proposalId).toBe('proposal_3')
    expect(saved?.idempotencyKey).toBe(entry.idempotencyKey)
    expect(store.has(entry.key)).toBe(true)
  })

  it('5. ignores a delayed cache read from the previous actor', async () => {
    const gate = deferred<void>()
    let current = suresh.id
    const result = loadActorQuery<{ outstanding_paise: number; owner: string }>({
      actor: { id: suresh.id, role: 'worker', display_name: 'Suresh' },
      online: true,
      readiness: 'ready',
      fetcher: async () => {
        throw new ApiRequestError(0, 'network_error', 'The connection dropped before KaamSetu answered.', [], true)
      },
      readCache: async () => {
        await gate.promise
        return { value: { outstanding_paise: 10000, owner: 'worker_suresh' }, savedAt: '2026-11-28T09:00:00.000Z' }
      },
      writeCache: async () => undefined,
      isCurrent: () => current === suresh.id,
    })
    current = meera.id
    gate.resolve()
    await expect(result).resolves.toBe('stale')
  })

  it('6. runs a replacement replay after a dependency change during the current run', async () => {
    const calls: string[] = []
    const gate = deferred<void>()
    const scheduler = createReplayScheduler(async (next) => {
      calls.push(next.actor.id)
      if (calls.length === 1) await gate.promise
    })
    const first = scheduler.request(request())
    await waitUntil(() => calls.length === 1)
    const second = scheduler.request({ ...request(), actor: meera, epoch: 2 })
    gate.resolve()
    await first
    await second
    expect(calls).toEqual(['worker_suresh', 'customer_meera'])
  })

  it('7. continues an unrelated eligible receipt after a terminal queue entry', async () => {
    const expired = receipt({
      key: 'old',
      proposalId: 'proposal_old',
      idempotencyKey: 'old-key',
      jobId: 'job_old',
      expiresAt: '2030-01-15T09:00:00.000Z',
      queuedAt: '2026-11-28T09:00:00.000Z',
    })
    const eligible = receipt({
      key: 'new',
      proposalId: 'proposal_new',
      idempotencyKey: 'new-key',
      jobId: 'job_new',
      expiresAt: '2030-01-15T13:00:00.000Z',
      queuedAt: '2026-11-28T09:05:00.000Z',
    })
    const store = new Map<string, OutboxEntry>([
      [expired.key, expired],
      [eligible.key, eligible],
    ])
    const confirmed: string[] = []
    await runReplay(request(), {
      list: async () => [...store.values()].sort((left, right) => left.queuedAt.localeCompare(right.queuedAt)),
      save: async (next) => {
        store.set(next.key, next)
      },
      remove: async (key) => {
        store.delete(key)
      },
      confirm: async (next, actor) => {
        confirmed.push(`${actor.id}:${next.proposalId}:${next.idempotencyKey}`)
        return { proposal_id: next.proposalId }
      },
      refresh: async () => undefined,
      actorStillCurrent: () => true,
      businessNow: () => '2030-01-15T10:00:00.000Z',
      online: () => true,
      ready: () => true,
      onPhase: () => undefined,
      scheduleRetry: () => undefined,
    })
    expect(confirmed).toEqual(['worker_suresh:proposal_new:new-key'])
    expect(store.get('old')).toMatchObject({
      status: 'blocked',
      proposalId: 'proposal_old',
      idempotencyKey: 'old-key',
    })
    expect(store.has('new')).toBe(false)
  })

  it('8. refreshes authoritative balances after a mixed-success replay batch', async () => {
    const first = receipt({
      key: 'a',
      proposalId: 'proposal_a',
      idempotencyKey: 'key-a',
      jobId: 'job_a',
      queuedAt: '2026-11-28T09:00:00.000Z',
    })
    const second = receipt({
      key: 'b',
      proposalId: 'proposal_b',
      idempotencyKey: 'key-b',
      jobId: 'job_b',
      queuedAt: '2026-11-28T09:05:00.000Z',
    })
    const store = new Map<string, OutboxEntry>([
      [first.key, first],
      [second.key, second],
    ])
    const phases: ReplayPhase['type'][] = []
    const refreshGate = deferred<void>()
    let refreshStarted = false
    let outstanding = 60000
    const resultPromise = runReplay(request(), {
      list: async () => [...store.values()].sort((left, right) => left.queuedAt.localeCompare(right.queuedAt)),
      save: async (next) => {
        store.set(next.key, next)
      },
      remove: async (key) => {
        store.delete(key)
      },
      confirm: async (next) => {
        if (next.proposalId === 'proposal_b') {
          throw new ApiRequestError(409, 'stale_proposal', 'The job changed. Refresh and confirm a new proposal.')
        }
        return { proposal_id: next.proposalId, kind: 'record_cash', result: { outstanding_paise: 10000 } }
      },
      refresh: async () => {
        refreshStarted = true
        await refreshGate.promise
        outstanding = 4321
      },
      actorStillCurrent: () => true,
      businessNow: () => '2030-01-15T10:00:00.000Z',
      online: () => true,
      ready: () => true,
      onPhase: (phase) => phases.push(phase.type),
      scheduleRetry: () => undefined,
    })
    await waitUntil(() => refreshStarted)
    expect(store.get('a')?.status).toBe('syncing')
    expect(store.get('a')?.idempotencyKey).toBe('key-a')
    expect(outstanding).toBe(60000)
    expect(phases).not.toContain('idle')
    refreshGate.resolve()
    const result = await resultPromise
    expect(result.refreshCompleted).toBe(true)
    expect(result.committedIds).toEqual(['proposal_a'])
    expect(outstanding).toBe(4321)
    expect(store.has('a')).toBe(false)
    expect(store.get('b')).toMatchObject({ status: 'blocked', proposalId: 'proposal_b', idempotencyKey: 'key-b' })
    expect(phases).not.toContain('idle')
    expect(phases).toContain('blocked')
  })

  it('9. keeps one idempotency key when confirmation is pressed twice', async () => {
    const flight = createSingleFlight()
    const gate = deferred<void>()
    const keys: string[] = []
    const run = () =>
      flight(proposal.id, async () => {
        keys.push('02a54c43-44e2-4c39-94ba-b5a1e2d0bda5')
        await gate.promise
      })
    const first = run()
    const second = run()
    expect(keys).toEqual(['02a54c43-44e2-4c39-94ba-b5a1e2d0bda5'])
    gate.resolve()
    await Promise.all([first, second])
    expect(keys).toEqual(['02a54c43-44e2-4c39-94ba-b5a1e2d0bda5'])

    let retry = false
    const uncertain = await executeConfirm({
      proposal,
      actor: suresh,
      idempotencyKey: '02a54c43-44e2-4c39-94ba-b5a1e2d0bda5',
      online: true,
      isCurrent: () => true,
      confirm: async () => {
        throw new ApiRequestError(0, 'network_error', 'The connection dropped before KaamSetu answered.', [], true)
      },
      saveQueuedReceipt: async (entry) => {
        expect(entry.idempotencyKey).toBe('02a54c43-44e2-4c39-94ba-b5a1e2d0bda5')
        expect(entry.proposalId).toBe('proposal_3')
        expect(entry.transmissionAttempted).toBe(true)
      },
      publish: () => undefined,
      notify: () => undefined,
      onConfirmed: async () => undefined,
      onStaleBusinessState: () => undefined,
    })
    retry = uncertain.retry || uncertain.requestSent
    expect(uncertain.requestSent).toBe(true)
    expect(isRetryableError(new ApiRequestError(0, 'network_error', 'dropped', [], true))).toBe(true)
    expect(resolveIdempotencyKey('02a54c43-44e2-4c39-94ba-b5a1e2d0bda5', true)).toBe('02a54c43-44e2-4c39-94ba-b5a1e2d0bda5')
    expect(retry).toBe(true)
  })

  it('10. rejects a malformed successful confirmation and keeps the queued receipt', async () => {
    const entry = receipt()
    const store = new Map<string, OutboxEntry>([[entry.key, entry]])
    const headers: Array<Record<string, string>> = []
    globalThis.fetch = async (_input, init) => {
      const raw = init?.headers
      const mapped: Record<string, string> = {}
      new Headers(raw).forEach((value, key) => {
        mapped[key] = value
      })
      headers.push(mapped)
      return new Response('<html>ok</html>', { status: 200, headers: { 'content-type': 'text/html' } })
    }
    const client = new KaamSetuClient(() => ({ id: meera.id, role: meera.role, display_name: 'Meera' }))
    await runReplay(request(), {
      list: async () => [...store.values()],
      save: async (next) => {
        store.set(next.key, next)
      },
      remove: async (key) => {
        store.delete(key)
      },
      confirm: (next, actor) => client.confirm(next.proposalId, next.idempotencyKey, actor),
      refresh: async () => {
        throw new Error('authoritative refresh must not run for an invalid confirmation')
      },
      actorStillCurrent: () => true,
      businessNow: () => '2030-01-15T10:00:00.000Z',
      online: () => true,
      ready: () => true,
      onPhase: () => undefined,
      scheduleRetry: () => undefined,
    })
    expect(headers[0]?.['x-demo-actor-id']).toBe('worker_suresh')
    expect(headers[0]?.['idempotency-key']).toBe(entry.idempotencyKey)
    const saved = store.get(entry.key)
    expect(saved?.status).not.toBe('blocked')
    expect(saved?.proposalId).toBe(entry.proposalId)
    expect(saved?.idempotencyKey).toBe(entry.idempotencyKey)
    expect(saved?.transmissionAttempted).toBe(true)
    expect(store.has(entry.key)).toBe(true)
  })

  it('11. times out readiness and accepts it only after a reconnect recheck', async () => {
    let mode: 'hang' | 'html' | 'ready' = 'hang'
    globalThis.fetch = (_input, init) => {
      if (mode === 'hang') {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const error = new Error('aborted')
            error.name = 'AbortError'
            reject(error)
          })
        })
      }
      if (mode === 'html') return Promise.resolve(new Response('<html>ready</html>', { status: 200 }))
      return Promise.resolve(new Response(JSON.stringify({ status: 'ready' }), { status: 200 }))
    }
    const client = new KaamSetuClient(() => null, '/api/v1', { fetchMs: 30, bodyMs: 30 })
    await expect(client.ready()).rejects.toMatchObject({ code: 'network_error', network: true })
    mode = 'html'
    await expect(client.ready()).rejects.toMatchObject({ code: 'bad_response' })

    let now = 0
    const unavailable = await pollUntilReady({
      check: async () => {
        throw new Error('not ready')
      },
      sleep: async () => {
        now += 1_500
      },
      now: () => now,
      deadlineMs: 3_000,
      isCancelled: () => false,
    })
    expect(unavailable).toBe('unavailable')
    expect(readinessActionOnReconnect()).toEqual({ recheck: true })

    mode = 'ready'
    now = 0
    let checks = 0
    const reconnected = await pollUntilReady({
      check: async () => {
        checks += 1
        if (checks === 1) throw new Error('still reconnecting')
        await client.ready()
      },
      sleep: async () => {
        now += 100
      },
      now: () => now,
      deadlineMs: 3_000,
      isCancelled: () => false,
    })
    expect(reconnected).toBe('ready')
    expect(checks).toBe(2)
  })

  it('12. does not submit a transcript while an IME composition is active', () => {
    expect(shouldSubmitTranscriptKey({ key: 'Enter', shiftKey: false, isComposing: true })).toBe(false)
    expect(shouldSubmitTranscriptKey({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 229 })).toBe(false)
    expect(shouldSubmitTranscriptKey({ key: 'Enter', shiftKey: true, isComposing: false })).toBe(false)
    expect(shouldSubmitTranscriptKey({ key: 'a', shiftKey: false, isComposing: false })).toBe(false)
    expect(shouldSubmitTranscriptKey({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 13 })).toBe(true)
  })

  it('explains how to recover when secure UUID generation is unavailable', () => {
    const randomUUID = globalThis.crypto.randomUUID
    Object.defineProperty(globalThis.crypto, 'randomUUID', { configurable: true, value: undefined })
    try {
      expect(() => createIdempotencyKey()).toThrow(SecureIdError)
      expect(() => createIdempotencyKey()).toThrow(/localhost/)
    } finally {
      Object.defineProperty(globalThis.crypto, 'randomUUID', { configurable: true, value: randomUUID })
    }
  })
})

function request(): ReplayRequest {
  return {
    actor: suresh,
    epoch: 1,
    businessNow: '2030-01-15T10:00:00.000Z',
    online: true,
    ready: true,
  }
}
