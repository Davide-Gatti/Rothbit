import type { FiatAvailability } from '../runtime/fiatOperations'


export type BuyAvailabilityState =
    | { status: 'loading' }
    | { status: 'error' }
    | { status: 'ready'; value: FiatAvailability }


// Ogni controllo appartiene al wallet corrente; ignora risultati dopo blocco o cambio wallet.
export function observeBuyAvailability(ready: boolean, request: () => Promise<FiatAvailability>,
    publish: (state: BuyAvailabilityState) => void) {

    let cancelled = false
    publish({ status: 'loading' })
    if (ready) void Promise.resolve().then(request).then(value => {
        if (!cancelled) publish({ status: 'ready', value })
    }).catch(() => {
        if (!cancelled) publish({ status: 'error' })
    })
    return () => { cancelled = true }
}


export function buyAssetId(asset: 'bitcoin' | 'btc' | 'usdt' | 'xaut') {

    return asset === 'bitcoin' ? 'btc' : asset
}


export function buyAssetLabel(asset: 'bitcoin' | 'btc' | 'usdt' | 'xaut', value: FiatAvailability | null) {

    const id = buyAssetId(asset)
    if (!value || value.assets[id]) return ''
    return value.reasons[id] === 'sandbox' ? '' : 'Non disponibile'
}
