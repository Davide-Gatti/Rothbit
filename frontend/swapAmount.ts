import { parseSellAmount } from './sellAmount'


export function validateSwapAmount(value: string, maximum: bigint | null, decimals: number) {

    const amount = parseSellAmount(value, decimals)
    const exceedsMaximum = amount != null && maximum != null && BigInt(amount) > maximum
    return { valid: amount != null && maximum != null && !exceedsMaximum, exceedsMaximum }
}
