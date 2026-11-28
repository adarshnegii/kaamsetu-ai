import { describe, expect, it } from 'vitest'
import type { JobDetail } from '../types/api'
import { canCacheProfile, sanitizeJob } from './sanitize'

const job: JobDetail = {
  id: 'job_1',
  customer_id: 'customer_meera',
  worker_id: 'worker_suresh',
  description: 'Kitchen pipe repair',
  profession: 'plumber',
  service_area: 'indiranagar',
  requested_start_at: '2030-01-15T11:30:00.000Z',
  requested_end_at: '2030-01-15T14:30:00.000Z',
  slot_start_at: '2030-01-15T11:30:00.000Z',
  slot_end_at: '2030-01-15T12:30:00.000Z',
  status: 'completed',
  version: 14,
  visit_fee_paise: 30000,
  accepted_quotation_id: 'quote_2',
  created_at: '2026-11-28T09:00:00.000Z',
  updated_at: '2026-11-28T09:03:00.000Z',
  worker_contact_consented_at: '2026-11-28T09:01:10.000Z',
  customer_contact_consented_at: '2026-11-28T09:01:11.000Z',
  counterparty_contact: 'demo-customer-contact',
  quotations: [],
  transactions: [],
  outstanding_paise: 10000,
  review: null,
  reminder_drafts: [
    {
      id: 'draft_1',
      amount_paise: 10000,
      text: 'Hello Meera, ₹100 is outstanding for your kitchen pipe repair.',
      status: 'approved',
    },
  ],
}

describe('sanitizeJob', () => {
  it('strips contact and reminder text without changing the in-memory job', () => {
    const cached = sanitizeJob(job)
    expect(cached.counterparty_contact).toBeNull()
    expect(cached.reminder_drafts[0]?.text).toBe('')
    expect(cached.outstanding_paise).toBe(10000)
    expect(job.counterparty_contact).toBe('demo-customer-contact')
    expect(job.reminder_drafts[0]?.text).toContain('₹100')
  })
})

describe('canCacheProfile', () => {
  it('keeps drafts and misses out of the cache', () => {
    expect(
      canCacheProfile({
        id: 'worker_suresh',
        display_name: null,
        status: 'draft',
        profession: null,
        experience_years: null,
        base_area: null,
        visit_fee_paise: null,
        service_areas: [],
        availability: [],
      }),
    ).toBe(false)
  })
})
