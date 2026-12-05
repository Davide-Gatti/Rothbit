// Cambio fisso dimostrativo fornito dal prodotto. 1 USDT = 1 USD.
export const USD_PER_EUR = 1.161
export const usdToEur = (value: number): number => value / USD_PER_EUR
export const eurToUsd = (value: number): number => value * USD_PER_EUR
export const formatEur = (value: number): string => new Intl.NumberFormat('it-IT', {
  useGrouping: true, minimumFractionDigits: 2, maximumFractionDigits: 2
}).format(value)
export const formatToken = (value: number): string => new Intl.NumberFormat('it-IT', {
  useGrouping: true, maximumFractionDigits: 8
}).format(value)
export const usdAsEur = (value: number): string => `${formatEur(usdToEur(value))} EUR`
export const SWAP_EUR_PRICES = {
  bitcoin: usdToEur(90_000), usdt: usdToEur(1), xaut: usdToEur(3_000), 'real-estate': 1
} as const
export function estimateSwap(value: string, from: keyof typeof SWAP_EUR_PRICES, to: keyof typeof SWAP_EUR_PRICES): string | null {
  const normalized = value.trim().replace(',', '.')
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null
  const amount = Number(normalized)
  const result = amount * SWAP_EUR_PRICES[from] / SWAP_EUR_PRICES[to]
  if (!Number.isFinite(result) || amount <= 0) return null
  return to === 'real-estate' ? formatEur(result) : formatToken(result)
}
export function liquidityValues(value: string, source: 'usdt' | 'rothbit') {
  const amount = Number(value.replace(/\./g, ''))
  if (!/^\d+(?:\.\d{3})*$/.test(value) || !Number.isFinite(amount)) {
    return { usdt: '', realEstate: '', total: formatEur(0) }
  }
  const eur = source === 'usdt' ? usdToEur(amount) : amount
  return {
    usdt: source === 'usdt' ? value : formatToken(eurToUsd(eur)),
    realEstate: source === 'rothbit' ? value : formatEur(eur),
    total: formatEur(eur * 2)
  }
}
