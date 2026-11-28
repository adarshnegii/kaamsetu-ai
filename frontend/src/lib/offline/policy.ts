import type { Role } from '../../types/api'

export type OutboxStatus = 'queued' | 'blocked'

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

export type ReplayDecision = 'stop-actor' | 'stop-blocked' | 'block-expired' | 'send' | 'wait'

export function decideReplay(
  entry: OutboxEntry,
  input: { actorRole: Role; actorId: string; businessNow: string | null; online: boolean; ready: boolean },
): ReplayDecision {
  if (isActorMismatch(entry, input.actorRole, input.actorId)) return 'stop-actor'
  if (!input.online || !input.ready || !input.businessNow) return 'wait'
  if (entry.status === 'blocked') return 'stop-blocked'
  if (isUnsentExpired(entry, input.businessNow)) return 'block-expired'
  return 'send'
}
