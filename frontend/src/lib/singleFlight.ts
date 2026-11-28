/** One in-flight operation per key. A second caller joins the first promise and does not start another. */
export function createSingleFlight() {
  const flights = new Map<string, Promise<void>>()

  return function singleFlight(key: string, run: () => Promise<void>): Promise<void> {
    const existing = flights.get(key)
    if (existing) return existing
    const flight = run().finally(() => {
      if (flights.get(key) === flight) flights.delete(key)
    })
    flights.set(key, flight)
    return flight
  }
}
