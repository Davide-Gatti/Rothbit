export function parseSellAmount(value: string, decimals: number, precision = decimals): string | null {

    const text = value.trim().replace(',', '.')
    if (!Number.isSafeInteger(decimals) || decimals < 0 || decimals > 18 || !/^\d{1,10}(?:\.\d+)?$/.test(text)) return null
    const [whole, fraction = ''] = text.split('.')
    if (!Number.isInteger(precision) || precision < 0 || precision > decimals || fraction.length > precision) return null
    const amount = BigInt(whole + fraction.padEnd(decimals, '0'))
    return amount > 0n ? amount.toString() : null
}


export function formatSellAmount(value: string, decimals: number) {

    const digits = value.padStart(decimals + 1, '0')
    return decimals ? digits.slice(0, -decimals) + ',' + digits.slice(-decimals) : digits
}
