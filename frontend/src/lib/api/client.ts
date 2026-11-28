import {
  API_BASE,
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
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

export class KaamSetuClient {
  constructor(
    private readonly getActor: () => Identity | null,
    private readonly base = API_BASE,
  ) {}

  ready(): Promise<{ status: string }> {
    return this.request('/ready', { auth: 'public' })
  }

  clock(): Promise<Clock> {
    return this.request('/demo/clock', { auth: 'public' })
  }

  identities(): Promise<IdentityList> {
    return this.request('/demo/identities', { auth: 'public' })
  }

  profile(workerId: string, auth: Auth): Promise<WorkerProfile> {
    return this.request(`/workers/${encodeURIComponent(workerId)}/profile`, { auth })
  }

  jobs(cursor?: string): Promise<JobList> {
    return this.request(`/jobs${query({ limit: 20, cursor })}`, { auth: 'private' })
  }

  job(jobId: string): Promise<JobDetail> {
    return this.request(`/jobs/${encodeURIComponent(jobId)}`, { auth: 'private' })
  }

  matches(jobId: string): Promise<MatchList> {
    return this.request(`/jobs/${encodeURIComponent(jobId)}/matches`, { auth: 'private' })
  }

  earnings(cursor?: string): Promise<Earnings> {
    return this.request(`/earnings${query({ limit: 20, cursor })}`, { auth: 'private' })
  }

  interpret(body: InterpretRequest, idempotencyKey: string): Promise<InterpretResponse> {
    return this.request('/voice/interpret', { auth: 'private', method: 'POST', body, idempotencyKey })
  }

  propose(body: ActionRequest, idempotencyKey: string): Promise<{ type: 'proposal'; proposal: Proposal }> {
    return this.request('/action-proposals', { auth: 'private', method: 'POST', body, idempotencyKey })
  }

  confirm(proposalId: string, idempotencyKey: string): Promise<ConfirmResponse> {
    return this.request(`/action-proposals/${encodeURIComponent(proposalId)}/confirm`, {
      auth: 'private',
      method: 'POST',
      body: { confirmed: true },
      idempotencyKey,
    })
  }

  private async request<T>(path: string, options: RequestOptions): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (options.body !== undefined) headers['Content-Type'] = 'application/json'
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey
    if (options.auth === 'private') {
      const actor = this.getActor()
      if (!actor) {
        throw new ApiRequestError(401, 'invalid_identity', 'Choose a demo identity first.')
      }
      headers['X-Demo-Role'] = actor.role
      headers['X-Demo-Actor-Id'] = actor.id
    }

    let response: Response
    try {
      response = await fetch(`${this.base}${path}`, {
        method: options.method ?? 'GET',
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        cache: 'no-store',
      })
    } catch {
      throw new ApiRequestError(0, 'network_error', 'The connection dropped before KaamSetu answered.', [], true)
    }

    const text = await response.text()
    const parsed: unknown = text ? parseJson(text) : null
    if (!response.ok) throw parseError(response.status, parsed)
    if (path === '/voice/interpret' || path === '/action-proposals') {
      assertInterpret(parsed)
    }
    return parsed as T
  }
}

type RequestOptions = {
  auth: Auth
  method?: 'GET' | 'POST'
  body?: unknown
  idempotencyKey?: string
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

function assertInterpret(value: unknown): void {
  if (!isRecord(value) || typeof value.type !== 'string') {
    throw new ApiRequestError(200, 'bad_response', 'The server returned an unexpected response.')
  }
  if (value.type === 'proposal' && !isProposal(value.proposal)) {
    throw new ApiRequestError(200, 'bad_response', 'The server returned an unexpected proposal.')
  }
}
