import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useRothbitWallet } from '../runtime/useRothbitWallet'
import { useWalletConfiguration } from '../runtime/RothbitWdkProvider'
import { resolveSummaryUsdt } from '../runtime/walletConfig'
import { observeAutomaticBalance } from './automaticBalance'
import { quantityText, formatRatio } from './walletSummary'
import type { PropertyHolding, FundHolding } from './realEstate'


export function useSwapSourceBalance({ asset, network, visible, property, propertyReady, fund, realEstateMode, tokenUnits = false }: {
    tokenUnits?: boolean
    asset: string; network: string | null; visible: boolean; property?: PropertyHolding; propertyReady?: boolean
    fund?: FundHolding; realEstateMode?: 'funds' | 'single-property' | null
}) {

    const wallet = useRothbitWallet()
    const configuration = useWalletConfiguration()
    const [foreground, setForeground] = useState(AppState.currentState === 'active')
    const gate = useRef({ busy: false })
    const bitcoin = asset === 'bitcoin' && network === 'blockchain'
    const usdt = asset === 'usdt' && network === 'ethereum'
    const account = bitcoin ? wallet.bitcoinAccount.account : usdt ? wallet.ethereumAccount.account : null
    const unlocked = wallet.walletStatus === 'UNLOCKED' && !!wallet.activeWalletId
    const key = JSON.stringify([wallet.activeWalletId, configuration.network, asset, network,
        wallet.bitcoinAccount.address, wallet.ethereumAccount.address])
    const [balance, setBalance] = useState<{ key: string; account: unknown; value?: bigint; error: boolean } | null>(null)

    useEffect(() => {
        const subscription = AppState.addEventListener('change', state => setForeground(state === 'active'))
        return () => subscription.remove()
    }, [])

    useEffect(() => {

        setBalance(null)
        if (!visible || !foreground || !unlocked || !account || (!bitcoin && !usdt)) return
        const controller = new AbortController()
        const stop = observeAutomaticBalance(async () => {
            if (bitcoin) return wallet.bitcoin.getBalance()
            const token = await resolveSummaryUsdt(configuration.network, configuration.walletConfig, { signal: controller.signal })
            return wallet.ethereum.getTokenBalance(token.address)
        }, update => setBalance(previous => ({ key, account,
            value: update.status === 'ready' ? update.value : previous?.key === key && previous.account === account ? previous.value : undefined,
            error: update.status === 'error' })), gate.current)
        return () => { controller.abort(); stop() }
    }, [visible, foreground, unlocked, key, account, configuration.walletConfig])

    const current = balance?.key === key && balance.account === account ? balance : null
    const unit = asset === 'bitcoin' ? 'BTC' : asset === 'usdt' ? 'USDT' : asset === 'xaut' ? 'XAUT' : 'EUR'
    const value = !unlocked ? 'Sblocca il wallet' : !bitcoin && !usdt ? 'Saldo non disponibile'
        : current?.value !== undefined ? quantityText(current.value, bitcoin ? 8 : 6) + ' ' + unit +
            (current.error || !foreground ? ' · Non aggiornato' : '')
        : current?.error ? 'Saldo non raggiungibile' : 'Caricamento saldo…'

    if (asset === 'real-estate') {
        const holding = realEstateMode === 'funds' ? fund : property
        if (tokenUnits && realEstateMode === 'funds') {
            const balance = fund?.tokenBalance
            return { label: 'MAX: ' + (!unlocked ? 'Sblocca il wallet' : balance === undefined ? 'Seleziona un fondo posseduto'
                : quantityText(balance, 6) + ' ' + fund!.code + (!propertyReady || !foreground ? ' · Non aggiornato' : '')),
                decimals: 6, maximum: visible && foreground && unlocked && wallet.ethereumAccount.account && propertyReady ? balance ?? null : null }
        }
        const euro = holding?.valueEuro
        const propertyValue = !unlocked ? 'Sblocca il wallet' : !holding ? realEstateMode === 'funds' ? 'Seleziona un fondo posseduto' : 'Seleziona un immobile posseduto'
            : euro ? formatRatio(euro) + ' EUR' + (!propertyReady || !foreground ? ' · Non aggiornato' : '') : 'Saldo non disponibile'
        return { label: 'MAX: ' + propertyValue, decimals: 2,
            maximum: visible && foreground && unlocked && wallet.ethereumAccount.account && propertyReady && euro
                ? euro.numerator * 100n / euro.denominator : null }
    }
    return { label: 'MAX: ' + value, decimals: bitcoin ? 8 : 6,
        maximum: visible && foreground && unlocked && account && (bitcoin || usdt) && !current?.error
            ? current?.value ?? null : null }
}
