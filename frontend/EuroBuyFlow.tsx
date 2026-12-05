import React, { useEffect, useRef, useState } from 'react'
import { useResponsiveStyles } from './useResponsiveStyles'
import { AppState, Pressable, Text, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { BuyQuoteCard } from './BuyQuoteCard'
import { buyAmountIssue, buyErrorMessage } from './buyQuote'
import { fetchSummaryMarket } from '../runtime/summaryMarket'
import { observeAutomaticBalance } from './automaticBalance'
import { MoonpayCheckout } from './MoonpayCheckout'
import { validateCheckoutUrl } from './moonpayCheckout'
import { useWalletOnboarding } from './WalletOnboarding'
import { useRothbitWallet } from '../runtime/useRothbitWallet'
import { observeBuyAvailability, buyAssetLabel, type BuyAvailabilityState } from './buyAvailability'
import type { FiatAvailability, FiatAsset } from '../runtime/fiatOperations'


type Quote = Awaited<ReturnType<ReturnType<typeof useRothbitWallet>['fiat']['quoteBuy']>> & { illustrative?: boolean }
const textStyle = { color: '#FFFFFF', fontSize: 16 }
const buttonStyle = { backgroundColor: '#0758AF', padding: 16, borderRadius: 18, marginVertical: 6 }
const primaryButtonStyle = {
    borderRadius: 24, marginTop: 56, marginBottom: 10,
    borderWidth: 1, borderColor: '#72CFFF',
    shadowColor: '#009DFF', shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35, shadowRadius: 14, elevation: 8
}


export function EuroBuyFlow({ asset, cents, onAvailability }: {
    asset: FiatAsset | null
    cents: number | null
    onAvailability(value: FiatAvailability | null): void
}) {

    const { textStyle, buttonStyle, primaryButtonStyle, primaryFill, primaryText } = useResponsiveStyles(buyStyles)
    const wallet = useRothbitWallet()
    const { openWalletSetup } = useWalletOnboarding()
    const [availability, setAvailability] = useState<BuyAvailabilityState>({ status: 'loading' })
    const [retry, setRetry] = useState(0)
    const [quote, setQuote] = useState<Quote | null>(null)
    const [busy, setBusy] = useState(false)
    const [message, setMessage] = useState('')
    const [checkout, setCheckout] = useState<string | null>(null)
    const [balanceStatus, setBalanceStatus] = useState<'loading' | 'ready' | 'error'>('loading')
    const [active, setActive] = useState(AppState.currentState === 'active')
    const balanceGate = useRef({ busy: false })
    const sequence = useRef(0)
    const running = useRef(false)
    const current = useRef(wallet)
    current.current = wallet

    useEffect(() => {

        sequence.current++
        setQuote(null)
        setMessage('')
        setCheckout(null)
    }, [asset, cents, wallet.activeWalletId, wallet.network])

    useEffect(() => {

        // La ri-autenticazione WDK invalida il preventivo, non il checkout già aperto.
        sequence.current++
        setQuote(null)
    }, [wallet.walletStatus, wallet.fiat])

    useEffect(() => {

        setBalanceStatus('loading')
    }, [asset, wallet.activeWalletId, wallet.walletStatus, wallet.network,
        wallet.bitcoinAccount.account, wallet.ethereumAccount.account])

    useEffect(() => {

        return observeBuyAvailability(wallet.walletStatus === 'UNLOCKED' &&
            Boolean(wallet.bitcoinAccount.account) && !wallet.moonpayError, () => wallet.fiat.getAvailability(), state => {
                setAvailability(state)
                onAvailability(state.status === 'ready' ? state.value : null)
            })
    }, [wallet.fiat, wallet.walletStatus, wallet.activeWalletId, wallet.network, wallet.moonpayError,
        wallet.bitcoinAccount.account, retry, onAvailability])

    useEffect(() => {

        const subscription = AppState.addEventListener('change', state => {
            setActive(state === 'active')
            if (state !== 'active') {
                sequence.current++
                setQuote(null)
                // Fotocamera, documenti e autenticazione possono aprire un’Activity esterna.
                // Mantieni montata la WebView per ricevere il risultato al ritorno.
            }
        })
        return () => { subscription.remove(); sequence.current++ }
    }, [])

    const execute = async (action: () => Promise<void>) => {

        if (running.current) return
        running.current = true
        setBusy(true)
        setMessage('')
        try { await action() }
        catch (cause) {
            const error = buyErrorMessage(cause)
            if (error !== 'Preventivo scaduto: aggiornalo prima di continuare') setQuote(null)
            setMessage(error)
        }
        finally { running.current = false; setBusy(false) }
    }
    const button = (label: string, action: () => Promise<void>, disabled = false, primary = false) => (
        <Pressable accessibilityRole="button" disabled={busy || disabled}
            accessibilityState={{ disabled: busy || disabled }} onPress={() => { if (!(primary && quote?.illustrative)) void execute(action) }}
            style={({ pressed }) => [primary ? primaryButtonStyle : buttonStyle,
                (busy || disabled) && { opacity: 0.4 }, pressed && { transform: [{ scale: 0.98 }] }]}>
            {primary ? <LinearGradient colors={['#168BFF', '#075BDD']}
                start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                style={primaryFill}>
                <Text numberOfLines={1} adjustsFontSizeToFit style={primaryText}>
                    {busy ? 'Caricamento…' : label}
                </Text>
            </LinearGradient> : <Text style={textStyle}>{busy ? 'Caricamento…' : label}</Text>}
        </Pressable>
    )

    const savedWallets = wallet.wallets.filter(item => item.exists)
    const euro = availability.status === 'ready' ? availability.value.euro : undefined
    const amountIssue = buyAmountIssue(cents, euro)
    const illustrative = asset === 'usdt'
    const valid = (asset === 'btc' || asset === 'usdt' || asset === 'xaut') && !amountIssue &&
        (illustrative || availability.status === 'ready' && Boolean(availability.value.assets[asset])) &&
        Boolean(asset === 'btc' ? wallet.bitcoinAccount.account : wallet.ethereumAccount.account)
    const sandbox = availability.status === 'ready' && asset ? availability.value.assets[asset]?.sandbox : undefined
    const token = sandbox?.tokenAddress ?? (availability.status === 'ready' && asset && asset !== 'btc' ? availability.value.assets[asset]?.metadata.metadata.contractAddress : undefined)
    const balanceReady = active && !checkout && wallet.walletStatus === 'UNLOCKED' &&
        (asset === 'btc' ? Boolean(wallet.bitcoinAccount.account)
            : (asset === 'usdt' || asset === 'xaut') && Boolean(wallet.ethereumAccount.account) && Boolean(token))

    useEffect(() => {

        if (!balanceReady) return
        return observeAutomaticBalance(() => asset === 'btc' ? current.current.bitcoin.getBalance()
            : current.current.ethereum.getTokenBalance(token!), update => {
                setBalanceStatus(update.status)
            }, balanceGate.current)
    }, [balanceReady, asset, token, sandbox?.decimals, sandbox?.label, wallet.activeWalletId, wallet.network,
        wallet.bitcoinAccount.account, wallet.ethereumAccount.account])

    return <View style={{ gap: 8 }}>
        {wallet.moonpayError && !illustrative ? <Text style={textStyle}>{wallet.moonpayError.message}</Text> : <>
            {wallet.configurationError && <Text style={textStyle}>{wallet.configurationError.message}</Text>}
            {savedWallets.length === 0 ? <>
                <Text style={textStyle}>Configura il tuo wallet per ricevere l’acquisto.</Text>
                {button('Configura wallet', async () => openWalletSetup())}
            </> : wallet.walletStatus !== 'UNLOCKED' ? <>
                <Text style={textStyle}>Sblocca il wallet per continuare.</Text>
                {button('Sblocca wallet', async () => openWalletSetup())}
            </> : <>
                {!illustrative && availability.status === 'loading' && <Text style={textStyle}>Caricamento disponibilità MoonPay…</Text>}
                {!illustrative && availability.status === 'error' && <>
                    <Text accessibilityLiveRegion="polite" style={textStyle}>Servizio MoonPay non disponibile. Controlla la connessione e riprova.</Text>
                    {button('Riprova', async () => { setQuote(null); setRetry(value => value + 1) })}
                </>}
                {!illustrative && availability.status === 'ready' && asset && !!buyAssetLabel(asset, availability.value) &&
                    <Text style={textStyle}>{buyAssetLabel(asset, availability.value)}</Text>}
                {quote && <BuyQuoteCard quote={quote} />}
                {button(quote ? message === 'Preventivo scaduto: aggiornalo prima di continuare'
                    ? 'Aggiorna preventivo' : 'Continua su MoonPay' : 'Mostra preventivo', async () => {
                    if (!valid) return
                    const selected = asset as FiatAsset
                    if (!quote || message === 'Preventivo scaduto: aggiornalo prima di continuare' || !(Date.parse(quote.expiresAt) > Date.now())) {
                        const version = sequence.current
                        let result: Quote
                        if (illustrative) {
                            const controller = new AbortController()
                            const deadline = setTimeout(() => controller.abort(), 15000)
                            try {
                                const [{ usdt }, recipient] = await Promise.all([
                                    fetchSummaryMarket(controller.signal), wallet.ethereum.getAddress()
                                ])
                                const quantity = BigInt(cents!) * 10000n * usdt.price.denominator / usdt.price.numerator
                                result = { asset: 'usdt', illustrative: true, cryptoAmount: quantity.toString(),
                                    fiatAmount: String(cents), fiatAmountCents: String(cents), fee: '0', decimals: 6,
                                    recipient, code: 'usdt', networkCode: 'ethereum', identity: '',
                                    expiresAt: new Date(Date.now() + 60000).toISOString() }
                            } finally { clearTimeout(deadline) }
                        } else result = await wallet.fiat.quoteBuy({ asset: selected, fiatAmountCents: BigInt(cents!) })
                        if (version === sequence.current) setQuote(result)
                        return
                    }
                    if (illustrative || quote.illustrative) return
                    const version = sequence.current
                    const { buyUrl } = await wallet.fiat.createBuyUrl(quote)
                    if (version !== sequence.current) throw new Error('Wallet o importo cambiato: aggiorna il preventivo')
                    setCheckout(validateCheckoutUrl(buyUrl, wallet.moonpayEnvironment!))
                    setQuote(null)
                }, !valid, true)}
            </>}
        </>}
        {checkout && <MoonpayCheckout url={checkout}
            onClose={() => setCheckout(null)} />}
        {balanceReady && balanceStatus === 'error' &&
            <Text accessibilityLiveRegion="polite" style={textStyle}>Saldo non aggiornato, attendi qualche minuto.</Text>}
        {!!message && <Text accessibilityLiveRegion="polite" style={textStyle}>{message}</Text>}
    </View>
}


const buyStyles = { textStyle, buttonStyle, primaryButtonStyle,
    primaryFill: { minHeight: 76, paddingVertical: 22, paddingHorizontal: 24, borderRadius: 23,
        alignItems: 'center' as const, justifyContent: 'center' as const },
    primaryText: { color: '#FFFFFF', fontSize: 24, fontWeight: '700' as const, textAlign: 'center' as const }
}
