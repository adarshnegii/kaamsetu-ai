import { describe, expect, it } from 'vitest'
import { formatInr, rupeesToPaise } from './money'

describe('formatInr', () => {
  it('groups whole rupees and keeps fractional paise', () => {
    expect(formatInr(0)).toBe('₹0')
    expect(formatInr(30000)).toBe('₹300')
    expect(formatInr(10000)).toBe('₹100')
    expect(formatInr(60000)).toBe('₹600')
    expect(formatInr(150)).toBe('₹1.50')
    expect(formatInr(199)).toBe('₹1.99')
    expect(formatInr(100000000)).toBe('₹10,00,000')
    expect(formatInr(-50000)).toBe('-₹500')
  })
})

describe('rupeesToPaise', () => {
  it('converts exact rupee text to integer paise', () => {
    expect(rupeesToPaise('500')).toBe(50000)
    expect(rupeesToPaise('1.5')).toBe(150)
    expect(rupeesToPaise('500.50')).toBe(50050)
    expect(rupeesToPaise('0')).toBeNull()
    expect(rupeesToPaise('10.999')).toBeNull()
    expect(rupeesToPaise('')).toBeNull()
    expect(rupeesToPaise('abc')).toBeNull()
  })
})
