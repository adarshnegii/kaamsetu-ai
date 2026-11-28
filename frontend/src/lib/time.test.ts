import { describe, expect, it } from 'vitest'
import { formatBusinessTime, formatWindow, scheduledInstant } from './time'

describe('Asia/Kolkata business time', () => {
  it('formats the seeded 15:30 IST clock', () => {
    expect(formatBusinessTime('2030-01-15T10:00:00.000Z')).toMatch(/15 Jan 2030/i)
    expect(formatBusinessTime('2030-01-15T10:00:00.000Z')).toMatch(/3:30/i)
    expect(formatBusinessTime('2030-01-15T10:00:00.000Z')).toContain('IST')
  })

  it('converts an overnight IST window and rejects invalid calendar dates', () => {
    const start = scheduledInstant('2026-11-29', '23:30')
    const end = scheduledInstant('2026-11-30', '00:45')
    expect(start).toBe('2026-11-29T18:00:00.000Z')
    expect(end).toBe('2026-11-29T19:15:00.000Z')
    expect(formatWindow(start!, end!, start)).toMatch(/29 Nov 2026.*30 Nov 2026/)
    expect(scheduledInstant('2026-02-30', '09:00')).toBeNull()
    expect(scheduledInstant('2026-11-29', '24:00')).toBeNull()
  })
})
