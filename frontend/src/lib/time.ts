const PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export type KolkataParts = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
}

export function kolkataParts(iso: string): KolkataParts {
  const parts = PARTS.formatToParts(new Date(iso))
  const read = (type: Intl.DateTimeFormatPartTypes) => {
    const value = parts.find((part) => part.type === type)?.value
    if (!value) throw new Error(`Missing ${type} in Asia/Kolkata time.`)
    return Number(value)
  }
  let hour = read('hour')
  if (hour === 24) hour = 0
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour,
    minute: read('minute'),
  }
}

/** Convert a wall-clock time in Asia/Kolkata to a UTC ISO string. IST has no DST. */
export function istToUtcIso(year: number, month: number, day: number, hour: number, minute: number): string {
  const utcMillis = Date.UTC(year, month - 1, day, hour, minute) - 5.5 * 60 * 60 * 1000
  return new Date(utcMillis).toISOString()
}

export function formatBusinessTime(iso: string): string {
  const date = new Date(iso)
  const day = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)
  const time = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date)
  return `${day}, ${time} IST`
}

export function formatKolkataTime(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(iso))
}

export function isSameKolkataDay(left: string, right: string): boolean {
  const a = kolkataParts(left)
  const b = kolkataParts(right)
  return a.year === b.year && a.month === b.month && a.day === b.day
}

export function formatWindow(start: string, end: string, businessNow: string | null): string {
  const sameDay = businessNow !== null && isSameKolkataDay(start, businessNow)
  const range = `${formatKolkataTime(start)} – ${formatKolkataTime(end)} IST`
  if (sameDay) return `Today, ${range}`
  const day = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  }).format(new Date(start))
  return `${day}, ${range}`
}

/** Today 17:00–20:00 in the simulated Asia/Kolkata calendar. */
export function eveningWindow(businessNow: string): { start: string; end: string } {
  const parts = kolkataParts(businessNow)
  return {
    start: istToUtcIso(parts.year, parts.month, parts.day, 17, 0),
    end: istToUtcIso(parts.year, parts.month, parts.day, 20, 0),
  }
}

export function slotOnRequestedDay(requestedStart: string, timeHhMm: string): string | null {
  const match = /^(\d{2}):(\d{2})$/.exec(timeHhMm)
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return null
  const parts = kolkataParts(requestedStart)
  return istToUtcIso(parts.year, parts.month, parts.day, hour, minute)
}

export function isStrictlyAfter(laterIso: string, earlierIso: string): boolean {
  return Date.parse(laterIso) > Date.parse(earlierIso)
}
