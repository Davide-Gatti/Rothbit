export const MIN_EURO_TRADE_CENTS = 2_000

// I campi accettano euro e centesimi, con virgola o punto decimale.
export function parseEuroTradeCents(value: string): number | null {
  const normalized = value.trim().replace(',', '.')
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null
  const [euros, decimals = ''] = normalized.split('.')
  const cents = Number(euros) * 100 + Number(decimals.padEnd(2, '0'))
  return Number.isSafeInteger(cents) ? cents : null
}
