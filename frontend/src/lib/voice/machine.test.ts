import { describe, expect, it } from 'vitest'
import type { Proposal } from '../../types/api'
import { initialVoiceState, reduceVoice } from './machine'

const proposal: Proposal = {
  id: 'P500',
  kind: 'record_cash',
  payload: { job_id: 'job_1', amount_paise: 50000 },
  target_version: 11,
  expires_at: '2030-01-15T10:30:00.000Z',
  summary: 'Record ₹500 cash for kitchen pipe repair?',
}

describe('voice reducer', () => {
  it('keeps an active proposal when speech only says confirm', () => {
    const pending = reduceVoice(initialVoiceState, { type: 'proposal', proposal })
    const answered = reduceVoice(pending, {
      type: 'clarification',
      field: 'intent',
      prompt: 'Use the confirmation button. Speech alone will not do it.',
      profileInput: null,
    })
    expect(answered.proposal?.id).toBe('P500')
    expect(answered.phase).toBe('confirmation')
    expect(answered.followUp).toBe(false)
    expect(answered.announcement).toMatch(/confirmation button/i)
  })

  it('clears transcript, proposal, and playback context on actor switch', () => {
    const pending = reduceVoice(
      { ...initialVoiceState, transcript: '500 rupaye', profileInput: { display_name: 'Suresh' }, followUp: true },
      { type: 'proposal', proposal },
    )
    const cleared = reduceVoice(pending, { type: 'clear' })
    expect(cleared.transcript).toBe('')
    expect(cleared.proposal).toBeNull()
    expect(cleared.profileInput).toBeNull()
    expect(cleared.followUp).toBe(false)
    expect(cleared.locale).toBe('hi-Latn')
  })

  it('does not attach a follow-up answer to the previous proposal', () => {
    const asking = reduceVoice(initialVoiceState, {
      type: 'clarification',
      field: 'amount_paise',
      prompt: 'Did you mean ₹500 or ₹750?',
      profileInput: null,
    })
    expect(asking.proposal).toBeNull()
    expect(asking.followUp).toBe(true)
  })

  it('moves to confirmation only after a proposal, not after a read', () => {
    const read = reduceVoice(initialVoiceState, {
      type: 'read',
      speechText: 'Aapke ₹100 pending hain.',
      outstandingPaise: 10000,
    })
    expect(read.phase).toBe('idle')
    expect(read.proposal).toBeNull()
    expect(read.read?.outstandingPaise).toBe(10000)
  })
})
