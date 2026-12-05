import { propertyEuro, propertyPortfolio, type PropertyPortfolioState } from './propertyPortfolio'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { createMMKV, type MMKV } from 'react-native-mmkv'
import { useRothbitWallet } from './useRothbitWallet'
import { useWalletConfiguration } from './RothbitWdkProvider'
import { resolveSummaryUsdt, resolveSummaryXaut } from './walletConfig'
import { fetchSummaryMarket, observeSummaryMarket } from './summaryMarket'
import { observeAutomaticBalance } from '../frontend/automaticBalance'
import { availableCryptoTotal, calculateSummary, encodeSummary, restoreSummary, staleBalances, staleSummary, verifySummaryAddress,
    quantityText, formatRatio, holdingMarketText, totalMarketText, FIXED_BALANCES, type SummaryStatus, type SummaryAsset, type WalletSummary } from '../frontend/walletSummary'


let storage: MMKV | undefined
function cache() {

    storage ??= createMMKV({ id: 'rothbit-wallet-summary-ethereum-v3' })
    return storage
}


// Una sola istanza nella Home alimenta anche i dettagli, senza letture aggiuntive nei modali.
export function useWalletSummary(realEstate: PropertyPortfolioState, accountIndex = 0, revision = 0) {

    const wallet = useRothbitWallet(accountIndex)
    const configuration = useWalletConfiguration()
    const identity = JSON.stringify([wallet.activeWalletId, configuration.network, accountIndex,
        configuration.walletConfig?.bitcoin ?? null,
        configuration.walletConfig?.ethereum?.provider ?? null,
        configuration.walletConfig?.ethereum?.proxyUrl ?? null,
        configuration.walletConfig?.ethereum?.usdtAddress ?? null, configuration.walletConfig?.ethereum?.pools ?? null], (_, value) => typeof value === 'bigint' ? value.toString() : value)
    const current = useRef({ wallet, configuration, identity, realEstate })
    current.current = { wallet, configuration, identity, realEstate }
    const model = useMemo(() => {
        let saved: string | undefined
        try { saved = cache().getString(identity) } catch {}
        const summary = restoreSummary(saved)
        summary.xaut ??= { balanceStatus: 'unavailable', quoteStatus: 'unavailable' }
        return { summary }
    }, [identity])
    const calculate = (summary: WalletSummary) => {
        const property = current.current.realEstate
        const liquidity = property.liquidities?.find(item => item.account.toLowerCase() === current.current.wallet.ethereumAccount.address?.toLowerCase() &&
            item.usdt.toLowerCase() === summary.usdt.token?.toLowerCase())
        if (liquidity) {
            summary = { ...summary, usdt: { ...summary.usdt, quantity: liquidity.balanceUSDT, balanceAt: property.liquidityAt,
                balanceStatus: property.liquidityReady ? 'ready' : 'stale' } }
        }
        const euro = propertyEuro(property.valueUsd, summary.usdt.quote?.price)
        const status = property.status === 'ready' && euro &&
            (property.valueUsd?.numerator === 0n || summary.usdt.quoteStatus === 'ready') ? 'ready'
            : euro ? 'stale' : 'unavailable'
        const valued = calculateSummary(summary, euro, status, property.timestamp)
        return { ...valued, realEstateAddress: valued.realEstate
            ? current.current.wallet.ethereumAccount.address ?? summary.realEstateAddress : undefined }
    }
    const [, redraw] = useState(0)
    const [active, setActive] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive')
    const gates = useRef({ bitcoin: { busy: false }, usdt: { busy: false }, xaut: { busy: false }, market: { busy: false } })
    const unlocked = wallet.walletStatus === 'UNLOCKED' && Boolean(wallet.activeWalletId)
    const bitcoinReady = Boolean(wallet.bitcoinAccount.account)
    const ethereumReady = Boolean(wallet.ethereumAccount.account) && !wallet.configurationError
    const bitcoinAddress = bitcoinReady ? wallet.bitcoinAccount.address : undefined
    const ethereumAddress = ethereumReady ? wallet.ethereumAccount.address : undefined

    // L'indirizzo disponibile invalida la cache prima che la UI possa mostrarla.
    model.summary = verifySummaryAddress(verifySummaryAddress(model.summary, 'bitcoin', bitcoinAddress ?? undefined), 'usdt', ethereumAddress ?? undefined)
    model.summary = verifySummaryAddress(model.summary, 'xaut', ethereumAddress ?? undefined)

    useEffect(() => {
        const subscription = AppState.addEventListener('change', state => setActive(state === 'active'))
        return () => subscription.remove()
    }, [])

    useEffect(() => {

        let stopped = false
        const controller = new AbortController()
        const valid = () => !stopped && current.current.identity === identity && current.current.wallet.walletStatus === 'UNLOCKED'
        const publish = (summary: WalletSummary) => {
            if (!valid()) return
            model.summary = calculate(summary)
            try { cache().set(identity, encodeSummary(model.summary)) } catch {}
            redraw(value => value + 1)
        }
        model.summary = staleBalances(model.summary)
        try { if (wallet.activeWalletId) cache().set(identity, encodeSummary(model.summary)) } catch {}
        redraw(value => value + 1)
        if (!active || !unlocked) return

        const observe = (asset: 'bitcoin' | 'usdt' | 'xaut', ready: boolean) => {
            if (!ready) return () => {}
            return observeAutomaticBalance(async () => {
                const session = current.current
                const operations = asset === 'bitcoin' ? session.wallet.bitcoin : session.wallet.ethereum
                const address = await operations.getAddress()
                if (!valid()) throw new Error('Sessione precedente')
                publish(verifySummaryAddress(model.summary, asset, address))
                let token: string | undefined
                let decimals: number | undefined
                if (asset === 'usdt' || asset === 'xaut') {
                    const resolved = await (asset === 'usdt' ? resolveSummaryUsdt : resolveSummaryXaut)(session.configuration.network, session.configuration.walletConfig,
                        { signal: controller.signal })
                    token = resolved.address; decimals = resolved.decimals
                    if (!valid()) throw new Error('Sessione precedente')
                    if (model.summary[asset]?.token && model.summary[asset]?.token?.toLowerCase() !== token.toLowerCase()) {
                        publish({ ...model.summary, [asset]: { balanceStatus: 'unavailable', quoteStatus: 'unavailable' },
                            total: undefined, totalAt: undefined, totalMovement: undefined, totalStatus: 'unavailable' })
                    }
                }
                const quantity = asset === 'bitcoin' ? await session.wallet.bitcoin.getBalance()
                    : await session.wallet.ethereum.getTokenBalance(token!)
                if (quantity < 0n) throw new Error('Saldo negativo')
                if (!valid()) throw new Error('Sessione precedente')
                // La pubblicazione del risultato è affidata all'observer, che scarta le sessioni terminate.
                pending[asset] = { address, token, decimals }
                return quantity
            }, update => {
                const existing = model.summary[asset]
                publish({ ...model.summary, [asset]: update.status === 'ready'
                    ? { ...existing, ...pending[asset], quantity: update.value, balanceAt: Date.now(), balanceStatus: 'ready' }
                    : { ...existing, balanceStatus: existing?.quantity === undefined ? 'unavailable' : 'stale' } })
            }, gates.current[asset])
        }
        const pending: Record<string, { address: string; token?: string; decimals?: number }> = {}
        const stopBitcoin = observe('bitcoin', bitcoinReady)
        const stopUsdt = observe('usdt', ethereumReady)
        const stopXaut = observe('xaut', ethereumReady)
        return () => { stopped = true; controller.abort(); stopBitcoin(); stopUsdt(); stopXaut() }
    }, [model, identity, active, unlocked, bitcoinReady, ethereumReady, bitcoinAddress, ethereumAddress, revision])

    // I prezzi sono pubblici: non richiedono account WDK o sblocco del wallet.
    useEffect(() => {

        if (!active) return
        return observeSummaryMarket(fetchSummaryMarket, quotes => {
            const update = (asset: 'bitcoin' | 'usdt'): SummaryAsset => ({ ...model.summary[asset],
                ...(quotes ? { quote: quotes[asset], quoteAt: Date.now(), quoteStatus: 'ready' as const }
                    : { quoteStatus: model.summary[asset].quote ? 'stale' as const : 'unavailable' as const }) })
            if (current.current.identity !== identity) return
            model.summary = calculate({ ...model.summary, bitcoin: update('bitcoin'), usdt: update('usdt'),
                xaut: quotes?.xaut ? { ...model.summary.xaut!, quote: quotes.xaut, quoteAt: Date.now(), quoteStatus: 'ready' }
                    : { ...model.summary.xaut!, quoteStatus: model.summary.xaut?.quote ? 'stale' : 'unavailable' } })
            try { cache().set(identity, encodeSummary(model.summary)) } catch {}
            redraw(value => value + 1)
        }, gates.current.market)
    }, [model, identity, active, revision])

    // Il totale si ricalcola anche quando cambia soltanto il saldo o il valore Property.
    model.summary = calculate(model.summary)
    useEffect(() => {
        try { if (wallet.activeWalletId) cache().set(identity, encodeSummary(model.summary)) } catch {}
    }, [model, identity, realEstate.status, realEstate.timestamp])
    const summary = !active ? staleSummary(model.summary) : unlocked ? model.summary : staleBalances(model.summary)

    const display = (asset: SummaryAsset, decimals: number, symbol: string) => {
        const status = asset.balanceStatus === 'ready' && asset.quoteStatus === 'ready' ? 'ready'
            : asset.quantity !== undefined || asset.quote ? 'stale' : 'unavailable'
        const timestamp = asset.balanceAt && asset.quoteAt ? Math.min(asset.balanceAt, asset.quoteAt) : asset.balanceAt ?? asset.quoteAt
        return { ...asset, status, timestamp,
            quantityText: quantityText(asset.quantity, decimals) + ' ' + symbol,
            euroText: asset.euro ? formatRatio(asset.euro) : '—',
            variation: holdingMarketText(asset.quote, asset.quantity, decimals),
            trend: asset.quote && asset.quote.change.numerator > 0n ? 'positive' as const
                : asset.quote && asset.quote.change.numerator < 0n ? 'negative' as const : 'neutral' as const,
            notice: status === 'ready' ? '' : 'Non aggiornato' }
    }
    const propertyEur = propertyEuro(realEstate.valueUsd, summary.usdt.quote?.price) ?? summary.realEstate
    const propertyStatus: SummaryStatus = active && unlocked && realEstate.status === 'ready' && propertyEur &&
        (realEstate.valueUsd?.numerator === 0n || summary.usdt.quoteStatus === 'ready') ? 'ready'
        : propertyEur ? 'stale' : 'unavailable'
    const propertyNotice = !configuration.walletConfig?.ethereum?.pools?.length ? 'Configurazione immobili Ethereum mancante'
        : active && unlocked && realEstate.status === 'ready' && realEstate.valueUsd && realEstate.valueUsd.numerator !== 0n && summary.usdt.quoteStatus !== 'ready'
            ? 'Cambio EUR non aggiornato'
        : propertyStatus === 'ready' && !realEstate.pending ? '' : 'Non aggiornato'
    const partialTotal = summary.total ? undefined : availableCryptoTotal(summary)
    const total = summary.total ?? partialTotal?.value
    const movement = summary.totalMovement ?? partialTotal?.movement
    const totalStatus = summary.total ? summary.totalStatus : partialTotal ? 'stale' : 'unavailable'
    return { realEstate: { value: propertyEur, euroText: propertyEur ? formatRatio(propertyEur) : '—', status: propertyStatus,
            notice: propertyNotice, timestamp: realEstate.timestamp ?? summary.realEstateAt,
            portfolio: propertyPortfolio(realEstate, summary.usdt.quote?.price, propertyNotice) }, bitcoin: display(summary.bitcoin, 8, 'BTC'), usdt: display(summary.usdt, 6, 'USDT'),
        ...FIXED_BALANCES,
        xaut: display(summary.xaut!, summary.xaut?.decimals ?? (configuration.network === 'testnet' ? 18 : 6), 'XAUT'),
        network: configuration.network,
        total: { value: total, euroText: total ? formatRatio(total) : '—', partial: Boolean(partialTotal),
            variation: totalMarketText(movement),
            trend: movement && movement.amount.numerator > 0n ? 'positive' as const
                : movement && movement.amount.numerator < 0n ? 'negative' as const : 'neutral' as const,
            status: totalStatus, timestamp: summary.totalAt ?? partialTotal?.timestamp,
            notice: totalStatus === 'ready' ? '' : 'saldo non aggiornato, attendi qualche minuto' } }
}
