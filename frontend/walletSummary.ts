export type Ratio = { numerator: bigint; denominator: bigint }
export type SummaryStatus = 'ready' | 'stale' | 'unavailable'
export type MarketQuote = { price: Ratio; change: Ratio; delta: Ratio }
export type TotalMovement = { amount: Ratio; change?: Ratio }
export type SummaryAsset = {
    quantity?: bigint; decimals?: number; address?: string; token?: string; balanceAt?: number; quoteAt?: number
    balanceStatus: SummaryStatus; quoteStatus: SummaryStatus; quote?: MarketQuote; euro?: Ratio
}
export type WalletSummary = {
    bitcoin: SummaryAsset; usdt: SummaryAsset
    xaut?: SummaryAsset
    realEstate?: Ratio; realEstateAt?: number; realEstateAddress?: string
    total?: Ratio; totalAt?: number; totalStatus: SummaryStatus; totalMovement?: TotalMovement
}


// Le quantità e i rapporti restano interi; l'arrotondamento avviene soltanto a video.
export function ratio(numerator: bigint, denominator = 1n): Ratio {

    if (denominator <= 0n) throw new Error('Denominatore non valido')
    let a = numerator < 0n ? -numerator : numerator
    let b = denominator
    while (b) { const remainder = a % b; a = b; b = remainder }
    return { numerator: numerator / (a || 1n), denominator: denominator / (a || 1n) }
}


export function decimalRatio(value: number | string): Ratio {

    const match = String(value).match(/^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i)
    if (!match) throw new Error('Numero decimale non valido')
    const exponent = Number(match[4] ?? 0) - (match[3]?.length ?? 0)
    if (Math.abs(exponent) > 100) throw new Error('Esponente non valido')
    const integer = BigInt(match[1] + match[2] + (match[3] ?? ''))
    return exponent >= 0 ? ratio(integer * 10n ** BigInt(exponent)) : ratio(integer, 10n ** BigInt(-exponent))
}


export function add(a: Ratio, b: Ratio): Ratio {

    return ratio(a.numerator * b.denominator + b.numerator * a.denominator, a.denominator * b.denominator)
}


export function formatRatio(value: Ratio, decimals = 2, trim = false): string {

    const negative = value.numerator < 0n
    const absolute = negative ? -value.numerator : value.numerator
    const units = (absolute * 10n ** BigInt(decimals) * 2n + value.denominator) / (2n * value.denominator)
    const digits = units.toString().padStart(decimals + 1, '0')
    const whole = (decimals ? digits.slice(0, -decimals) : digits).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
    let fraction = decimals ? digits.slice(-decimals) : ''
    if (trim) fraction = fraction.replace(/0+$/, '')
    return (negative && units ? '-' : '') + whole + (fraction ? ',' + fraction : '')
}


export function quantityText(quantity: bigint | undefined, decimals: number): string {

    return quantity === undefined ? '—' : formatRatio(ratio(quantity, 10n ** BigInt(decimals)), decimals, true)
}


export function marketText(quote?: MarketQuote, zeroAmount = false, amount: Ratio | null = quote?.delta ?? null): string {

    if (!quote) return 'Mercato 24h: —' + (zeroAmount ? ' 0,00 EUR' : '')
    const percent = ratio(quote.change.numerator * 100n, quote.change.denominator)
    const sign = quote.change.numerator > 0n ? '+' : ''
    const euro = zeroAmount ? '0,00' : amount
        ? (amount.numerator > 0n ? '+' : '') + formatRatio(amount) : '—'
    return 'Mercato 24h: ' + sign + formatRatio(percent) + '% ' + euro + ' EUR'
}


// Variazione sul saldo attuale, senza conversioni a Number o arrotondamenti intermedi.
export function holdingMarketText(quote: MarketQuote | undefined, quantity: bigint | undefined, decimals: number): string {

    const amount = quote && quantity !== undefined
        ? ratio(quote.delta.numerator * quantity, quote.delta.denominator * 10n ** BigInt(decimals)) : null
    return marketText(quote, false, amount)
}


export function totalMarketText(movement?: TotalMovement): string {

    if (!movement) return '—% — EUR'
    const percent = movement.change ? ratio(movement.change.numerator * 100n, movement.change.denominator) : undefined
    return (percent ? (percent.numerator > 0n ? '+' : '') + formatRatio(percent) : '—') + '% ' +
        (movement.amount.numerator > 0n ? '+' : '') + formatRatio(movement.amount) + ' EUR'
}


export function emptySummary(): WalletSummary {

    const empty = (): SummaryAsset => ({ balanceStatus: 'unavailable', quoteStatus: 'unavailable' })
    return { bitcoin: empty(), usdt: empty(), totalStatus: 'unavailable' }
}


export function staleBalances(summary: WalletSummary): WalletSummary {

    const stale = (asset: SummaryAsset): SummaryAsset => ({ ...asset,
        balanceStatus: asset.quantity === undefined ? 'unavailable' : 'stale' })
    return { ...summary, bitcoin: stale(summary.bitcoin), usdt: stale(summary.usdt),
        ...(summary.xaut ? { xaut: stale(summary.xaut) } : {}),
        totalStatus: summary.total ? 'stale' : 'unavailable' }
}


export function staleSummary(summary: WalletSummary): WalletSummary {

    const balances = staleBalances(summary)
    const stale = (asset: SummaryAsset): SummaryAsset => ({ ...asset,
        quoteStatus: asset.quote ? 'stale' : 'unavailable' })
    return { ...balances, bitcoin: stale(balances.bitcoin), usdt: stale(balances.usdt),
        ...(summary.xaut ? { xaut: { ...balances.xaut!, quoteStatus: summary.xaut.quote ? 'stale' as const : 'unavailable' as const } } : {}) }
}


export function verifySummaryAddress(summary: WalletSummary, asset: 'bitcoin' | 'usdt' | 'xaut', address?: string): WalletSummary {

    const propertyChanged = asset === 'usdt' && summary.realEstateAddress && summary.realEstateAddress !== address
    if (!address || (!propertyChanged && (!summary[asset]?.address || summary[asset]?.address === address))) return summary
    return { ...summary, [asset]: { balanceStatus: 'unavailable', quoteStatus: 'unavailable', address },
        ...(asset === 'usdt' ? { realEstate: undefined, realEstateAt: undefined, realEstateAddress: undefined } : {}),
        total: undefined, totalAt: undefined, totalMovement: undefined, totalStatus: 'unavailable' }
}


export function calculateSummary(summary: WalletSummary, realEstate: Ratio | undefined, realEstateStatus: SummaryStatus = realEstate ? 'ready' : 'unavailable', realEstateAt?: number): WalletSummary {

    if (!realEstate && summary.realEstate) { realEstate = summary.realEstate; realEstateAt = summary.realEstateAt; realEstateStatus = 'stale' }
    const valued = (asset: SummaryAsset, decimals: number): SummaryAsset => ({ ...asset,
        euro: asset.quantity !== undefined && asset.quote
            ? ratio(asset.quantity * asset.quote.price.numerator, 10n ** BigInt(decimals) * asset.quote.price.denominator)
            : undefined })
    const bitcoin = valued(summary.bitcoin, 8)
    const usdt = valued(summary.usdt, 6)
    const xaut = summary.xaut ? valued(summary.xaut, summary.xaut.decimals ?? 6) : undefined
    const assets = [[bitcoin, 8], [usdt, 6], ...(xaut ? [[xaut, xaut.decimals ?? 6] as const] : [])] as const
    const complete = realEstateStatus === 'ready' && Boolean(realEstate) && assets.every(([asset]) =>
        asset.quantity !== undefined && asset.balanceStatus === 'ready' && asset.quoteStatus === 'ready' && Boolean(asset.euro))
    const currentTotal = assets.every(([asset]) => asset.euro) && realEstate
        ? assets.reduce((sum, [asset]) => add(sum, asset.euro!), realEstate) : undefined
    const latest = complete || Boolean(currentTotal && realEstateStatus === 'stale' && (!summary.total ||
        assets.every(([asset]) => asset.balanceStatus === 'ready' && asset.quoteStatus === 'ready')))
    let totalMovement = summary.totalMovement
    const sameTotal = currentTotal && summary.total &&
        currentTotal.numerator * summary.total.denominator === summary.total.numerator * currentTotal.denominator
    if (currentTotal && (latest || (!totalMovement && sameTotal))) {
        const amount = assets.reduce((sum, [asset, decimals]) => add(sum,
            ratio(asset.quantity! * asset.quote!.delta.numerator, 10n ** BigInt(decimals) * asset.quote!.delta.denominator)), ratio(0n))
        const previous = add(currentTotal, ratio(-amount.numerator, amount.denominator))
        const change = previous.numerator > 0n
            ? ratio(amount.numerator * previous.denominator, amount.denominator * previous.numerator)
            : amount.numerator === 0n ? ratio(0n) : undefined
        totalMovement = { amount, change }
    }
    return { ...summary, bitcoin, usdt, ...(xaut ? { xaut } : {}),
        realEstate, realEstateAt,
        total: latest ? currentTotal : summary.total, totalMovement,
        totalAt: latest ? Math.min(...assets.flatMap(([asset]) => [asset.balanceAt!, asset.quoteAt!]), realEstateAt ?? Infinity) : summary.totalAt,
        totalStatus: complete ? 'ready' : latest || summary.total ? 'stale' : 'unavailable' }
}


// Il subtotale crypto non attribuisce un valore agli immobili ancora non verificati.
export function availableCryptoTotal(summary: WalletSummary) {

    const assets = [[summary.bitcoin, 8], [summary.usdt, 6], ...(summary.xaut ? [[summary.xaut, summary.xaut.decimals ?? 6] as const] : [])] as const
    const known = assets.filter(([asset]) => asset.quantity !== undefined && asset.quote &&
        asset.balanceStatus !== 'unavailable' && asset.quoteStatus !== 'unavailable')
    if (!known.length) return undefined
    const value = known.reduce((sum, [asset, decimals]) => add(sum,
        ratio(asset.quantity! * asset.quote!.price.numerator, 10n ** BigInt(decimals) * asset.quote!.price.denominator)), ratio(0n))
    const amount = known.reduce((sum, [asset, decimals]) => add(sum,
        ratio(asset.quantity! * asset.quote!.delta.numerator, 10n ** BigInt(decimals) * asset.quote!.delta.denominator)), ratio(0n))
    const previous = add(value, ratio(-amount.numerator, amount.denominator))
    const change = previous.numerator > 0n ? ratio(amount.numerator * previous.denominator,
        amount.denominator * previous.numerator) : amount.numerator === 0n ? ratio(0n) : undefined
    return { value, movement: { amount, change },
        status: known.every(([asset]) => asset.balanceStatus === 'ready' && asset.quoteStatus === 'ready') ? 'ready' as const : 'stale' as const,
        timestamp: Math.min(...known.flatMap(([asset]) => [asset.balanceAt!, asset.quoteAt!])) }
}


export function encodeSummary(summary: WalletSummary): string {

    return JSON.stringify({ version: 1, summary }, (_, value) => typeof value === 'bigint' ? { integer: value.toString() } : value)
}


export function restoreSummary(value?: string): WalletSummary {

    try {
        const payload = JSON.parse(value ?? '', (_, item) => {
            if (item && typeof item === 'object' && Object.keys(item).length === 1 && 'integer' in item) {
                if (typeof item.integer !== 'string' || !/^-?\d{1,200}$/.test(item.integer)) throw new Error()
                return BigInt(item.integer)
            }
            return item
        })
        if (payload.version !== 1) throw new Error()
        const summary = payload.summary as WalletSummary
        const validRatio = (item: Ratio) => typeof item?.numerator === 'bigint' && typeof item?.denominator === 'bigint' && item.denominator > 0n
        const validDate = (date?: number) => date === undefined || (Number.isFinite(date) && date > 0 && date <= Date.now() + 60000)
        if (summary.xaut) summary.xaut.balanceStatus ??= 'unavailable'
        for (const asset of [summary.bitcoin, summary.usdt, ...(summary.xaut ? [summary.xaut] : [])]) {
            if (!asset || (asset.quantity !== undefined && (typeof asset.quantity !== 'bigint' || asset.quantity < 0n || !asset.address || !asset.balanceAt)) ||
                (asset.address !== undefined && typeof asset.address !== 'string') ||
                (asset.token !== undefined && typeof asset.token !== 'string') ||
                (asset.decimals !== undefined && ![6, 18].includes(asset.decimals)) ||
                !validDate(asset.balanceAt) || !validDate(asset.quoteAt) ||
                (asset.quote && (!validRatio(asset.quote.price) || asset.quote.price.numerator <= 0n ||
                    !validRatio(asset.quote.change) || !validRatio(asset.quote.delta) || !asset.quoteAt)) ||
                (asset.euro && !validRatio(asset.euro))) throw new Error()
        }
        if (summary.xaut && (!validDate(summary.xaut.quoteAt) || (summary.xaut.quote &&
            (!validRatio(summary.xaut.quote.price) || summary.xaut.quote.price.numerator <= 0n ||
                !validRatio(summary.xaut.quote.change) || !validRatio(summary.xaut.quote.delta) || !summary.xaut.quoteAt)))) {
            summary.xaut = undefined
        }
        if ((summary.total && (!validRatio(summary.total) || !summary.totalAt)) || !validDate(summary.totalAt)) throw new Error()
        if ((summary.realEstate && (!validRatio(summary.realEstate) || summary.realEstate.numerator < 0n)) ||
            !validDate(summary.realEstateAt) || (summary.realEstateAddress !== undefined && typeof summary.realEstateAddress !== 'string')) throw new Error()
        if (summary.totalMovement && (!summary.total || !validRatio(summary.totalMovement.amount) ||
            (summary.totalMovement.change && !validRatio(summary.totalMovement.change)))) summary.totalMovement = undefined
        return staleSummary(summary)
    } catch { return emptySummary() }
}


export const FIXED_BALANCES = {
    lightning: { quantity: 0n, quantityText: '0 BTC', euroText: '0,00 EUR', status: 'ready' },
    rgb: { quantity: 0n, quantityText: '0 USDT', euroText: '0,00 EUR', status: 'ready' }
} as const
