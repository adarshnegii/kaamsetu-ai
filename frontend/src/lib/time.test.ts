import { describe, expect, it } from 'vitest'
import { eveningWindow, formatBusinessTime, istToUtcIso, slotOnRequestedDay } from './time'

describe('Asia/Kolkata business time', () => {
  it('formats the seeded 15:30 IST clock', () => {
    expect(formatBusinessTime('2030-01-15T10:00:00.000Z')).toMatch(/15 Jan 2030/i)
    expect(formatBusinessTime('2030-01-15T10:00:00.000Z')).toMatch(/3:30/i)
    expect(formatBusinessTime('2030-01-15T10:00:00.000Z')).toContain('IST')
  })

  it('maps today evening onto the normative UTC window', () => {
    expect(istToUtcIso(2030, 1, 15, 17, 0)).toBe('2030-01-15T11:30:00.000Z')
    expect(eveningWindow('2030-01-15T10:00:00.000Z')).toEqual({
      start: '2030-01-15T11:30:00.000Z',
      end: '2030-01-15T14:30:00.000Z',
    })
    expect(slotOnRequestedDay('2030-01-15T11:30:00.000Z', '17:00')).toBe('2030-01-15T11:30:00.000Z')
  })
})
