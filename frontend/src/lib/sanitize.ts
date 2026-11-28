import type { JobDetail, WorkerProfile } from '../types/api'

export function canCacheProfile(profile: WorkerProfile): boolean {
  return profile.status === 'published'
}

/** Drop contacts and reminder text before any private cache write. */
export function sanitizeJob(job: JobDetail): JobDetail {
  return {
    ...job,
    counterparty_contact: null,
    reminder_drafts: job.reminder_drafts.map((draft) => ({ ...draft, text: '' })),
  }
}

export function sanitizeEarnings<T>(earnings: T): T {
  return earnings
}
