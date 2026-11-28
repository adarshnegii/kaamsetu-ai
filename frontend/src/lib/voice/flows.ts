import type { ActorSnapshot } from '../actor'
import { shouldRefreshAfterError, humanApiError, isRetryableError } from '../api/errors'
import { cashOutboxEntry } from '../offline/db'
import { describeConfirm } from '../labels'
import { continuationGuidance, profileInputFromPartial } from './context'
import type { VoiceEvent } from './machine'
import type {
  ActionRequest,
  ConfirmResponse,
  CreateJobPayload,
  InterpretRequest,
  InterpretResponse,
  Proposal,
  VoiceIntent,
} from '../../types/api'

export type VoiceApply = {
  publish: (event: VoiceEvent) => void
  announce: (text: string) => void
  isCurrent: () => boolean
}

function cashDetails(proposal: Proposal): { jobId: string; amountPaise: number } | null {
  if (proposal.kind !== 'record_cash') return null
  const payload = proposal.payload
  if (!('job_id' in payload) || !('amount_paise' in payload)) return null
  if (typeof payload.job_id !== 'string' || typeof payload.amount_paise !== 'number') return null
  return { jobId: payload.job_id, amountPaise: payload.amount_paise }
}

export async function executeInterpret(
  input: VoiceApply & {
    body: InterpretRequest
    idempotencyKey: string
    actor: ActorSnapshot
    screenIntent: VoiceIntent | undefined
    interpret: (body: InterpretRequest, idempotencyKey: string, actor: ActorSnapshot) => Promise<InterpretResponse>
  },
): Promise<{ retry: boolean; requestSent: boolean; stale: boolean }> {
  try {
    const response = await input.interpret(input.body, input.idempotencyKey, input.actor)
    if (!input.isCurrent()) return { retry: false, requestSent: true, stale: true }
    if (response.type === 'clarification') {
      const guidance = continuationGuidance(response.field, input.screenIntent)
      const prompt = guidance ? `${response.prompt} ${guidance}` : response.prompt
      input.publish({
        type: 'clarification',
        field: response.field,
        prompt,
        profileInput: profileInputFromPartial(input.screenIntent, response.partial_payload),
        requestInput: input.screenIntent === 'create_job' && response.partial_payload
          ? response.partial_payload as Partial<CreateJobPayload> : null,
        followUp: !guidance,
      })
      input.announce(prompt)
      return { retry: false, requestSent: true, stale: false }
    }
    if (response.type === 'read_result') {
      input.publish({
        type: 'read',
        speechText: response.speech_text,
        outstandingPaise: response.data.outstanding_paise,
      })
      input.announce(response.speech_text)
      return { retry: false, requestSent: true, stale: false }
    }
    input.publish({ type: 'proposal', proposal: response.proposal })
    input.announce(response.proposal.summary)
    return { retry: false, requestSent: true, stale: false }
  } catch (error) {
    if (!input.isCurrent()) return { retry: false, requestSent: true, stale: true }
    input.publish({ type: 'error', message: humanApiError(error) })
    return { retry: isRetryableError(error), requestSent: true, stale: false }
  }
}

export async function executePrepare(
  input: VoiceApply & {
    body: ActionRequest
    idempotencyKey: string
    actor: ActorSnapshot
    propose: (body: ActionRequest, idempotencyKey: string, actor: ActorSnapshot) => Promise<{ proposal: Proposal }>
  },
): Promise<{ retry: boolean; requestSent: boolean; stale: boolean; errorMessage: string | null }> {
  try {
    const envelope = await input.propose(input.body, input.idempotencyKey, input.actor)
    if (!input.isCurrent()) return { retry: false, requestSent: true, stale: true, errorMessage: null }
    input.publish({ type: 'proposal', proposal: envelope.proposal })
    input.announce(envelope.proposal.summary)
    return { retry: false, requestSent: true, stale: false, errorMessage: null }
  } catch (error) {
    if (!input.isCurrent()) return { retry: false, requestSent: true, stale: true, errorMessage: null }
    const errorMessage = humanApiError(error)
    input.publish({ type: 'error', message: errorMessage })
    return { retry: isRetryableError(error), requestSent: true, stale: false, errorMessage }
  }
}

export async function executeConfirm(
  input: {
    proposal: Proposal
    actor: ActorSnapshot
    idempotencyKey: string
    online: boolean
    isCurrent: () => boolean
    confirm: (proposalId: string, idempotencyKey: string, actor: ActorSnapshot) => Promise<ConfirmResponse>
    saveQueuedReceipt: (entry: ReturnType<typeof cashOutboxEntry>) => Promise<void>
    publish: (event: VoiceEvent) => void
    notify: (response: ConfirmResponse) => void
    onConfirmed: () => Promise<void>
    onStaleBusinessState: () => void
  },
): Promise<{ stale: boolean; requestSent: boolean; retry: boolean; clearKey: boolean }> {
  const cash = cashDetails(input.proposal)
  if (cash && !input.online) {
    try {
      await input.saveQueuedReceipt(
        cashOutboxEntry({
          actor: input.actor,
          proposalId: input.proposal.id,
          idempotencyKey: input.idempotencyKey,
          summary: input.proposal.summary,
          amountPaise: cash.amountPaise,
          jobId: cash.jobId,
          expiresAt: input.proposal.expires_at,
          transmissionAttempted: false,
        }),
      )
      if (!input.isCurrent()) return { stale: true, requestSent: false, retry: false, clearKey: false }
      input.publish({
        type: 'queued',
        message: 'Receipt saved on this phone. It is not part of the balance until sync finishes.',
      })
      return { stale: false, requestSent: false, retry: false, clearKey: false }
    } catch (error) {
      if (!input.isCurrent()) return { stale: true, requestSent: false, retry: false, clearKey: false }
      input.publish({ type: 'error', message: humanApiError(error) })
      return { stale: false, requestSent: false, retry: false, clearKey: false }
    }
  }

  try {
    const response = await input.confirm(input.proposal.id, input.idempotencyKey, input.actor)
    if (!input.isCurrent()) return { stale: true, requestSent: true, retry: false, clearKey: false }
    input.publish({ type: 'confirmed', message: describeConfirm(response.kind, response.result) })
    await input.onConfirmed()
    if (!input.isCurrent()) return { stale: true, requestSent: true, retry: false, clearKey: false }
    input.notify(response)
    return { stale: false, requestSent: true, retry: false, clearKey: true }
  } catch (error) {
    if (input.isCurrent() && shouldRefreshAfterError(error)) input.onStaleBusinessState()
    if (!input.isCurrent()) return { stale: true, requestSent: true, retry: false, clearKey: false }
    if (cash && isRetryableError(error)) {
      try {
        await input.saveQueuedReceipt(
          cashOutboxEntry({
            actor: input.actor,
            proposalId: input.proposal.id,
            idempotencyKey: input.idempotencyKey,
            summary: input.proposal.summary,
            amountPaise: cash.amountPaise,
            jobId: cash.jobId,
            expiresAt: input.proposal.expires_at,
            transmissionAttempted: true,
          }),
        )
        if (!input.isCurrent()) return { stale: true, requestSent: true, retry: true, clearKey: false }
        input.publish({
          type: 'queued',
          message:
            'The connection dropped after the receipt was sent. It will retry with the same confirmation and is not in the balance yet.',
        })
        return { stale: false, requestSent: true, retry: false, clearKey: false }
      } catch (saveError) {
        if (!input.isCurrent()) return { stale: true, requestSent: true, retry: true, clearKey: false }
        input.publish({ type: 'error', message: humanApiError(saveError) })
        return { stale: false, requestSent: true, retry: true, clearKey: false }
      }
    }
    input.publish({ type: 'error', message: humanApiError(error) })
    return { stale: false, requestSent: true, retry: isRetryableError(error), clearKey: false }
  }
}
