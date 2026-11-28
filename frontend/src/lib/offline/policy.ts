import type { Role } from '../../types/api'

export type OutboxStatus = 'queued' | 'syncing' | 'blocked'

export type OutboxEntry = {
  key: string
  actorRole: Role
  actorId: string
  proposalId: string
  idempotencyKey: string
  summary: string
  amountPaise: number
  jobId: string
  expiresAt: string
  status: OutboxStatus
  blockedReason: string | null
  transmissionAttempted: boolean
  queuedAt: string
}

export function outboxKey(actorRole: Role, actorId: string, proposalId: string): string {
  return `${actorRole}:${actorId}:${proposalId}`
}

export function isActorMismatch(entry: OutboxEntry, actorRole: Role, actorId: string): boolean {
  return entry.actorRole !== actorRole || entry.actorId !== actorId
}

/** Unsent cash confirmations expire on simulated time. The device clock is not used. */
export function isUnsentExpired(entry: OutboxEntry, businessNow: string): boolean {
  if (entry.transmissionAttempted) return false
  return Date.parse(businessNow) >= Date.parse(entry.expiresAt)
}

export type ReplayDecision = 'stop-actor' | 'stop-blocked' | 'block-expired' | 'send' | 'wait' | 'refresh'

export function decideReplay(
  entry: OutboxEntry,
  input: { actorRole: Role; actorId: string; businessNow: string | null; online: boolean; ready: boolean },
): ReplayDecision {
  if (isActorMismatch(entry, input.actorRole, input.actorId)) return 'stop-actor'
  if (!input.online || !input.ready || !input.businessNow) return 'wait'
  if (entry.status === 'blocked') return 'stop-blocked'
  if (entry.status === 'syncing') return 'refresh'
  if (isUnsentExpired(entry, input.businessNow)) return 'block-expired'
  return 'send'
}

/** Not sent yet. This amount is still only on the phone. */
export function isPendingReceipt(entry: OutboxEntry): boolean {
  return entry.status === 'queued' && !entry.transmissionAttempted
}

/**
 * Sent or already accepted, but the ledger read has not finished.
 * Distinct from a pending receipt and from the confirmed outstanding balance.
 */
export function isSyncingReceipt(entry: OutboxEntry): boolean {
  return entry.status === 'syncing' || (entry.status === 'queued' && entry.transmissionAttempted)
}

export function sumPaise(entries: OutboxEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.amountPaise, 0)
}
