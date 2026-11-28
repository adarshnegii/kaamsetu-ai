import type { JobStatus, Locality, Profession, Role } from '../types/api'
import { formatInr } from './money'

export function professionLabel(profession: Profession): string {
  return profession === 'plumber' ? 'Plumber' : 'Electrician'
}

export function localityLabel(locality: Locality): string {
  if (locality === 'koramangala') return 'Koramangala'
  if (locality === 'indiranagar') return 'Indiranagar'
  return 'HSR Layout'
}

export function roleLabel(role: Role): string {
  return role === 'worker' ? 'Worker' : 'Customer'
}

export function jobStatusLabel(status: JobStatus): string {
  switch (status) {
    case 'requested':
      return 'Looking for a worker'
    case 'invited':
      return 'Invitation sent'
    case 'slot_proposed':
      return 'Time proposed'
    case 'slot_confirmed':
      return 'Time confirmed'
    case 'booked':
      return 'Booked'
    case 'completed':
      return 'Completed'
  }
}

export function jobStatusTone(status: JobStatus): 'pending' | 'active' | 'good' {
  if (status === 'completed') return 'good'
  if (status === 'booked' || status === 'slot_confirmed') return 'active'
  return 'pending'
}

export function describeConfirm(kind: string, result: Record<string, unknown>): string {
  if (kind === 'record_cash' && typeof result.outstanding_paise === 'number') {
    return `Cash recorded. Outstanding is now ${formatInr(result.outstanding_paise)}.`
  }
  if (kind === 'reverse_cash' && typeof result.outstanding_paise === 'number') {
    return `Receipt reversed. Outstanding is now ${formatInr(result.outstanding_paise)}.`
  }
  if (kind === 'publish_profile') return 'Profile published.'
  if (kind === 'create_job') return 'Service request saved.'
  if (kind === 'invite_worker') return 'Invitation sent.'
  if (kind === 'propose_slot') return 'Time proposal saved.'
  if (kind === 'confirm_slot') return 'Time confirmed.'
  if (kind === 'propose_quote') return 'Quotation saved.'
  if (kind === 'counter_quote') return 'Counteroffer saved.'
  if (kind === 'accept_quote') return 'Quote accepted. The job is booked.'
  if (kind === 'consent_contact') {
    return result.contact_shared === true
      ? 'You both agreed. The demo contact is now visible.'
      : 'Your consent is saved. Contact stays hidden until you both agree.'
  }
  if (kind === 'advance_demo_clock') return 'Simulated business time moved to the booked start.'
  if (kind === 'complete_job') return 'Job marked complete.'
  if (kind === 'submit_review') return 'Review saved.'
  if (kind === 'create_reminder_draft') return 'Reminder draft saved in the app. Nothing was sent.'
  if (kind === 'approve_reminder_draft') return 'Reminder draft approved. It stays in KaamSetu and is not sent.'
  return 'Confirmed.'
}

export function resultJobId(result: Record<string, unknown>): string | null {
  return typeof result.job_id === 'string' ? result.job_id : null
}
