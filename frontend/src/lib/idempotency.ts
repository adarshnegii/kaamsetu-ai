export class SecureIdError extends Error {
  constructor() {
    super(
      'This browser cannot create a secure confirmation id. Open the demo at http://localhost and try again. Nothing was saved.',
    )
    this.name = 'SecureIdError'
  }
}

export function createIdempotencyKey(): string {
  const cryptoApi = globalThis.crypto
  if (!cryptoApi || typeof cryptoApi.randomUUID !== 'function') throw new SecureIdError()
  try {
    return cryptoApi.randomUUID()
  } catch {
    throw new SecureIdError()
  }
}

/** Reuse a key only for a network retry of the same operation. */
export function resolveIdempotencyKey(existing: string | null, retry: boolean): string {
  if (retry && existing) return existing
  return createIdempotencyKey()
}
