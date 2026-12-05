// Frontend display models, independent of SDK asset types. Monetary values are USD.
export type PropertyHolding = {
  id: string
  code: string
  sharePercent: number
  valueUsd: number
  address: string
  valueText?: string
  tokenBalance?: bigint
  tokenSupply?: bigint
  propertyValue?: bigint
  valueEuro?: import('./walletSummary').Ratio
  notice?: string
}
export type FundHolding = {
  id: string; code: string; valueUsd: number
  address?: string; pool?: string; tokenBalance?: bigint; tokenSupply?: bigint; fundValue?: bigint
  valueEuro?: import('./walletSummary').Ratio; valueText?: string; notice?: string
}
export type LiquidityHolding = {
  valueText?: string
  positionText?: string
  notice?: string
  id: string
  baseToken: string
  propertyToken: string
  initialValueUsd: number
  currentValueUsd: number
}
export type RealEstatePortfolio = {
  'my-properties': readonly PropertyHolding[]
  'real-estate-funds': readonly FundHolding[]
  'liquidity-mining': readonly LiquidityHolding[]
}

export function abbreviatePropertyAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 5)}...${address.slice(-3)}` : address
}

export function liquidityYieldPercent(initial: number, current: number): number | null {
  if (initial <= 0 || !Number.isFinite(initial) || !Number.isFinite(current)) return null
  const result = ((current - initial) / initial) * 100
  return Number.isFinite(result) ? result : null
}

export type OwnedRealEstateToken = {
  id: string
  mode: 'funds' | 'single-property'
  code: string
  valueUsd: number
  propertyAddress: string
}

export function ownedRealEstateTokens(portfolio: RealEstatePortfolio): OwnedRealEstateToken[] {
  return [
    ...portfolio['real-estate-funds'].map((item): OwnedRealEstateToken => ({
      id: item.id, mode: 'funds', code: item.code, valueUsd: item.valueUsd, propertyAddress: ''
    })),
    ...portfolio['my-properties'].map((item): OwnedRealEstateToken => ({
      id: item.id, mode: 'single-property', code: item.code, valueUsd: item.valueUsd,
      propertyAddress: item.address
    }))
  ]
}

export function ownedRealEstateTokenKey(token: Pick<OwnedRealEstateToken, 'id' | 'mode'>): string {
  return `${token.mode}:${token.id}`
}
