import { decimalRatio, formatRatio, ratio, type Ratio } from './walletSummary'


// Le risposte visualizzate usano separatori italiani; l'input accetta virgola o punto decimale.
export function swapAmountEuro(value: string, price: Ratio | null, displayed = false): Ratio | null {

    const text = (displayed ? value.replace(/\./g, '') : value).trim().replace(',', '.')
    if (!text) return ratio(0n)
    if (!/^\d{1,38}(?:\.\d{1,18})?$/.test(text)) return null
    const amount = decimalRatio(text)
    if (amount.numerator === 0n) return ratio(0n)
    if (!price || price.numerator <= 0n || price.denominator <= 0n) return null
    return ratio(amount.numerator * price.numerator, amount.denominator * price.denominator)
}


export function swapFundEuroPrice(supply: bigint | undefined, value: bigint | undefined, euroPerUsd: Ratio | null): Ratio | null {

    if (!supply || supply <= 0n || !value || value <= 0n || !euroPerUsd || euroPerUsd.numerator <= 0n || euroPerUsd.denominator <= 0n) return null
    return ratio(value * euroPerUsd.numerator, supply * euroPerUsd.denominator)
}


export function swapEuroText(value: Ratio | null) {

    return value ? '≈ ' + formatRatio(value) + ' EUR' : '— EUR'
}
