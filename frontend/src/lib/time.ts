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
  if (!isSameKolkataDay(start, end)) return `${formatBusinessTime(start)} – ${formatBusinessTime(end)}`
  if (sameDay) return `Today, ${range}`
  const day = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  }).format(new Date(start))
  return `${day}, ${range}`
}

export function isStrictlyAfter(laterIso: string, earlierIso: string): boolean {
  return Date.parse(laterIso) > Date.parse(earlierIso)
}

export function scheduledInstant(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null
  const [year, month, day] = date.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  if (year === undefined || month === undefined || day === undefined || hour === undefined || minute === undefined) return null
  const iso = istToUtcIso(year, month, day, hour, minute)
  const parts = kolkataParts(iso)
  return parts.year === year && parts.month === month && parts.day === day &&
    parts.hour === hour && parts.minute === minute ? iso : null
}

export function kolkataInputs(iso: string) {
  const { year, month, day, hour, minute } = kolkataParts(iso)
  const two = (value: number) => String(value).padStart(2, '0')
  return { date: `${year}-${two(month)}-${two(day)}`, time: `${two(hour)}:${two(minute)}` }
}
