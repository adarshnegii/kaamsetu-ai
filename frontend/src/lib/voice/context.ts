import type { CreateJobPayload, InterpretContext, JobDetail, ProfileInput, Proposal, Role, VoiceIntent } from '../../types/api'

export type ScreenContext = {
  intent?: VoiceIntent
  jobId?: string
}

export function planTranscriptSubmit(text: string): { action: 'interpret'; text: string } | { action: 'ignore' } {
  const trimmed = text.trim()
  if (!trimmed) return { action: 'ignore' }
  return { action: 'interpret', text: trimmed }
}

export function buildInterpretContext(input: {
  screen: ScreenContext
  followUp: boolean
  profileInput: ProfileInput | null
  requestInput?: Partial<CreateJobPayload> | null
  proposalId: string | null
}): InterpretContext {
  const context: InterpretContext = {}
  if (input.screen.intent) context.intent = input.screen.intent
  if (input.screen.jobId) context.job_id = input.screen.jobId
  if (input.followUp) {
    if (input.screen.intent === 'create_job' && input.requestInput) context.request_input = input.requestInput
    if (input.profileInput && Object.keys(input.profileInput).length > 0) {
      context.profile_input = input.profileInput
    }
  } else if (input.proposalId) {
    context.pending_proposal_id = input.proposalId
  }
  return context
}

export function screenContextForJob(job: JobDetail, role: Role): ScreenContext {
  if (job.status === 'invited' && role === 'worker') {
    return { intent: 'propose_slot', jobId: job.id }
  }
  if (job.status === 'slot_confirmed') {
    const pending = job.quotations.find((quote) => quote.status === 'pending')
    if (role === 'worker' && !pending) return { intent: 'propose_quote', jobId: job.id }
    if (pending && pending.proposed_by_role !== role) return { intent: 'counter_quote', jobId: job.id }
  }
  return { jobId: job.id }
}

export function profileInputFromPartial(intent: VoiceIntent | undefined, partial: unknown): ProfileInput | null {
  if (intent !== 'publish_profile' || !partial || typeof partial !== 'object' || Array.isArray(partial)) return null
  return partial as ProfileInput
}

export function activeProposalId(proposal: Proposal | null): string | null {
  return proposal?.id ?? null
}

const JOB_REQUEST_FIELDS = new Set(['description', 'service_area', 'requested_start_at', 'requested_end_at'])

export const JOB_FORM_GUIDANCE =
  'Open the customer workspace for guided questions or complete the request form there.'

/**
 * Guided screens retain partial input. Elsewhere use the customer form for recovery.
 */
export function continuationGuidance(field: string, intent: VoiceIntent | undefined): string | null {
  if (intent === 'publish_profile' || intent === 'create_job') return null
  if (JOB_REQUEST_FIELDS.has(field)) return JOB_FORM_GUIDANCE
  return null
}
