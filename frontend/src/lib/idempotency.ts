export function createIdempotencyKey(): string {
  return crypto.randomUUID()
}

/** Reuse a key only for a network retry of the same operation. */
export function resolveIdempotencyKey(existing: string | null, retry: boolean): string {
  if (retry && existing) return existing
  return createIdempotencyKey()
}
