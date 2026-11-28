import { describe, expect, it } from 'vitest'
import { decideReplay, isUnsentExpired, type OutboxEntry } from './policy'

const entry: OutboxEntry = {
  key: 'worker:worker_suresh:proposal_3',
  actorRole: 'worker',
  actorId: 'worker_suresh',
  proposalId: 'proposal_3',
  idempotencyKey: '02a54c43-44e2-4c39-94ba-b5a1e2d0bda5',
  summary: 'Record ₹500 cash?',
  amountPaise: 50000,
  jobId: 'job_1',
  expiresAt: '2030-01-15T10:30:00.000Z',
  status: 'queued',
  blockedReason: null,
  transmissionAttempted: false,
  queuedAt: '2026-11-28T09:02:00.000Z',
}

describe('offline cash replay policy', () => {
  it('stops on another actor without treating their queue as ours', () => {
    expect(
      decideReplay(entry, {
        actorRole: 'customer',
        actorId: 'customer_meera',
        businessNow: '2030-01-15T10:00:00.000Z',
        online: true,
        ready: true,
      }),
    ).toBe('stop-actor')
  })

  it('blocks an unsent receipt once simulated time reaches expiry', () => {
    expect(isUnsentExpired(entry, '2030-01-15T10:30:00.000Z')).toBe(true)
    expect(
      decideReplay(entry, {
        actorRole: 'worker',
        actorId: 'worker_suresh',
        businessNow: '2030-01-15T10:30:00.000Z',
        online: true,
        ready: true,
      }),
    ).toBe('block-expired')
  })

  it('still sends an attempted receipt so a lost response can be recovered', () => {
    const attempted = { ...entry, transmissionAttempted: true }
    expect(isUnsentExpired(attempted, '2030-01-15T11:00:00.000Z')).toBe(false)
    expect(
      decideReplay(attempted, {
        actorRole: 'worker',
        actorId: 'worker_suresh',
        businessNow: '2030-01-15T11:00:00.000Z',
        online: true,
        ready: true,
      }),
    ).toBe('send')
  })

  it('refreshes an acknowledged receipt instead of creating another one', () => {
    expect(
      decideReplay(
        { ...entry, status: 'syncing', transmissionAttempted: true },
        {
          actorRole: 'worker',
          actorId: 'worker_suresh',
          businessNow: '2030-01-15T10:00:00.000Z',
          online: true,
          ready: true,
        },
      ),
    ).toBe('refresh')
  })

  it('waits while offline even if the phone clock would have moved on', () => {
    expect(
      decideReplay(entry, {
        actorRole: 'worker',
        actorId: 'worker_suresh',
        businessNow: '2030-01-15T10:00:00.000Z',
        online: false,
        ready: true,
      }),
    ).toBe('wait')
  })
})
