import { sameActor, type ActorSnapshot } from '../actor'
import { humanApiError, isApiError, isRetryableError } from '../api/errors'
import { decideReplay, type OutboxEntry } from './policy'

export type ReplayRequest = {
  actor: ActorSnapshot
  epoch: number
  businessNow: string
  online: boolean
  ready: boolean
}

export type ReplayPhase =
  | { type: 'syncing' }
  | { type: 'idle' }
  | { type: 'offline' }
  | { type: 'blocked'; message: string }
  | { type: 'uncertain'; message: string }
  | { type: 'refresh-failed'; message: string }
  | { type: 'interrupted' }

export type ReplayEffects = {
  list: (actor: ActorSnapshot) => Promise<OutboxEntry[]>
  save: (entry: OutboxEntry) => Promise<void>
  remove: (key: string) => Promise<void>
  confirm: (entry: OutboxEntry, actor: ActorSnapshot) => Promise<unknown>
  /** Authoritative ledger reads for the originating actor. Must reject if those reads fail. */
  refresh: (actor: ActorSnapshot, jobIds: string[]) => Promise<void>
  actorStillCurrent: () => boolean
  businessNow: () => string | null
  online: () => boolean
  ready: () => boolean
  onPhase: (phase: ReplayPhase) => void
  scheduleRetry: () => void
}

export type ReplayResult = {
  sentProposalIds: string[]
  committedIds: string[]
  refreshAttempted: boolean
  refreshCompleted: boolean
}

const EXPIRED_REASON = 'This receipt expired before it was sent. Record it again while online.'
const UNCERTAIN_MESSAGE = 'The connection dropped during sync. The receipt is still waiting and will retry with the same confirmation.'
const REFRESH_FAILED_MESSAGE =
  'A receipt was sent, but the confirmed balance has not loaded yet. It is not included in the outstanding total.'

/**
 * Replay queued receipts for one actor.
 * A request that has already been handed to the network may still commit for that actor.
 * This runner does not report that commit as cancelled, and it does not mint a replacement proposal.
 */
export async function runReplay(request: ReplayRequest, effects: ReplayEffects): Promise<ReplayResult> {
  const result: ReplayResult = {
    sentProposalIds: [],
    committedIds: [],
    refreshAttempted: false,
    refreshCompleted: false,
  }
  const actor = request.actor
  let entries: OutboxEntry[]
  try {
    entries = await effects.list(actor)
  } catch {
    if (effects.actorStillCurrent()) {
      effects.onPhase({
        type: 'uncertain',
        message: 'Queued receipts could not be read. Nothing was discarded.',
      })
    }
    return result
  }
  if (!effects.actorStillCurrent()) {
    return result
  }
  if (entries.length === 0) {
    effects.onPhase({ type: 'idle' })
    return result
  }

  const committed: OutboxEntry[] = []
  const heldJobs = new Set<string>()
  let sawBlocked = false
  let blockedMessage: string | null = null
  let sawUncertain = false
  let sawStale = false
  let paused = false

  for (const entry of entries) {
    if (!effects.actorStillCurrent()) break
    if (heldJobs.has(entry.jobId)) continue
    const decision = decideReplay(entry, {
      actorRole: actor.role,
      actorId: actor.id,
      businessNow: effects.businessNow(),
      online: effects.online(),
      ready: effects.ready(),
    })
    if (decision === 'stop-actor') break
    if (decision === 'wait') {
      paused = true
      break
    }
    if (decision === 'stop-blocked') {
      sawBlocked = true
      blockedMessage = entry.blockedReason ?? 'A queued receipt needs a new online confirmation.'
      if (effects.actorStillCurrent()) effects.onPhase({ type: 'blocked', message: blockedMessage })
      continue
    }
    if (decision === 'block-expired') {
      const blocked = await persistBlocked(entry, EXPIRED_REASON, effects)
      if (!blocked) break
      sawBlocked = true
      blockedMessage = EXPIRED_REASON
      continue
    }
    if (decision === 'refresh') {
      committed.push(entry)
      heldJobs.add(entry.jobId)
      continue
    }

    if (!effects.actorStillCurrent() || !effects.online() || !effects.ready()) break
    const attempted: OutboxEntry = { ...entry, transmissionAttempted: true }
    try {
      await effects.save(attempted)
    } catch {
      sawUncertain = true
      heldJobs.add(entry.jobId)
      continue
    }
    if (!effects.actorStillCurrent() || !effects.online() || !effects.ready()) break

    try {
      result.sentProposalIds.push(entry.proposalId)
      await effects.confirm(attempted, actor)
      const syncing = await markSyncing(attempted, effects)
      if (!syncing) break
      committed.push(syncing)
      heldJobs.add(entry.jobId)
    } catch (error) {
      if (isApiError(error) && error.code === 'already_executed') {
        const syncing = await markSyncing(attempted, effects)
        if (!syncing) break
        committed.push(syncing)
        heldJobs.add(entry.jobId)
        sawStale = true
        continue
      }
      if (isRetryableError(error)) {
        sawUncertain = true
        heldJobs.add(entry.jobId)
        continue
      }
      if (isApiError(error) && error.status === 409) sawStale = true
      const reason = `${humanApiError(error)} Prepare the receipt again and confirm it while online.`
      const blocked = await persistBlocked(attempted, reason, effects)
      if (!blocked) break
      sawBlocked = true
      blockedMessage = reason
    }
  }

  if (committed.length > 0) {
    if (effects.actorStillCurrent()) effects.onPhase({ type: 'syncing' })
    result.refreshAttempted = true
    try {
      await effects.refresh(
        actor,
        [...new Set(committed.map((entry) => entry.jobId))],
      )
      result.refreshCompleted = true
      result.committedIds = committed.map((entry) => entry.proposalId)
      for (const entry of committed) {
        await effects.remove(entry.key)
      }
    } catch {
      if (effects.actorStillCurrent()) effects.onPhase({ type: 'refresh-failed', message: REFRESH_FAILED_MESSAGE })
      return result
    }
  } else if (sawStale && effects.actorStillCurrent()) {
    result.refreshAttempted = true
    try {
      await effects.refresh(actor, [])
      result.refreshCompleted = true
    } catch {
      if (effects.actorStillCurrent()) {
        effects.onPhase({
          type: 'uncertain',
          message: 'The job changed, and the latest balance has not loaded yet.',
        })
      }
      return result
    }
  }

  if (!effects.actorStillCurrent()) return result
  if (sawUncertain) effects.scheduleRetry()
  if (paused) {
    effects.onPhase({ type: 'offline' })
    return result
  }
  if (sawBlocked) {
    effects.onPhase({ type: 'blocked', message: blockedMessage ?? 'A queued receipt needs attention.' })
    return result
  }
  if (sawUncertain) {
    effects.onPhase({ type: 'uncertain', message: UNCERTAIN_MESSAGE })
    return result
  }
  effects.onPhase({ type: 'idle' })
  return result
}

async function markSyncing(entry: OutboxEntry, effects: ReplayEffects): Promise<OutboxEntry | null> {
  const syncing: OutboxEntry = {
    ...entry,
    status: 'syncing',
    blockedReason: null,
    transmissionAttempted: true,
  }
  try {
    await effects.save(syncing)
  } catch {
    return null
  }
  return syncing
}

async function persistBlocked(entry: OutboxEntry, reason: string, effects: ReplayEffects): Promise<boolean> {
  const blocked: OutboxEntry = {
    ...entry,
    status: 'blocked',
    blockedReason: reason,
  }
  try {
    await effects.save(blocked)
  } catch {
    return false
  }
  if (!effects.actorStillCurrent()) return false
  effects.onPhase({ type: 'blocked', message: reason })
  return true
}

export function createReplayScheduler(run: (request: ReplayRequest) => Promise<void>): {
  request: (next: ReplayRequest) => Promise<void>
} {
  let tail: Promise<void> = Promise.resolve()
  let pending: ReplayRequest | null = null

  return {
    request(next: ReplayRequest): Promise<void> {
      pending = next
      const scheduled = tail.then(async () => {
        while (pending) {
          const current = pending
          pending = null
          await run(current).catch(() => undefined)
        }
      })
      tail = scheduled.then(
        () => undefined,
        () => undefined,
      )
      return scheduled
    },
  }
}

export function replayActorStill(active: ActorSnapshot | null, request: ReplayRequest, epoch: number): boolean {
  return epoch === request.epoch && sameActor(active, request.actor)
}
