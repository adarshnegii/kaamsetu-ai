import type { Identity, JobDetail, WorkerProfile } from '../src/types/api'

type Stored = { fingerprint: string; status: number; body: unknown }
type ProposalRecord = {
  id: string
  actorRole: 'worker' | 'customer'
  actorId: string
  kind: string
  payload: Record<string, unknown>
  target_version: number | null
  state: 'pending' | 'superseded' | 'executed'
  expires_at: string
  summary: string
}

const IDENTITIES: Identity[] = [
  { id: 'worker_suresh', role: 'worker', display_name: 'Suresh' },
  { id: 'worker_asha', role: 'worker', display_name: 'Asha' },
  { id: 'worker_ravi', role: 'worker', display_name: 'Ravi' },
  { id: 'customer_meera', role: 'customer', display_name: 'Meera' },
]

const PROFILE_BASE = {
  display_name: 'Suresh',
  profession: 'plumber',
  experience_years: 8,
  base_area: 'koramangala',
  visit_fee_paise: 30000,
}

const PROFILE_AREAS = {
  ...PROFILE_BASE,
  service_areas: ['koramangala', 'indiranagar'],
}

const EVENING = [{ starts_at: '2030-01-15T11:30:00.000Z', ends_at: '2030-01-15T14:30:00.000Z' }]

export class DemoWorld {
  clock = '2030-01-15T10:00:00.000Z'
  confirmRequests = 0
  cashExecutions = 0
  lastConfirm: unknown = null
  lastInterpret: { text: string; context: unknown; locale: string } | null = null
  private profiles = new Map<string, WorkerProfile>()
  private notifications: { id: string; job_id: string; customer_id: string; worker_name: string; amount_paise: number; created_at: string }[] = []
  private jobs = new Map<string, JobDetail>()
  private proposals = new Map<string, ProposalRecord>()
  private idempotency = new Map<string, Stored>()
  private seq = 1

  constructor() {
    this.profiles.set('worker_suresh', emptyDraft('worker_suresh'))
    this.profiles.set(
      'worker_asha',
      published('worker_asha', 'Asha', 'plumber', 5, 'hsr_layout', 25000, ['hsr_layout']),
    )
    this.profiles.set(
      'worker_ravi',
      published('worker_ravi', 'Ravi', 'electrician', 6, 'indiranagar', 20000, ['indiranagar']),
    )
    this.jobs.set(
      'seed_job_tap',
      seedJob('seed_job_tap', 'Leaking bathroom tap', 'plumber', 'hsr_layout', '2026-11-28T08:00:00.000Z'),
    )
    this.jobs.set(
      'seed_job_switch',
      seedJob('seed_job_switch', 'Replace kitchen switch', 'electrician', 'indiranagar', '2026-11-28T08:05:00.000Z'),
    )
  }

  /** Completed kitchen job with ₹600 outstanding, for shorter finance tests. */
  seedReadyForCash(): void {
    this.profiles.set(
      'worker_suresh',
      published('worker_suresh', 'Suresh', 'plumber', 8, 'koramangala', 30000, ['koramangala', 'indiranagar']),
    )
    const job = seedJob('job_1', 'Kitchen pipe repair', 'plumber', 'indiranagar', '2026-11-28T09:00:00.000Z')
    job.worker_id = 'worker_suresh'
    job.status = 'completed'
    job.version = 10
    job.visit_fee_paise = 30000
    job.slot_start_at = '2030-01-15T11:30:00.000Z'
    job.slot_end_at = '2030-01-15T12:30:00.000Z'
    job.accepted_quotation_id = 'quote_2'
    job.quotations = [
      {
        id: 'quote_2',
        revision: 2,
        proposed_by_role: 'customer',
        amount_paise: 60000,
        status: 'accepted',
        accepted_at: '2026-11-28T09:01:09.000Z',
      },
    ]
    job.outstanding_paise = 60000
    this.clock = '2030-01-15T11:30:00.000Z'
    this.jobs.set(job.id, job)
  }

  handle(
    method: string,
    path: string,
    headers: Record<string, string>,
    body: unknown,
    query: URLSearchParams,
  ): { status: number; body: unknown } {
    if (method === 'GET' && path === '/ready') return ok({ status: 'ready' })
    if (method === 'GET' && path === '/time') return ok(this.clockBody())
    if (method === 'GET' && path === '/demo/identities') return ok({ items: IDENTITIES })

    const profileMatch = /^\/workers\/([^/]+)\/profile$/.exec(path)
    if (method === 'GET' && profileMatch) return this.readProfile(decodeURIComponent(profileMatch[1] ?? ''), headers)

    const actor = this.findActor(headers)
    if (!actor) return error(401, 'invalid_identity', 'Choose a valid demo identity.')

    if (method === 'GET' && path === '/jobs') return ok(this.listJobs(actor, query))
    if (method === 'GET' && path === '/notifications') {
      if (actor.role !== 'customer') return error(403, 'forbidden', 'Notifications are for customers.')
      return ok({ items: this.notifications.filter((item) => item.customer_id === actor.id) })
    }
    if (method === 'GET' && path === '/earnings') return this.earnings(actor, query)
    const jobMatch = /^\/jobs\/([^/]+)$/.exec(path)
    if (method === 'GET' && jobMatch) return this.readJob(decodeURIComponent(jobMatch[1] ?? ''), actor)
    const matchPath = /^\/jobs\/([^/]+)\/matches$/.exec(path)
    if (method === 'GET' && matchPath) return this.matches(decodeURIComponent(matchPath[1] ?? ''), actor)

    if (method !== 'POST') return error(404, 'not_found', 'Not found.')
    const key = headers['idempotency-key']
    if (!key) {
      return error(422, 'validation_error', 'Invalid request.', [
        { field: 'headers.Idempotency-Key', message: 'Required' },
      ])
    }
    const fingerprint = `${method}\n${path}\n${JSON.stringify(body)}`
    const idemKey = `${actor.role}:${actor.id}:${key.toLowerCase()}`
    const existing = this.idempotency.get(idemKey)
    if (existing) {
      if (existing.fingerprint !== fingerprint) return error(409, 'idempotency_conflict', 'This key was used for a different request.')
      return { status: existing.status, body: existing.body }
    }

    let result: { status: number; body: unknown }
    if (path === '/voice/interpret') result = this.interpret(actor, body)
    else if (path === '/action-proposals') result = this.prepare(actor, body)
    else if (/^\/action-proposals\/([^/]+)\/confirm$/.test(path)) {
      this.confirmRequests += 1
      const id = decodeURIComponent(/^\/action-proposals\/([^/]+)\/confirm$/.exec(path)?.[1] ?? '')
      result = this.confirm(actor, id, body)
    } else result = error(404, 'not_found', 'Not found.')

    if (result.status < 400) this.idempotency.set(idemKey, { fingerprint, status: result.status, body: result.body })
    return result
  }

  private findActor(headers: Record<string, string>): Identity | null {
    const role = headers['x-demo-role']
    const id = headers['x-demo-actor-id']
    if (role !== 'worker' && role !== 'customer') return null
    return IDENTITIES.find((item) => item.id === id && item.role === role) ?? null
  }

  private readProfile(workerId: string, headers: Record<string, string>): { status: number; body: unknown } {
    const profile = this.profiles.get(workerId)
    if (!profile) return error(404, 'not_found', 'Profile not found.')
    if (profile.status === 'draft') {
      const role = headers['x-demo-role']
      const id = headers['x-demo-actor-id']
      if ((role || id) && !this.findActor(headers)) return error(401, 'invalid_identity', 'Choose a valid demo identity.')
      const actor = this.findActor(headers)
      if (!actor || actor.id !== workerId) return error(404, 'not_found', 'Profile not found.')
    }
    return ok(profile)
  }

  private listJobs(actor: Identity, query: URLSearchParams): { items: { id: string; status: string; description: string; created_at: string }[]; next_cursor: string | null } {
    const items = [...this.jobs.values()]
      .filter((job) => this.canSee(actor, job))
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
      .map((job) => ({ id: job.id, status: job.status, description: job.description, created_at: job.created_at }))
    const cursor = query.get('cursor')
    if (cursor) return { items: [], next_cursor: null }
    return { items: items.slice(0, Number(query.get('limit') ?? 20)), next_cursor: null }
  }

  private earnings(actor: Identity, query: URLSearchParams): { status: number; body: unknown } {
    if (actor.role !== 'worker') return error(403, 'forbidden', 'Earnings are for workers.')
    const items = [...this.jobs.values()]
      .filter((job) => job.worker_id === actor.id && job.status === 'completed' && job.accepted_quotation_id)
      .map((job) => ({
        job_id: job.id,
        accepted_amount_paise: acceptedAmount(job),
        net_cash_paise: netCash(job),
        outstanding_paise: acceptedAmount(job) - netCash(job),
      }))
    if (query.get('cursor')) return ok({ outstanding_paise: 0, net_cash_paise: 0, items: [], next_cursor: null })
    return ok({
      outstanding_paise: items.reduce((sum, item) => sum + item.outstanding_paise, 0),
      net_cash_paise: items.reduce((sum, item) => sum + item.net_cash_paise, 0),
      items,
      next_cursor: null,
    })
  }

  private readJob(jobId: string, actor: Identity): { status: number; body: unknown } {
    const job = this.jobs.get(jobId)
    if (!job || !this.canSee(actor, job)) return error(404, 'not_found', 'Job not found.')
    return ok(this.project(job, actor))
  }

  private matches(jobId: string, actor: Identity): { status: number; body: unknown } {
    if (actor.role !== 'customer') return error(403, 'forbidden', 'Only the customer can see matches.')
    const job = this.jobs.get(jobId)
    if (!job || job.customer_id !== actor.id) return error(404, 'not_found', 'Job not found.')
    if (job.status !== 'requested') return error(409, 'invalid_transition', 'Matches are only for a new request.')
    const items = [...this.profiles.values()]
      .filter((profile) => profile.status === 'published' && profile.profession === job.profession)
      .filter((profile) => profile.service_areas.includes(job.service_area))
      .filter((profile) => fits(profile, job))
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((profile) => ({
        worker_id: profile.id,
        display_name: profile.display_name,
        visit_fee_paise: profile.visit_fee_paise,
      }))
    return ok({ items })
  }

  private interpret(actor: Identity, body: unknown): { status: number; body: unknown } {
    if (!isRecord(body) || typeof body.text !== 'string' || typeof body.locale !== 'string') {
      return error(422, 'validation_error', 'Invalid request.')
    }
    const context = isRecord(body.context) ? body.context : {}
    this.lastInterpret = { text: body.text, context, locale: body.locale }
    const text = body.text.trim()
    if (/^(yes, confirm|haan)$/i.test(text)) {
      return ok(clarify('intent', 'Use the confirmation button. Speech alone will not do it.', {}))
    }
    if (text === 'Main Suresh hoon, Koramangala mein plumber hoon, aath saal ka experience hai, visit charge teen sau rupaye.') {
      return ok(clarify('service_areas', 'Which areas do you serve?', PROFILE_BASE))
    }
    if (text === 'Koramangala aur Indiranagar') {
      return ok(clarify('availability', 'Which dates and times are you available?', PROFILE_AREAS))
    }
    if (text === 'Aaj shaam 5 se 8 baje.') {
      return this.voiceProposal(actor, 'publish_profile', {
        ...PROFILE_AREAS,
        availability: EVENING,
      }, null, 'Publish Suresh, plumber, 8 years, ₹300 visit, Koramangala and Indiranagar, today 5 PM to 8 PM?')
    }
    if (text === 'Indiranagar mein aaj shaam kitchen pipe repair ke liye plumber chahiye.') {
      return this.voiceProposal(
        actor,
        'create_job',
        {
          description: 'Kitchen pipe repair',
          profession: 'plumber',
          service_area: 'indiranagar',
          requested_start_at: '2030-01-15T11:30:00.000Z',
          requested_end_at: '2030-01-15T14:30:00.000Z',
        },
        null,
        'Request a plumber for kitchen pipe repair in Indiranagar, today 5 PM to 8 PM?',
      )
    }
    if (text === 'Aaj 5 baje aa sakta hoon.') {
      const jobId = stringField(context, 'job_id')
      return this.voiceProposal(actor, 'propose_slot', { job_id: jobId, slot_start_at: '2030-01-15T11:30:00.000Z' }, this.version(jobId), 'Propose 5:00 PM to 6:00 PM for kitchen pipe repair?')
    }
    if (text === '500 ya 750') {
      return ok(clarify('amount_paise', 'Did you mean ₹500 or ₹750?', { job_id: stringField(context, 'job_id') }))
    }
    if (text === '500 rupaye') {
      const jobId = stringField(context, 'job_id')
      return this.voiceProposal(actor, 'propose_quote', { job_id: jobId, amount_paise: 50000 }, this.version(jobId), 'Quote ₹500 inclusive for kitchen pipe repair?')
    }
    if (text === '500 nahi, 750') {
      return this.correct(actor, context, 50000, 75000, 'Quote ₹750 inclusive for kitchen pipe repair?')
    }
    if (text === 'iska amount 700 kar do') {
      return this.correct(actor, context, 75000, 70000, 'Quote ₹700 inclusive for kitchen pipe repair?')
    }
    if (text === '600 rupaye offer karungi') {
      const jobId = stringField(context, 'job_id')
      const job = jobId ? this.jobs.get(jobId) : undefined
      const pending = job?.quotations.find((quote) => quote.status === 'pending')
      if (!job || !pending) return ok(clarify('job_id', 'Which quotation should this counter?', {}))
      return this.voiceProposal(
        actor,
        'counter_quote',
        { job_id: job.id, quotation_id: pending.id, amount_paise: 60000 },
        job.version,
        'Counter ₹600 inclusive for kitchen pipe repair?',
      )
    }
    if (text === 'Kaam ho gaya') {
      const jobId = stringField(context, 'job_id')
      return this.voiceProposal(actor, 'complete_job', { job_id: jobId }, this.version(jobId), 'Mark kitchen pipe repair complete?')
    }
    if (text === '500 rupaye cash mile.') {
      const jobId = stringField(context, 'job_id')
      return this.voiceProposal(actor, 'record_cash', { job_id: jobId, amount_paise: 50000 }, this.version(jobId), 'Record ₹500 cash for kitchen pipe repair?')
    }
    if (text === 'Mera kitna paisa pending hai?') {
      const outstanding = this.workerOutstanding(actor.id)
      return ok({
        type: 'read_result',
        kind: 'read_outstanding',
        data: { outstanding_paise: outstanding },
        speech_text: outstanding === 10000 ? 'Aapke ₹100 pending hain.' : `Aapke ₹${Math.trunc(outstanding / 100)} pending hain.`,
      })
    }
    if (text === 'Payment reminder ka draft banao.') {
      const jobId = stringField(context, 'job_id')
      return this.voiceProposal(actor, 'create_reminder_draft', { job_id: jobId }, this.version(jobId), 'Create a reminder draft for the outstanding balance?')
    }
    return ok(clarify('intent', 'I could not prepare an action from that. Try again or use the form.', {}))
  }

  private correct(
    actor: Identity,
    context: Record<string, unknown>,
    expectedPaise: number,
    nextPaise: number,
    summary: string,
  ): { status: number; body: unknown } {
    const pendingId = stringField(context, 'pending_proposal_id')
    if (!pendingId) return ok(clarify('pending_proposal_id', 'Which proposal should this amount replace?', {}))
    const current = this.proposals.get(pendingId)
    const amount = current && isRecord(current.payload) ? current.payload.amount_paise : undefined
    if (!current || current.state !== 'pending' || amount !== expectedPaise) {
      return ok(clarify('pending_proposal_id', 'Which proposal should this amount replace?', {}))
    }
    current.state = 'superseded'
    const jobId = stringField(current.payload, 'job_id') ?? ''
    return this.voiceProposal(actor, 'propose_quote', { job_id: jobId, amount_paise: nextPaise }, this.version(jobId), summary)
  }

  private voiceProposal(
    actor: Identity,
    kind: string,
    payload: Record<string, unknown>,
    targetVersion: number | null,
    summary: string,
  ): { status: number; body: unknown } {
    const result = this.proposal(actor, kind, payload, targetVersion, summary)
    return { ...result, status: 200 }
  }

  private prepare(actor: Identity, body: unknown): { status: number; body: unknown } {
    if (!isRecord(body) || typeof body.kind !== 'string' || !isRecord(body.payload)) {
      return error(422, 'validation_error', 'Invalid request.')
    }
    const jobId = stringField(body.payload, 'job_id')
    const summary = summaryFor(body.kind, body.payload)
    return this.proposal(actor, body.kind, body.payload, jobId ? this.version(jobId) : null, summary)
  }

  private proposal(
    actor: Identity,
    kind: string,
    payload: Record<string, unknown>,
    targetVersion: number | null,
    summary: string,
  ): { status: number; body: unknown } {
    const id = `proposal_${this.seq++}`
    const record: ProposalRecord = {
      id,
      actorRole: actor.role,
      actorId: actor.id,
      kind,
      payload,
      target_version: targetVersion,
      state: 'pending',
      expires_at: new Date(Date.parse(this.clock) + 30 * 60 * 1000).toISOString(),
      summary,
    }
    this.proposals.set(id, record)
    return {
      status: 201,
      body: {
        type: 'proposal',
        proposal: {
          id: record.id,
          kind: record.kind,
          payload: record.payload,
          target_version: record.target_version,
          expires_at: record.expires_at,
          summary: record.summary,
        },
      },
    }
  }

  private confirm(actor: Identity, proposalId: string, body: unknown): { status: number; body: unknown } {
    this.lastConfirm = body
    if (!isRecord(body) || Object.keys(body).length !== 1 || body.confirmed !== true) {
      return error(422, 'validation_error', 'Confirmation must be true.')
    }
    const proposal = this.proposals.get(proposalId)
    if (!proposal || proposal.actorId !== actor.id || proposal.actorRole !== actor.role) {
      return error(404, 'not_found', 'Proposal not found.')
    }
    if (proposal.state === 'superseded') return error(409, 'superseded_proposal', 'This proposal was replaced.')
    if (proposal.state === 'executed') return error(409, 'already_executed', 'This proposal was already confirmed.')
    if (Date.parse(this.clock) >= Date.parse(proposal.expires_at)) {
      return error(410, 'expired_proposal', 'This proposal has expired.')
    }
    const result = this.execute(actor, proposal)
    if (result.status < 400) proposal.state = 'executed'
    return result
  }

  private execute(actor: Identity, proposal: ProposalRecord): { status: number; body: unknown } {
    const payload = proposal.payload
    const finish = (result: Record<string, unknown>) =>
      ok({ proposal_id: proposal.id, kind: proposal.kind, result })
    if (proposal.kind === 'publish_profile') {
      this.profiles.set(actor.id, {
        id: actor.id,
        display_name: String(payload.display_name),
        status: 'published',
        profession: payload.profession as WorkerProfile['profession'],
        experience_years: Number(payload.experience_years),
        base_area: payload.base_area as WorkerProfile['base_area'],
        visit_fee_paise: Number(payload.visit_fee_paise),
        service_areas: [...((payload.service_areas as WorkerProfile['service_areas']) ?? [])],
        availability: [...((payload.availability as WorkerProfile['availability']) ?? [])],
      })
      return finish({ worker_id: actor.id, status: 'published', version: 2 })
    }
    if (proposal.kind === 'create_job') {
      const id = this.jobs.has('job_1') ? `job_${this.seq++}` : 'job_1'
      const job = seedJob(
        id,
        String(payload.description),
        payload.profession as JobDetail['profession'],
        payload.service_area as JobDetail['service_area'],
        '2026-11-28T09:00:00.000Z',
      )
      job.requested_start_at = payload.schedule_mode === 'immediate' ? this.clock : String(payload.requested_start_at)
      job.requested_end_at = payload.schedule_mode === 'immediate'
        ? new Date(Date.parse(this.clock) + 3 * 60 * 60_000).toISOString() : String(payload.requested_end_at)
      job.customer_id = actor.id
      this.jobs.set(id, job)
      return finish({ job_id: id, status: 'requested', version: 1 })
    }
    const job = this.jobs.get(String(payload.job_id))
    if (!job) return error(404, 'not_found', 'Job not found.')
    if (proposal.target_version !== null && job.version !== proposal.target_version) {
      return error(409, 'stale_proposal', 'The job changed. Refresh and confirm a new proposal.')
    }
    if (proposal.kind === 'invite_worker') {
      const worker = this.profiles.get(String(payload.worker_id))
      job.worker_id = String(payload.worker_id)
      job.status = 'invited'
      job.visit_fee_paise = worker?.visit_fee_paise ?? null
      job.version += 1
      return finish({ job_id: job.id, status: 'invited', version: job.version })
    }
    if (proposal.kind === 'propose_slot') {
      const start = String(payload.slot_start_at)
      job.slot_start_at = start
      job.slot_end_at = new Date(Date.parse(start) + 60 * 60 * 1000).toISOString()
      job.status = 'slot_proposed'
      job.version += 1
      return finish({ job_id: job.id, status: 'slot_proposed', version: job.version })
    }
    if (proposal.kind === 'confirm_slot') {
      job.status = 'slot_confirmed'
      job.version += 1
      return finish({ job_id: job.id, status: 'slot_confirmed', version: job.version })
    }
    if (proposal.kind === 'propose_quote') {
      const quote = {
        id: `quote_${job.quotations.length + 1}`,
        revision: job.quotations.length + 1,
        proposed_by_role: actor.role,
        amount_paise: Number(payload.amount_paise),
        status: 'pending' as const,
        accepted_at: null,
      }
      job.quotations.push(quote)
      job.version += 1
      return finish({ job_id: job.id, quotation_id: quote.id, quotation_status: 'pending', version: job.version })
    }
    if (proposal.kind === 'counter_quote') {
      const current = job.quotations.find((quote) => quote.id === payload.quotation_id)
      if (current) current.status = 'superseded'
      const quote = {
        id: `quote_${job.quotations.length + 1}`,
        revision: job.quotations.length + 1,
        proposed_by_role: actor.role,
        amount_paise: Number(payload.amount_paise),
        status: 'pending' as const,
        accepted_at: null,
      }
      job.quotations.push(quote)
      job.version += 1
      return finish({ job_id: job.id, quotation_id: quote.id, quotation_status: 'pending', version: job.version })
    }
    if (proposal.kind === 'accept_quote') {
      const current = job.quotations.find((quote) => quote.id === payload.quotation_id)
      if (!current) return error(409, 'invalid_transition', 'That quotation is not current.')
      current.status = 'accepted'
      current.accepted_at = new Date().toISOString()
      job.accepted_quotation_id = current.id
      job.status = 'booked'
      job.version += 1
      return finish({ job_id: job.id, quotation_id: current.id, quotation_status: 'accepted', status: 'booked', version: job.version })
    }
    if (proposal.kind === 'consent_contact') {
      const now = new Date().toISOString()
      if (actor.role === 'worker') job.worker_contact_consented_at = now
      else job.customer_contact_consented_at = now
      job.version += 1
      const shared = Boolean(job.worker_contact_consented_at && job.customer_contact_consented_at)
      return finish({ job_id: job.id, contact_shared: shared, version: job.version })
    }
    if (proposal.kind === 'advance_demo_clock') {
      if (!job.slot_start_at || Date.parse(job.slot_start_at) <= Date.parse(this.clock)) {
        return error(409, 'clock_not_forward', 'The clock is already at this slot.')
      }
      this.clock = job.slot_start_at
      return finish(this.clockBody())
    }
    if (proposal.kind === 'complete_job') {
      job.status = 'completed'
      job.version += 1
      job.outstanding_paise = acceptedAmount(job) - netCash(job)
      return finish({ job_id: job.id, status: 'completed', version: job.version })
    }
    if (proposal.kind === 'record_cash') {
      const amount = Number(payload.amount_paise)
      const outstanding = acceptedAmount(job) - netCash(job)
      if (amount > outstanding) return error(409, 'amount_exceeds_outstanding', 'That is more than the outstanding balance.')
      const transactionId = `txn_${job.transactions.length + 1}`
      job.transactions.push({ id: transactionId, kind: 'cash_receipt', amount_paise: amount, reverses_transaction_id: null })
      job.version += 1
      job.outstanding_paise = acceptedAmount(job) - netCash(job)
      this.cashExecutions += 1
      return finish({ job_id: job.id, version: job.version, transaction_id: transactionId, outstanding_paise: job.outstanding_paise })
    }
    if (proposal.kind === 'reverse_cash') {
      const original = job.transactions.find((transaction) => transaction.id === payload.transaction_id)
      if (!original) return error(404, 'not_found', 'Receipt not found.')
      const transactionId = `txn_${job.transactions.length + 1}`
      job.transactions.push({
        id: transactionId,
        kind: 'cash_reversal',
        amount_paise: original.amount_paise,
        reverses_transaction_id: original.id,
      })
      job.version += 1
      job.outstanding_paise = acceptedAmount(job) - netCash(job)
      return finish({ job_id: job.id, version: job.version, transaction_id: transactionId, outstanding_paise: job.outstanding_paise })
    }
    if (proposal.kind === 'submit_review') {
      if (job.review) return error(409, 'review_already_exists', 'This job already has a review.')
      job.review = { id: 'review_1', rating: Number(payload.rating), comment: String(payload.comment) }
      job.version += 1
      return finish({ job_id: job.id, review_id: 'review_1', version: job.version })
    }
    if (proposal.kind === 'create_reminder_draft') {
      const outstanding = job.outstanding_paise ?? acceptedAmount(job) - netCash(job)
      const description = job.description.charAt(0).toLowerCase() + job.description.slice(1)
      const draft = {
        id: `draft_${job.reminder_drafts.length + 1}`,
        amount_paise: outstanding,
        text: `Hello Meera, ₹${Math.trunc(outstanding / 100)} is outstanding for your ${description}.`,
        status: 'draft' as const,
      }
      job.reminder_drafts.push(draft)
      job.version += 1
      return finish({ job_id: job.id, draft_id: draft.id, status: 'draft', version: job.version })
    }
    if (proposal.kind === 'approve_reminder_draft') {
      const draft = job.reminder_drafts.find((item) => item.id === payload.draft_id)
      if (!draft) return error(404, 'not_found', 'Draft not found.')
      draft.status = 'approved'
      this.notifications.push({
        id: `notification_${this.notifications.length + 1}`,
        job_id: job.id, customer_id: job.customer_id, worker_name: actor.display_name,
        amount_paise: draft.amount_paise, created_at: this.clock,
      })
      job.version += 1
      return finish({ job_id: job.id, draft_id: draft.id, status: 'approved', version: job.version })
    }
    return error(422, 'validation_error', 'Unsupported action.')
  }

  private project(job: JobDetail, actor: Identity): JobDetail {
    const shared = Boolean(job.worker_contact_consented_at && job.customer_contact_consented_at)
    let contact: string | null = null
    if (shared && actor.role === 'worker') contact = 'demo-customer-contact'
    if (shared && actor.role === 'customer' && job.worker_id === 'worker_suresh') contact = 'demo-worker-contact'
    if (actor.role === 'customer') {
      return { ...job, transactions: [], outstanding_paise: null, reminder_drafts: [], counterparty_contact: contact }
    }
    return {
      ...job,
      counterparty_contact: contact,
      outstanding_paise: job.status === 'completed' ? acceptedAmount(job) - netCash(job) : null,
    }
  }

  private canSee(actor: Identity, job: JobDetail): boolean {
    if (actor.role === 'customer') return job.customer_id === actor.id
    return (
      job.worker_id === actor.id &&
      ['invited', 'slot_proposed', 'slot_confirmed', 'booked', 'completed'].includes(job.status)
    )
  }

  private version(jobId: string | null): number | null {
    if (!jobId) return null
    return this.jobs.get(jobId)?.version ?? null
  }

  private workerOutstanding(workerId: string): number {
    return [...this.jobs.values()]
      .filter((job) => job.worker_id === workerId && job.status === 'completed')
      .reduce((sum, job) => sum + (acceptedAmount(job) - netCash(job)), 0)
  }

  private clockBody() {
    return { mode: 'real', business_now: this.clock, timezone: 'Asia/Kolkata' }
  }
}

function ok(body: unknown): { status: number; body: unknown } {
  return { status: 200, body }
}

function error(
  status: number,
  code: string,
  message: string,
  details: { field: string; message: string }[] = [],
): { status: number; body: unknown } {
  return { status, body: { error: { code, message, details } } }
}

function clarify(field: string, prompt: string, partial: Record<string, unknown>) {
  return { type: 'clarification', field, prompt, partial_payload: partial }
}

function emptyDraft(id: string): WorkerProfile {
  return {
    id,
    display_name: null,
    status: 'draft',
    profession: null,
    experience_years: null,
    base_area: null,
    visit_fee_paise: null,
    service_areas: [],
    availability: [],
  }
}

function published(
  id: string,
  name: string,
  profession: WorkerProfile['profession'],
  years: number,
  base: WorkerProfile['base_area'],
  fee: number,
  areas: WorkerProfile['service_areas'],
): WorkerProfile {
  return {
    id,
    display_name: name,
    status: 'published',
    profession,
    experience_years: years,
    base_area: base,
    visit_fee_paise: fee,
    service_areas: areas,
    availability: EVENING,
  }
}

function seedJob(
  id: string,
  description: string,
  profession: JobDetail['profession'],
  area: JobDetail['service_area'],
  createdAt: string,
): JobDetail {
  return {
    id,
    customer_id: 'customer_meera',
    worker_id: null,
    description,
    profession,
    service_area: area,
    requested_start_at: '2030-01-15T11:30:00.000Z',
    requested_end_at: '2030-01-15T14:30:00.000Z',
    slot_start_at: null,
    slot_end_at: null,
    status: 'requested',
    version: 1,
    visit_fee_paise: null,
    accepted_quotation_id: null,
    created_at: createdAt,
    updated_at: createdAt,
    worker_contact_consented_at: null,
    customer_contact_consented_at: null,
    counterparty_contact: null,
    quotations: [],
    transactions: [],
    outstanding_paise: null,
    review: null,
    reminder_drafts: [],
  }
}

function acceptedAmount(job: JobDetail): number {
  return job.quotations.find((quote) => quote.id === job.accepted_quotation_id)?.amount_paise ?? 0
}

function netCash(job: JobDetail): number {
  return job.transactions.reduce((sum, transaction) => {
    return sum + (transaction.kind === 'cash_receipt' ? transaction.amount_paise : -transaction.amount_paise)
  }, 0)
}

function fits(profile: WorkerProfile, job: JobDetail): boolean {
  return profile.availability.some((window) => {
    const start = Math.max(Date.parse(window.starts_at), Date.parse(job.requested_start_at))
    const end = Math.min(Date.parse(window.ends_at), Date.parse(job.requested_end_at))
    return end - start >= 60 * 60 * 1000
  })
}

function summaryFor(kind: string, payload: Record<string, unknown>): string {
  if (kind === 'advance_demo_clock') return 'Advance simulated time to the booked slot start?'
  if (kind === 'invite_worker') return `Invite ${String(payload.worker_id)}?`
  if (kind === 'confirm_slot') return 'Confirm the proposed time?'
  if (kind === 'accept_quote') return 'Accept this quotation and book the job?'
  if (kind === 'consent_contact') return 'Share your demo contact for this job?'
  if (kind === 'complete_job') return 'Mark the job complete?'
  if (kind === 'record_cash') return 'Record this cash receipt?'
  if (kind === 'reverse_cash') return 'Reverse this cash receipt?'
  if (kind === 'submit_review') return 'Submit this review?'
  if (kind === 'create_reminder_draft') return 'Create a reminder draft?'
  if (kind === 'approve_reminder_draft') return 'Send this reminder in KaamSetu?'
  if (kind === 'publish_profile') return 'Publish this profile?'
  if (kind === 'create_job') return 'Create this service request?'
  if (kind === 'propose_slot') return 'Propose this time?'
  if (kind === 'propose_quote' || kind === 'counter_quote') return 'Prepare this price?'
  return 'Confirm this action?'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringField(record: Record<string, unknown>, key: string): string | null {
  const value = record[key]
  return typeof value === 'string' ? value : null
}
