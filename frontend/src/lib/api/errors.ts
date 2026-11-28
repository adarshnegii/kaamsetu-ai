import type { ApiErrorDetail } from '../../types/api'

export class ApiRequestError extends Error {
  readonly status: number
  readonly code: string
  readonly details: ApiErrorDetail[]
  readonly network: boolean

  constructor(status: number, code: string, message: string, details: ApiErrorDetail[] = [], network = false) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = code
    this.details = details
    this.network = network
  }
}

export function isApiError(error: unknown): error is ApiRequestError {
  return error instanceof ApiRequestError
}

export function isRetryableError(error: unknown): boolean {
  if (!(error instanceof ApiRequestError)) return true
  if (error.network) return true
  return error.status === 500 || error.status === 502 || error.status === 503 || error.status === 504
}

/** A 409 means the business record moved. Refresh it; do not invent a replacement proposal. */
export function shouldRefreshAfterError(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status === 409
}

export function humanApiError(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.details.length > 0) {
      return error.details.map((detail) => detail.message).join(' ')
    }
    return error.message
  }
  if (error instanceof Error && error.message) return error.message
  return 'Something went wrong. Please try again.'
}
