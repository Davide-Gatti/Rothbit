import { formatRatio, type Ratio } from './walletSummary'


export function swapPercent(value: Ratio | null, signed = false) {

    if (!value) return '—'
    const text = formatRatio(value, 2, true)
    return (signed && value.numerator > 0n && text !== '0' ? '+' : '') + text + '%'
}


export function swapDeltaColor(value: Ratio | null) {

    return !value || value.numerator === 0n ? '#DDF7FF' : value.numerator < 0n ? '#FF5757' : '#39FF14'
}
