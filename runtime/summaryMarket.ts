import { decimalRatio, ratio, type MarketQuote } from '../frontend/walletSummary'


// Bitfinex v2: symbol, bid, bid size, ask, ask size, change, relative change, last price.
export function parseSummaryTickers(payload: unknown): { bitcoin: MarketQuote; usdt: MarketQuote; xaut?: MarketQuote } {

    if (!Array.isArray(payload)) throw new Error('Quotazioni non valide')
    const read = (symbol: string, inverse = false): MarketQuote => {
        const matches = payload.filter(row => Array.isArray(row) && row[0] === symbol)
        if (matches.length !== 1) throw new Error('Coppia di mercato non disponibile')
        const row = matches[0]
        if (typeof row[7] !== 'number' || !Number.isFinite(row[7]) || row[7] <= 0 ||
            typeof row[6] !== 'number' || !Number.isFinite(row[6]) || row[6] <= -1) throw new Error('Prezzo non valido')
        const price = decimalRatio(row[7])
        const change = decimalRatio(row[6])
        const previous = change.denominator + change.numerator
        return inverse ? {
            price: ratio(price.denominator, price.numerator),
            change: ratio(-change.numerator, previous),
            delta: ratio(-price.denominator * change.numerator, price.numerator * change.denominator)
        } : {
            price, change,
            delta: ratio(price.numerator * change.numerator, price.denominator * previous)
        }
    }
    const bitcoin = read('tBTCEUR')
    const usdt = read('tEURUST', true)
    let xaut: MarketQuote | undefined
    try {
        // XAUT/EUR = XAUT/USDT × USDT/EUR; anche il confronto 24h usa entrambe le coppie.
        const gold = read('tXAUT:UST')
        const price = ratio(gold.price.numerator * usdt.price.numerator, gold.price.denominator * usdt.price.denominator)
        const growth = ratio((gold.change.denominator + gold.change.numerator) * (usdt.change.denominator + usdt.change.numerator),
            gold.change.denominator * usdt.change.denominator)
        const change = ratio(growth.numerator - growth.denominator, growth.denominator)
        xaut = { price, change,
            delta: ratio(price.numerator * change.numerator, price.denominator * growth.numerator) }
    } catch { /* XAUT indisponibile non nasconde le altre quotazioni. */ }
    return { bitcoin, usdt, xaut }
}


export async function fetchSummaryMarket(signal?: AbortSignal, fetcher = fetch) {

    const response = await fetcher('https://api-pub.bitfinex.com/v2/tickers?symbols=tBTCEUR,tEURUST,tXAUT:UST', { signal })
    if (!response.ok) throw new Error('Quotazioni HTTP ' + response.status)
    return parseSummaryTickers(await response.json())
}


// Una sola richiesta; il timeout annulla l'HTTP e le risposte obsolete vengono ignorate.
export function observeSummaryMarket(read: typeof fetchSummaryMarket,
    publish: (quotes: ReturnType<typeof parseSummaryTickers> | undefined) => void,
    gate: { busy: boolean }, schedule = setTimeout, cancel = clearTimeout) {

    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | undefined
    let failures = 0
    const tick = async () => {
        if (stopped) return
        let delay = 250
        if (!gate.busy) {
            gate.busy = true
            let succeeded = false
            controller = new AbortController()
            const request = controller
            const deadline = schedule(() => { request.abort(); if (!stopped) publish(undefined) }, 15000)
            try {
                const quotes = await read(request.signal)
                if (!stopped && !request.signal.aborted) { publish(quotes); succeeded = true }
            } catch { if (!stopped && !request.signal.aborted) publish(undefined) }
            finally {
                cancel(deadline); gate.busy = false
                if (succeeded) { failures = 0; delay = 60000 }
                else { delay = Math.min(30000, 5000 * 2 ** Math.min(failures, 3)); failures++ }
            }
        }
        if (!stopped) timer = schedule(() => { void tick() }, delay)
    }
    void tick()
    return () => { stopped = true; controller?.abort(); if (timer !== undefined) cancel(timer) }
}
