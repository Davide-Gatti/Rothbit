import { quantityText, formatRatio, type Ratio, type SummaryStatus, type SummaryAsset } from './walletSummary'


export function sendAvailableBalance(asset: string | undefined, network: string | null,
    summary: { bitcoin: Pick<SummaryAsset, 'quantity' | 'balanceStatus'>; usdt: Pick<SummaryAsset, 'quantity' | 'balanceStatus'> },
    onchain?: { euro?: Ratio; status: SummaryStatus }) {

    if (asset === 'real-estate') {
        const euro = onchain?.euro
        return { text: euro ? `${formatRatio(euro)} EUR${onchain?.status === 'ready' ? '' : ' · Non aggiornato'}` : 'Saldo non disponibile',
            maximum: euro && onchain?.status === 'ready' ? euro.numerator * 100n / euro.denominator : null, decimals: 2 }
    }
    if (asset === 'xaut' || (asset === 'bitcoin' && network === 'lightning') || (asset === 'usdt' && network === 'rgb')) {
        return { text: '0 ' + (asset === 'bitcoin' ? 'BTC' : asset === 'usdt' ? 'USDT' : 'XAUT'), maximum: 0n,
            decimals: asset === 'bitcoin' ? 8 : 6 }
    }
    const bitcoin = asset === 'bitcoin' && network === 'blockchain'
    const usdt = asset === 'usdt' && network === 'ethereum'
    const balance = bitcoin ? summary.bitcoin : usdt ? summary.usdt : null
    const decimals = bitcoin ? 8 : 6
    const quantity = balance?.quantity
    const available = quantity !== undefined && quantity >= 0n
    const ready = available && balance?.balanceStatus === 'ready'
    return { text: available ? quantityText(quantity, decimals) + (bitcoin ? ' BTC' : ' USDT') +
        (ready ? '' : ' · Non aggiornato') : 'Saldo non disponibile', maximum: ready ? quantity! : null, decimals }
}
