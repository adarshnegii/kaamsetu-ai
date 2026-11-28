import type { Notifications } from '../../types/api'
import { snapshotActor, type ActorSnapshot } from '../actor'
import {
  ACTION_KINDS,
  API_BASE,
  type ActionKind,
  type ActionRequest,
  type Clock,
  type ConfirmResponse,
  type Earnings,
  type ErrorEnvelope,
  type Identity,
  type IdentityList,
  type InterpretRequest,
  type InterpretResponse,
  type JobDetail,
  type JobList,
  type MatchList,
  type Proposal,
  type WorkerProfile,
} from '../../types/api'
import { ApiRequestError } from './errors'

type Auth = 'public' | 'private'

const DEFAULT_FETCH_MS = 8_000
const DEFAULT_BODY_MS = 4_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPaise(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

function isProposal(value: unknown): value is Proposal {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.kind === 'string' &&
    typeof value.summary === 'string' &&
    typeof value.expires_at === 'string' &&
    (value.target_version === null || typeof value.target_version === 'number') &&
    isRecord(value.payload)
  )
}

function parseError(status: number, body: unknown): ApiRequestError {
  if (isRecord(body) && isRecord(body.error) && typeof body.error.code === 'string') {
    const envelope = body as ErrorEnvelope
    const details = Array.isArray(envelope.error.details) ? envelope.error.details : []
    return new ApiRequestError(status, envelope.error.code, envelope.error.message || 'Request failed.', details)
  }
  if (status === 502 || status === 503 || status === 504) {
    return new ApiRequestError(status, 'not_ready', 'KaamSetu is not reachable right now.', [], true)
  }
  return new ApiRequestError(status, 'bad_response', 'The server returned an unexpected response.')
}

export type ClientDeadlines = {
  fetchMs?: number
  bodyMs?: number
}

export class KaamSetuClient {
  constructor(
    private readonly getActor: () => Identity | null,
    private readonly base = API_BASE,
    private readonly deadlines: ClientDeadlines = {},
  ) {}

  ready(): Promise<{ status: 'ready' }> {
    return this.request('/ready', {
      auth: 'public',
      fetchMs: this.deadlines.fetchMs ?? 4_000,
      bodyMs: this.deadlines.bodyMs ?? 2_000,
    })
  }

  clock(): Promise<Clock> {
    return this.request('/time', { auth: 'public' })
  }

  identities(): Promise<IdentityList> {
    return this.request('/demo/identities', { auth: 'public' })
  }

  profile(workerId: string, auth: Auth): Promise<WorkerProfile> {
    return this.request(`/workers/${encodeURIComponent(workerId)}/profile`, { auth })
  }

  jobs(cursor?: string, actor?: ActorSnapshot): Promise<JobList> {
    return this.request(`/jobs${query({ limit: 20, cursor })}`, { auth: 'private', actor })
  }

  job(jobId: string, actor?: ActorSnapshot): Promise<JobDetail> {
    return this.request(`/jobs/${encodeURIComponent(jobId)}`, { auth: 'private', actor })
  }

  matches(jobId: string): Promise<MatchList> {
    return this.request(`/jobs/${encodeURIComponent(jobId)}/matches`, { auth: 'private' })
  }

  notifications(actor?: ActorSnapshot): Promise<Notifications> {
    return this.request('/notifications', { auth: 'private', actor })
  }

  earnings(cursor?: string, actor?: ActorSnapshot): Promise<Earnings> {
    return this.request(`/earnings${query({ limit: 20, cursor })}`, { auth: 'private', actor })
  }

  interpret(body: InterpretRequest, idempotencyKey: string, actor?: ActorSnapshot): Promise<InterpretResponse> {
    return this.request('/voice/interpret', { auth: 'private', method: 'POST', body, idempotencyKey, actor })
  }

  propose(body: ActionRequest, idempotencyKey: string, actor?: ActorSnapshot): Promise<{ type: 'proposal'; proposal: Proposal }> {
    return this.request('/action-proposals', { auth: 'private', method: 'POST', body, idempotencyKey, actor })
  }

  confirm(proposalId: string, idempotencyKey: string, actor?: ActorSnapshot): Promise<ConfirmResponse> {
    return this.request(`/action-proposals/${encodeURIComponent(proposalId)}/confirm`, {
      auth: 'private',
      method: 'POST',
      body: { confirmed: true },
      idempotencyKey,
      actor,
    })
  }

  private captureActor(explicit?: ActorSnapshot): ActorSnapshot {
    if (explicit) return { role: explicit.role, id: explicit.id }
    const actor = snapshotActor(this.getActor())
    if (!actor) throw new ApiRequestError(401, 'invalid_identity', 'Choose a demo identity first.')
    return actor
  }

  private async request<T>(path: string, options: RequestOptions): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (options.body !== undefined) headers['Content-Type'] = 'application/json'
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey
    if (options.auth === 'private') {
      const actor = this.captureActor(options.actor)
      headers['X-Demo-Role'] = actor.role
      headers['X-Demo-Actor-Id'] = actor.id
    }

    const fetchMs = options.fetchMs ?? this.deadlines.fetchMs ?? DEFAULT_FETCH_MS
    const bodyMs = options.bodyMs ?? this.deadlines.bodyMs ?? DEFAULT_BODY_MS
    const controller = new AbortController()
    const fetchTimer = setTimeout(() => controller.abort(), fetchMs)
    let response: Response
    try {
      response = await fetch(`${this.base}${path}`, {
        method: options.method ?? 'GET',
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        cache: 'no-store',
        signal: controller.signal,
      })
    } catch (error) {
      if (isAbortError(error)) {
        throw new ApiRequestError(0, 'network_error', 'KaamSetu did not answer before the deadline.', [], true)
      }
      throw new ApiRequestError(0, 'network_error', 'The connection dropped before KaamSetu answered.', [], true)
    } finally {
      clearTimeout(fetchTimer)
    }

    const text = await readBody(response, bodyMs)
    const route = path.split('?')[0] ?? path
    if (!response.ok) {
      const parsed = text ? parseJson(text) : null
      throw parseError(response.status, parsed)
    }
    const parsed = parseSuccessBody(text, response.status)
    assertSuccess(route, parsed)
    return parsed as T
  }
}

type RequestOptions = {
  auth: Auth
  method?: 'GET' | 'POST'
  body?: unknown
  idempotencyKey?: string
  actor?: ActorSnapshot
  fetchMs?: number
  bodyMs?: number
}

function query(params: { limit?: number; cursor?: string }): string {
  const search = new URLSearchParams()
  if (params.limit !== undefined) search.set('limit', String(params.limit))
  if (params.cursor) search.set('cursor', params.cursor)
  const value = search.toString()
  return value ? `?${value}` : ''
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

/** A success status with a missing or non-JSON body is not a successful business result. */
export function parseSuccessBody(text: string, status: number): unknown {
  if (!text.trim()) {
    throw new ApiRequestError(status, 'bad_response', 'The server returned an unexpected response.', [], true)
  }
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new ApiRequestError(status, 'bad_response', 'The server returned an unexpected response.', [], true)
  }
}

export function assertReadyEnvelope(value: unknown): { status: 'ready' } {
  if (!isRecord(value) || value.status !== 'ready') {
    throw new ApiRequestError(200, 'bad_response', 'KaamSetu did not confirm it is ready.', [], true)
  }
  return { status: 'ready' }
}

export function assertConfirmEnvelope(value: unknown): ConfirmResponse {
  if (!isRecord(value) || typeof value.proposal_id !== 'string' || value.proposal_id.length === 0) {
    throw new ApiRequestError(200, 'bad_response', 'The server returned an unexpected confirmation.', [], true)
  }
  if (typeof value.kind !== 'string' || !(ACTION_KINDS as readonly string[]).includes(value.kind)) {
    throw new ApiRequestError(200, 'bad_response', 'The server returned an unexpected confirmation.', [], true)
  }
  if (!isRecord(value.result)) {
    throw new ApiRequestError(200, 'bad_response', 'The server returned an unexpected confirmation.', [], true)
  }
  return {
    proposal_id: value.proposal_id,
    kind: value.kind as ActionKind,
    result: value.result,
  }
}

function assertSuccess(route: string, value: unknown): void {
  if (route === '/ready') {
    assertReadyEnvelope(value)
    return
  }
  if (route === '/voice/interpret' || route === '/action-proposals') {
    assertInterpret(value)
    return
  }
  if (route.endsWith('/confirm')) {
    assertConfirmEnvelope(value)
    return
  }
  if (route === '/earnings') {
    assertEarnings(value)
    return
  }
  if (/^\/jobs\/[^/]+$/.test(route)) {
    assertJob(value)
  }
}

function assertInterpret(value: unknown): void {
  if (!isRecord(value) || typeof value.type !== 'string') {
    throw new ApiRequestError(200, 'bad_response', 'The server returned an unexpected response.', [], true)
  }
  if (value.type === 'proposal') {
    if (!isProposal(value.proposal)) {
      throw new ApiRequestError(200, 'bad_response', 'The server returned an unexpected proposal.', [], true)
    }
    return
  }
  if (value.type === 'clarification') {
    if (typeof value.field !== 'string' || typeof value.prompt !== 'string') {
      throw new ApiRequestError(200, 'bad_response', 'The server returned an unexpected response.', [], true)
    }
    return
  }
  if (value.type === 'read_result') {
    if (
      value.kind !== 'read_outstanding' ||
      !isRecord(value.data) ||
      !isPaise(value.data.outstanding_paise) ||
      typeof value.speech_text !== 'string'
    ) {
      throw new ApiRequestError(200, 'bad_response', 'The server returned an unexpected response.', [], true)
    }
    return
  }
  throw new ApiRequestError(200, 'bad_response', 'The server returned an unexpected response.', [], true)
}

function assertEarnings(value: unknown): void {
  if (
    !isRecord(value) ||
    !isPaise(value.outstanding_paise) ||
    !isPaise(value.net_cash_paise) ||
    !Array.isArray(value.items)
  ) {
    throw new ApiRequestError(200, 'bad_response', 'The server returned an unexpected balance.', [], true)
  }
}

function assertJob(value: unknown): void {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.status !== 'string') {
    throw new ApiRequestError(200, 'bad_response', 'The server returned an unexpected job.', [], true)
  }
  if (value.outstanding_paise !== null && !isPaise(value.outstanding_paise)) {
    throw new ApiRequestError(200, 'bad_response', 'The server returned an unexpected job.', [], true)
  }
}

async function readBody(response: Response, bodyMs: number): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      response.text(),
      new Promise<string>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new ApiRequestError(0, 'network_error', 'KaamSetu did not finish the response before the deadline.', [], true),
          )
        }, bodyMs)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}
