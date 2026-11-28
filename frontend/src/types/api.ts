export const ROLES = ['worker', 'customer'] as const
export type Role = (typeof ROLES)[number]

export const PROFESSIONS = ['plumber', 'electrician'] as const
export type Profession = (typeof PROFESSIONS)[number]

export const LOCALITIES = ['koramangala', 'indiranagar', 'hsr_layout'] as const
export type Locality = (typeof LOCALITIES)[number]

export const JOB_STATUSES = [
  'requested',
  'invited',
  'slot_proposed',
  'slot_confirmed',
  'booked',
  'completed',
] as const
export type JobStatus = (typeof JOB_STATUSES)[number]

export const LOCALES = ['hi-IN', 'hi-Latn', 'en-IN'] as const
export type Locale = (typeof LOCALES)[number]

export const ACTION_KINDS = [
  'publish_profile',
  'create_job',
  'invite_worker',
  'propose_slot',
  'confirm_slot',
  'propose_quote',
  'counter_quote',
  'accept_quote',
  'consent_contact',
  'advance_demo_clock',
  'complete_job',
  'record_cash',
  'reverse_cash',
  'submit_review',
  'create_reminder_draft',
  'approve_reminder_draft',
] as const
export type ActionKind = (typeof ACTION_KINDS)[number]

export type VoiceIntent = Exclude<ActionKind, 'advance_demo_clock'> | 'read_outstanding'

export type Identity = {
  id: string
  role: Role
  display_name: string
}

export type IdentityList = { items: Identity[] }

export type Clock = {
  mode: 'real' | 'simulated'
  business_now: string
  timezone: string
}

export type AvailabilityWindow = {
  starts_at: string
  ends_at: string
}

export type WorkerProfile = {
  id: string
  display_name: string | null
  status: 'draft' | 'published'
  profession: Profession | null
  experience_years: number | null
  base_area: Locality | null
  visit_fee_paise: number | null
  service_areas: Locality[]
  availability: AvailabilityWindow[]
}

export type PublishProfilePayload = {
  display_name: string
  profession: Profession
  experience_years: number
  base_area: Locality
  visit_fee_paise: number
  service_areas: Locality[]
  availability: AvailabilityWindow[]
}

export type ProfileInput = {
  display_name?: string
  profession?: Profession
  experience_years?: number
  base_area?: Locality
  visit_fee_paise?: number
  service_areas?: Locality[]
  availability?: AvailabilityWindow[]
}

export type CreateJobPayload = {
  description: string
  profession: Profession
  service_area: Locality
  requested_start_at?: string
  requested_end_at?: string
  schedule_mode?: 'immediate' | 'scheduled'
}

export type Quotation = {
  id: string
  revision: number
  proposed_by_role: Role
  amount_paise: number
  status: 'pending' | 'superseded' | 'accepted'
  accepted_at: string | null
}

export type LedgerTransaction = {
  id: string
  kind: 'cash_receipt' | 'cash_reversal'
  amount_paise: number
  reverses_transaction_id: string | null
}

export type Review = {
  id: string
  rating: number
  comment: string
}

export type ReminderDraft = {
  id: string
  amount_paise: number
  text: string
  status: 'draft' | 'approved'
}

export type JobDetail = {
  id: string
  customer_id: string
  worker_id: string | null
  description: string
  profession: Profession
  service_area: Locality
  requested_start_at: string
  requested_end_at: string
  slot_start_at: string | null
  slot_end_at: string | null
  status: JobStatus
  version: number
  visit_fee_paise: number | null
  accepted_quotation_id: string | null
  created_at: string
  updated_at: string
  worker_contact_consented_at: string | null
  customer_contact_consented_at: string | null
  counterparty_contact: string | null
  quotations: Quotation[]
  transactions: LedgerTransaction[]
  outstanding_paise: number | null
  review: Review | null
  reminder_drafts: ReminderDraft[]
}

export type JobListItem = {
  id: string
  status: JobStatus
  description: string
  created_at: string
}

export type JobList = {
  items: JobListItem[]
  next_cursor: string | null
}

export type MatchItem = {
  worker_id: string
  display_name: string
  visit_fee_paise: number
}

export type MatchList = { items: MatchItem[] }

export type EarningsItem = {
  job_id: string
  accepted_amount_paise: number
  net_cash_paise: number
  outstanding_paise: number
}

export type Earnings = {
  outstanding_paise: number
  net_cash_paise: number
  items: EarningsItem[]
  next_cursor: string | null
}

export type ActionRequest =
  | { kind: 'publish_profile'; payload: PublishProfilePayload }
  | { kind: 'create_job'; payload: CreateJobPayload }
  | { kind: 'invite_worker'; payload: { job_id: string; worker_id: string } }
  | { kind: 'propose_slot'; payload: { job_id: string; slot_start_at: string } }
  | { kind: 'confirm_slot'; payload: { job_id: string } }
  | { kind: 'propose_quote'; payload: { job_id: string; amount_paise: number } }
  | { kind: 'counter_quote'; payload: { job_id: string; quotation_id: string; amount_paise: number } }
  | { kind: 'accept_quote'; payload: { job_id: string; quotation_id: string } }
  | { kind: 'consent_contact'; payload: { job_id: string } }
  | { kind: 'advance_demo_clock'; payload: { job_id: string } }
  | { kind: 'complete_job'; payload: { job_id: string } }
  | { kind: 'record_cash'; payload: { job_id: string; amount_paise: number } }
  | { kind: 'reverse_cash'; payload: { job_id: string; transaction_id: string } }
  | { kind: 'submit_review'; payload: { job_id: string; rating: number; comment: string } }
  | { kind: 'create_reminder_draft'; payload: { job_id: string } }
  | { kind: 'approve_reminder_draft'; payload: { job_id: string; draft_id: string } }

export type Proposal = {
  id: string
  kind: ActionKind
  payload: ActionRequest['payload']
  target_version: number | null
  expires_at: string
  summary: string
}

export type InterpretContext = {
  job_id?: string
  pending_proposal_id?: string
  intent?: VoiceIntent
  profile_input?: ProfileInput
  request_input?: Partial<CreateJobPayload>
}

export type InterpretRequest = {
  text: string
  locale: Locale
  context: InterpretContext
}

export type Clarification = {
  type: 'clarification'
  field: string
  prompt: string
  partial_payload: ProfileInput | Record<string, unknown>
}

export type ReadResult = {
  type: 'read_result'
  kind: 'read_outstanding'
  data: { outstanding_paise: number }
  speech_text: string
}

export type ProposalEnvelope = {
  type: 'proposal'
  proposal: Proposal
}

export type InterpretResponse = Clarification | ReadResult | ProposalEnvelope

export type ConfirmResponse = {
  proposal_id: string
  kind: ActionKind
  result: Record<string, unknown>
}

export type ApiErrorDetail = {
  field: string
  message: string
}

export type ErrorEnvelope = {
  error: {
    code: string
    message: string
    details: ApiErrorDetail[]
  }
}

export const DEMO_ACTOR_STORAGE_KEY = 'kaamsetu.demoActor'
export const API_BASE = '/api/v1'

export type Notifications = {
  items: { id: string; job_id: string; worker_name: string; amount_paise: number; created_at: string }[]
}
