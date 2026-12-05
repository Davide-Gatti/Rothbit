export function validateCheckoutUrl(raw: string, environment: 'sandbox' | 'production', direction: 'buy' | 'sell' = 'buy') {

    try {
        const url = new URL(raw)
        const host = direction + (environment === 'sandbox' ? '-sandbox' : '') + '.moonpay.com'
        if (url.protocol !== 'https:' || url.hostname !== host || url.port || url.username || url.password ||
            url.pathname !== '/' || url.hash || url.searchParams.getAll('signature').length !== 1 ||
            !url.searchParams.get('signature') || !url.searchParams.get(direction === 'sell' ? 'refundWalletAddress' : 'walletAddress') ||
            !new RegExp('^pk_' + (environment === 'sandbox' ? 'test' : 'live') + '_[a-zA-Z0-9]+$').test(url.searchParams.get('apiKey') ?? '')) {
            throw new Error()
        }
        // La query deve arrivare a MoonPay con gli stessi byte firmati dal backend.
        return raw
    } catch { throw new Error('Checkout MoonPay non valido. Aggiorna il preventivo.') }
}


export function allowCheckoutNavigation(raw: string) {

    if (raw === 'about:blank') return true
    try {
        const url = new URL(raw)
        return url.protocol === 'https:' && !url.username && !url.password
    } catch { return false }
}


export function isSellCheckoutLocation(raw: string, environment: 'sandbox' | 'production') {

    try {
        const url = new URL(raw)
        if (url.protocol !== 'https:' || url.port || url.username || url.password) return false
        const host = 'sell' + (environment === 'sandbox' ? '-sandbox' : '') + '.moonpay.com'
        // Il checkout MoonPay attuale reindirizza anche gli ordini test a questo percorso.
        return url.hostname === host || (url.hostname === 'buy.moonpay.com' && url.pathname === '/v2/sell')
    } catch { return false }
}
