export async function pollUntilReady(input: {
  check: () => Promise<void>
  sleep: (ms: number) => Promise<void>
  now: () => number
  deadlineMs: number
  isCancelled: () => boolean
}): Promise<'ready' | 'unavailable'> {
  const deadline = input.now() + input.deadlineMs
  while (!input.isCancelled() && input.now() < deadline) {
    try {
      await input.check()
      if (input.isCancelled()) return 'unavailable'
      return 'ready'
    } catch {
      if (input.isCancelled()) return 'unavailable'
      const remaining = deadline - input.now()
      if (remaining <= 0) break
      await input.sleep(Math.min(1_500, remaining))
    }
  }
  return 'unavailable'
}

/** A reconnect always rechecks readiness, including when the last probe succeeded. */
export function readinessActionOnReconnect(): { recheck: true } {
  return { recheck: true }
}
