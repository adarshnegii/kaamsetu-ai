const WHOLE_RUPEE = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })

/** Format integer paise as INR. Whole rupees omit decimals; other amounts use two digits. */
export function formatInr(paise: number): string {
  if (!Number.isInteger(paise)) {
    throw new Error('Money must be integer paise.')
  }
  const sign = paise < 0 ? '-' : ''
  const absolute = Math.abs(paise)
  const rupees = Math.trunc(absolute / 100)
  const fraction = absolute % 100
  const grouped = WHOLE_RUPEE.format(rupees)
  if (fraction === 0) return `${sign}₹${grouped}`
  return `${sign}₹${grouped}.${String(fraction).padStart(2, '0')}`
}

/** Parse a rupee string to paise without floating point. Returns null when invalid. */
export function rupeesToPaise(input: string, allowZero = false): number | null {
  const trimmed = input.trim()
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(trimmed)) return null
  const [whole, fraction = ''] = trimmed.split('.')
  if (whole === undefined) return null
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(paise) || (!allowZero && paise === 0) || paise > 100_000_000) return null
  return paise
}
