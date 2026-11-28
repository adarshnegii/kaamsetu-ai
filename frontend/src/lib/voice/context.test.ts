import { describe, expect, it } from 'vitest'
import type { JobDetail } from '../../types/api'
import { JOB_FORM_GUIDANCE, buildInterpretContext, continuationGuidance, planTranscriptSubmit, screenContextForJob } from './context'

const baseJob = {
  id: 'job_1',
  customer_id: 'customer_meera',
  worker_id: 'worker_suresh',
  description: 'Kitchen pipe repair',
  profession: 'plumber',
  service_area: 'indiranagar',
  requested_start_at: '2030-01-15T11:30:00.000Z',
  requested_end_at: '2030-01-15T14:30:00.000Z',
  slot_start_at: null,
  slot_end_at: null,
  status: 'slot_confirmed',
  version: 4,
  visit_fee_paise: 30000,
  accepted_quotation_id: null,
  created_at: '2026-11-28T09:00:00.000Z',
  updated_at: '2026-11-28T09:00:00.000Z',
  worker_contact_consented_at: null,
  customer_contact_consented_at: null,
  counterparty_contact: null,
  quotations: [],
  transactions: [],
  outstanding_paise: null,
  review: null,
  reminder_drafts: [],
} satisfies JobDetail

describe('planTranscriptSubmit', () => {
  it('sends confirmation words for interpretation and never treats them as a mutation', () => {
    expect(planTranscriptSubmit('Yes, confirm')).toEqual({ action: 'interpret', text: 'Yes, confirm' })
    expect(planTranscriptSubmit('  haan  ')).toEqual({ action: 'interpret', text: 'haan' })
    expect(planTranscriptSubmit('   ')).toEqual({ action: 'ignore' })
  })
})

describe('buildInterpretContext', () => {
  const profile = {
    display_name: 'Suresh',
    profession: 'plumber' as const,
    experience_years: 8,
    base_area: 'koramangala' as const,
    visit_fee_paise: 30000,
  }

  it('follows the normative profile, quote, and correction contexts', () => {
    expect(
      buildInterpretContext({
        screen: { intent: 'publish_profile' },
        followUp: false,
        profileInput: null,
        proposalId: null,
      }),
    ).toEqual({ intent: 'publish_profile' })

    expect(
      buildInterpretContext({
        screen: { intent: 'publish_profile' },
        followUp: true,
        profileInput: profile,
        proposalId: 'proposal_old',
      }),
    ).toEqual({ intent: 'publish_profile', profile_input: profile })

    expect(
      buildInterpretContext({
        screen: { intent: 'propose_quote', jobId: 'job_1' },
        followUp: false,
        profileInput: null,
        proposalId: 'P500',
      }),
    ).toEqual({ intent: 'propose_quote', job_id: 'job_1', pending_proposal_id: 'P500' })

    expect(
      buildInterpretContext({
        screen: { intent: 'propose_quote', jobId: 'job_1' },
        followUp: true,
        profileInput: null,
        proposalId: 'P500',
      }),
    ).toEqual({ intent: 'propose_quote', job_id: 'job_1' })

    expect(
      buildInterpretContext({
        screen: {},
        followUp: false,
        profileInput: null,
        proposalId: null,
      }),
    ).toEqual({})
  })
})

describe('continuationGuidance', () => {
  it('keeps profile follow-ups and sends unfinished job requests to the form', () => {
    expect(continuationGuidance('availability', 'publish_profile')).toBeNull()
    expect(continuationGuidance('description', 'create_job')).toBe(JOB_FORM_GUIDANCE)
    expect(continuationGuidance('description', undefined)).toBe(JOB_FORM_GUIDANCE)
    expect(continuationGuidance('amount_paise', 'propose_quote')).toBeNull()
  })
})

describe('screenContextForJob', () => {
  it('asks for a quote intent only while the worker still needs one', () => {
    expect(screenContextForJob({ ...baseJob, status: 'invited' }, 'worker')).toEqual({
      intent: 'propose_slot',
      jobId: 'job_1',
    })
    expect(screenContextForJob(baseJob, 'worker')).toEqual({ intent: 'propose_quote', jobId: 'job_1' })
    expect(screenContextForJob({ ...baseJob, status: 'booked' }, 'worker')).toEqual({ jobId: 'job_1' })
    expect(
      screenContextForJob(
        {
          ...baseJob,
          quotations: [
            {
              id: 'quote_1',
              revision: 1,
              proposed_by_role: 'worker',
              amount_paise: 70000,
              status: 'pending',
              accepted_at: null,
            },
          ],
        },
        'customer',
      ),
    ).toEqual({ intent: 'counter_quote', jobId: 'job_1' })
  })
})
