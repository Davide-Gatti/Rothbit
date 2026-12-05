import React, { useEffect, useRef, useState } from 'react'
import { useResponsiveStyles } from './useResponsiveStyles'
import { AppState, Image, Keyboard, Pressable, Text, TextInput, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { BuyQuoteCard } from './BuyQuoteCard'
import { randomUUID } from 'expo-crypto'
import { useRothbitWallet } from '../runtime/useRothbitWallet'
import { useWalletOnboarding } from './WalletOnboarding'
import { observeBuyAvailability, buyAssetLabel, type BuyAvailabilityState } from './buyAvailability'
import { buyErrorMessage } from './buyQuote'
import { parseSellAmount, formatSellAmount } from './sellAmount'
import { validateCheckoutUrl } from './moonpayCheckout'
import { MoonpaySellCheckout } from './MoonpaySellCheckout'
import { observeAutomaticBalance } from './automaticBalance'
import type { FiatAsset, FiatAvailability, SellDepositRequest, SellDepositQuote } from '../runtime/fiatOperations'


type Quote = Awaited<ReturnType<ReturnType<typeof useRothbitWallet>['fiat']['quoteSell']>>
type Approval = { request: SellDepositRequest; quote: SellDepositQuote; resolve(value: { hash: string }): void; reject(cause: Error): void }
const text = { color: '#FFFFFF', fontSize: 16 }
const action = { backgroundColor: '#0758AF', padding: 18, borderRadius: 18, marginVertical: 6 }
const primaryButton = {
    borderRadius: 24, marginTop: 56, marginBottom: 10,
    borderWidth: 1, borderColor: '#72CFFF',
    shadowColor: '#009DFF', shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35, shadowRadius: 14, elevation: 8
}
const amountCard = {
    padding: 20, gap: 14, marginTop: 12,
    borderWidth: 1.5, borderColor: 'rgba(88, 191, 255, 0.72)',
    borderRadius: 24, backgroundColor: 'rgba(9, 34, 92, 0.88)'
}
const hint = { color: '#AFCBE7', fontSize: 14, lineHeight: 20 }


export function EuroSellFlow({ asset, onAvailability, renderFrame }: {
    asset: FiatAsset | null
    onAvailability(value: FiatAvailability | null): void
    renderFrame(content: React.ReactNode, action: React.ReactNode): React.ReactNode
}) {

    const { text, action, primaryButton, amountCard, hint } = useResponsiveStyles(sellStyles)
    const wallet = useRothbitWallet()
    const { openWalletSetup } = useWalletOnboarding()
    const current = useRef(wallet)
    current.current = wallet
    const [availability, setAvailability] = useState<BuyAvailabilityState>({ status: 'loading' })
    const [retry, setRetry] = useState(0)
    const [amount, setAmount] = useState('')
    const [quote, setQuote] = useState<Quote | null>(null)
    const [checkout, setCheckout] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const [message, setMessage] = useState('')
    const [order, setOrder] = useState<string | null>(null)
    const [status, setStatus] = useState('')
    const [finished, setFinished] = useState(false)
    const [depositHash, setDepositHash] = useState('')
    const [balance, setBalance] = useState<string | null>(null)
    const [balanceError, setBalanceError] = useState(false)
    const [foreground, setForeground] = useState(AppState.currentState === 'active')
    const [approval, setApproval] = useState<Approval | null>(null)
    const pending = useRef<Approval | null>(null)
    const running = useRef(false)
    const depositing = useRef(false)
    const preparingDeposit = useRef(false)
    const sequence = useRef(0)
    const balanceGate = useRef({ busy: false })
    const active = useRef(AppState.currentState === 'active')
    const selected = availability.status === 'ready' && (asset === 'btc' || asset === 'usdt' || asset === 'xaut') ? availability.value.assets[asset] : null
    const token = selected?.metadata.metadata.contractAddress
    const balanceReady = Boolean(selected) && foreground && !checkout && wallet.walletStatus === 'UNLOCKED' &&
        Boolean(asset === 'btc' ? wallet.bitcoinAccount.account : (asset === 'usdt' || asset === 'xaut') && wallet.ethereumAccount.account && token)
    const decimals = selected?.decimals ?? (asset === 'btc' ? 8 : 6)
    const precision = selected?.metadata.precision ?? decimals
    const cryptoAmount = parseSellAmount(amount, decimals, precision)
    const enteredAmount = parseSellAmount(amount, decimals)
    const maximum = selected?.metadata.maxSellAmount
    const maximumAmount = maximum != null ? parseSellAmount(String(maximum), decimals) : null
    const exceedsMaximum = enteredAmount != null && maximumAmount != null && BigInt(enteredAmount) > BigInt(maximumAmount)
    const insufficientBalance = enteredAmount != null && balance != null && BigInt(enteredAmount) > BigInt(balance)
    const unit = asset === 'btc' ? 'BTC' : asset === 'usdt' ? 'USDT' : asset === 'xaut' ? 'XAUT' : 'Crypto'

    const cancelApproval = () => {

        pending.current?.reject(new Error('Deposito annullato'))
        pending.current = null
        setApproval(null)
    }
    const close = () => {

        if (depositing.current) return
        cancelApproval()
        sequence.current++
        setCheckout(null)
    }

    useEffect(() => {

        return observeBuyAvailability(wallet.walletStatus === 'UNLOCKED' && !!wallet.bitcoinAccount.account && !wallet.moonpayError,
            () => wallet.fiat.getSellAvailability(), value => {
                setAvailability(value)
                onAvailability(value.status === 'ready' ? value.value : null)
            })
    }, [wallet.fiat, wallet.walletStatus, wallet.activeWalletId, wallet.network, wallet.bitcoinAccount.account, wallet.moonpayError, retry, onAvailability])

    useEffect(() => {

        setBalance(null)
        setBalanceError(false)
    }, [asset, token, wallet.walletStatus, wallet.activeWalletId, wallet.network,
        wallet.bitcoinAccount.account, wallet.ethereumAccount.account])

    useEffect(() => {

        if (!balanceReady) return
        return observeAutomaticBalance(() => asset === 'btc' ? current.current.bitcoin.getBalance()
            : current.current.ethereum.getTokenBalance(token!), update => {
                setBalanceError(update.status === 'error')
                if (update.status === 'ready') setBalance(update.value.toString())
            }, balanceGate.current)
    }, [balanceReady, asset, token, wallet.walletStatus, wallet.activeWalletId, wallet.network,
        wallet.bitcoinAccount.account, wallet.ethereumAccount.account])

    useEffect(() => {

        sequence.current++
        cancelApproval()
        setQuote(null)
        setCheckout(null)
        setOrder(null)
        setStatus('')
        setFinished(false)
        setDepositHash('')
        setMessage('')
    }, [asset, amount, wallet.activeWalletId, wallet.walletStatus, wallet.network])

    useEffect(() => {

        if (wallet.walletStatus !== 'UNLOCKED') return
        const saved = wallet.fiat.getSavedSale()
        if (saved) { setQuote(saved.quote); setOrder(saved.transactionId) }
    }, [wallet.activeWalletId, wallet.walletStatus, wallet.network])

    useEffect(() => {

        const subscription = AppState.addEventListener('change', state => {
            active.current = state === 'active'
            setForeground(active.current)
            if (!active.current) { sequence.current++; cancelApproval(); setCheckout(null) }
        })
        return () => { subscription.remove(); sequence.current++; pending.current?.reject(new Error('Deposito annullato')); pending.current = null }
    }, [])

    useEffect(() => {

        if (!quote || !order || wallet.walletStatus !== 'UNLOCKED') return
        let cancelled = false
        let timer: ReturnType<typeof setTimeout>
        const poll = async () => {
            let terminal = false
            if (active.current) try {
                const result = await current.current.fiat.getSellTransactionDetail(quote, order)
                if (!cancelled) {
                    terminal = result.status === 'completed' || result.status === 'failed'
                    setFinished(terminal)
                    setStatus(result.status === 'completed' ? 'Vendita completata da MoonPay.'
                        : result.status === 'failed' ? 'Vendita fallita. Controlla l’ordine e l’eventuale rimborso su MoonPay.'
                        : 'Ordine in elaborazione: accredito in euro non ancora confermato.')
                }
            } catch { if (!cancelled) setStatus('Stato MoonPay non raggiungibile. Il controllo riproverà automaticamente.') }
            if (!cancelled && !terminal) timer = setTimeout(() => void poll(), 15000)
        }
        void poll()
        return () => { cancelled = true; clearTimeout(timer) }
    }, [order, quote, wallet.walletStatus])

    const execute = async (work: () => Promise<void>) => {

        if (running.current) return
        running.current = true
        setBusy(true)
        setMessage('')
        const version = sequence.current
        try { await work() }
        catch (cause) { if (version === sequence.current) setMessage(buyErrorMessage(cause)) }
        finally { running.current = false; setBusy(false) }
    }
    const button = (label: string, work: () => Promise<void>, disabled = false, primary = false, compact = false) => <Pressable
        accessibilityRole="button" disabled={busy || disabled} accessibilityState={{ disabled: busy || disabled }}
        onPress={() => void execute(work)} style={({ pressed }) => [primary ? primaryButton : action,
            primary && !quote && { marginTop: 40 },
            compact && { marginTop: 8, marginBottom: 0 },
            (busy || disabled) && { opacity: 0.4 }, pressed && { transform: [{ scale: 0.98 }] }]}>
        {primary ? <LinearGradient colors={['#168BFF', '#075BDD']}
            start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
            style={{ minHeight: compact ? 64 : 76, paddingVertical: compact ? 18 : 22, paddingHorizontal: 24,
                borderRadius: 23, justifyContent: 'center', alignItems: 'center' }}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: '#FFFFFF', fontSize: compact ? 20 : 24, fontWeight: '700', textAlign: 'center' }}>
                {busy ? 'Caricamento…' : label}
            </Text>
        </LinearGradient> : <Text numberOfLines={1} adjustsFontSizeToFit style={text}>{busy ? 'Caricamento…' : label}</Text>}
    </Pressable>

    const deposit = async (request: SellDepositRequest) => {

        if (!quote || pending.current || depositing.current || preparingDeposit.current || !active.current) throw new Error('Deposito non disponibile')
        preparingDeposit.current = true
        const version = sequence.current
        let prepared = false
        try {
            const depositQuote = await current.current.fiat.quoteSellDeposit(quote, request)
            if (version !== sequence.current || !active.current) throw new Error('Deposito annullato')
            setOrder(request.transactionId)
            prepared = true
            return await new Promise<{ hash: string }>((resolve, reject) => {
                const next = { request, quote: depositQuote, resolve, reject }
                pending.current = next
                setApproval(next)
            })
        } catch (cause) {
            if (version === sequence.current && !prepared) setMessage(buyErrorMessage(cause))
            throw cause
        } finally { preparingDeposit.current = false }
    }

    const confirmation = approval && <LinearGradient colors={['#102E60', '#081B3C', '#06132C']}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{ padding: 22, gap: 20, borderWidth: 1, borderColor: 'rgba(114, 207, 255, 0.55)',
            borderRadius: 28, shadowColor: '#009DFF', shadowOffset: { width: 0, height: 6 },
            shadowOpacity: 0.22, shadowRadius: 16, elevation: 6 }}>
        <View style={{ gap: 12 }}>
            <View style={{ alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 6,
                borderRadius: 20, backgroundColor: 'rgba(72, 170, 255, 0.14)',
                borderWidth: 1, borderColor: 'rgba(114, 207, 255, 0.25)' }}>
                <Text style={{ color: '#79DFFF', fontSize: 12, fontWeight: '800', letterSpacing: 1 }}>VENDITA · MOONPAY</Text>
            </View>
            <Text accessibilityRole="header" style={{ ...text, fontSize: 27, fontWeight: '800' }}>Conferma la vendita</Text>
            <Text style={hint}>Controlla il riepilogo e conferma l’invio delle crypto a MoonPay.</Text>
        </View>
        <View style={{ paddingVertical: 22, paddingHorizontal: 16, alignItems: 'center', gap: 8,
            borderRadius: 22, backgroundColor: 'rgba(15, 103, 192, 0.2)',
            borderWidth: 1, borderColor: 'rgba(88, 191, 255, 0.3)' }}>
            <Text style={{ color: '#B9D9FF', fontSize: 14, fontWeight: '600' }}>Ricevi circa</Text>
            <Text style={{ color: '#FFFFFF', fontSize: 36, fontWeight: '800', textAlign: 'center' }}>
                {formatSellAmount(approval.quote.fiatAmount, 2)} <Text style={{ color: '#79DFFF', fontSize: 22 }}>EUR</Text>
            </Text>
            <Text style={{ ...hint, fontSize: 12, textAlign: 'center' }}>L’accredito sarà confermato da MoonPay</Text>
        </View>
        <View style={{ gap: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Image source={asset === 'btc' ? require('./images/btc.png') : asset === 'xaut' ? require('./images/xaut.png') : require('./images/usdt.png')}
                    style={{ width: 48, height: 48, resizeMode: 'contain' }} />
                <View style={{ flex: 1, gap: 4 }}>
                    <Text style={hint}>Invii a MoonPay</Text>
                    <Text style={{ ...text, fontSize: 22, fontWeight: '800' }}>{formatSellAmount(approval.quote.cryptoAmount, decimals)} {unit}</Text>
                </View>
            </View>
            <View style={{ height: 1, backgroundColor: 'rgba(114, 207, 255, 0.18)' }} />
            <View style={{ gap: 6 }}>
                <Text style={hint}>Commissione massima</Text>
                <Text style={{ ...text, fontWeight: '700' }}>{formatSellAmount(approval.quote.fee, asset === 'btc' ? 8 : 6)} {asset === 'btc' ? 'BTC' : 'USDT'}</Text>
            </View>
            <View style={{ padding: 14, gap: 8, borderRadius: 16, backgroundColor: 'rgba(1, 8, 24, 0.45)' }}>
                <Text style={{ ...hint, fontSize: 12 }}>Indirizzo di deposito MoonPay</Text>
                <Text selectable style={{ color: '#DDF7FF', fontFamily: 'monospace', fontSize: 13, lineHeight: 20 }}>{approval.quote.to}</Text>
            </View>
        </View>
        {!!message && <Text accessibilityLiveRegion="polite" style={{ ...hint, color: '#FFCCAA' }}>{message}</Text>}
        {button('Conferma e invia crypto', async () => {
            if (!quote || pending.current !== approval || !active.current) throw new Error('Deposito annullato')
            const version = sequence.current
            depositing.current = true
            try {
                const result = await current.current.fiat.sendSellDeposit(quote, approval.request, approval.quote)
                approval.resolve(result)
                if (version === sequence.current) {
                    setDepositHash(result.hash)
                    setMessage('Crypto inviate. L’accredito in euro deve essere confermato da MoonPay.')
                }
            } catch (cause) {
                approval.reject(cause instanceof Error ? cause : new Error('Esito deposito non disponibile'))
                if (version === sequence.current) setMessage('Invio non confermato. Non ripetere il deposito: verifica l’ordine MoonPay e la cronologia del wallet.')
            } finally { depositing.current = false; pending.current = null; setApproval(null) }
        }, false, true, true)}
        <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy }}
            onPress={cancelApproval} style={({ pressed }) => [{ minHeight: 48, alignItems: 'center', justifyContent: 'center',
                borderRadius: 16, borderWidth: 1, borderColor: 'rgba(114, 207, 255, 0.25)' },
                (busy || pressed) && { opacity: 0.5 }]}>
            <Text style={{ color: '#B9D9FF', fontSize: 15, fontWeight: '600' }}>Annulla deposito</Text>
        </Pressable>
    </LinearGradient>

    const content = <View style={{ gap: 8 }}>
        {wallet.moonpayError ? <Text style={text}>{wallet.moonpayError.message}</Text>
            : wallet.walletStatus !== 'UNLOCKED' ? button('Configura o sblocca wallet', async () => openWalletSetup())
            : <>
                {availability.status === 'loading' && <Text style={text}>Caricamento disponibilità vendita…</Text>}
                {availability.status === 'error' && <>
                    <Text style={text}>Disponibilità vendita MoonPay non raggiungibile.</Text>
                    {button('Riprova', async () => setRetry(value => value + 1))}
                </>}
                {availability.status === 'ready' && asset && !!buyAssetLabel(asset, availability.value) &&
                    <Text style={text}>{buyAssetLabel(asset, availability.value)}</Text>}
                <View style={amountCard}>
                    <Text style={{ color: '#FFFFFF', fontSize: 22, fontWeight: '700' }}>Quantità da vendere</Text>
                    <View style={{ height: 48, flexDirection: 'row', alignItems: 'center', marginTop: 8,
                        paddingRight: 14, borderWidth: 1, borderColor: 'rgba(88, 191, 255, 0.72)',
                        borderRadius: 12, backgroundColor: 'rgba(1, 0, 32, 0.58)' }}>
                    <TextInput accessibilityLabel={'Quantità da vendere in ' + unit} keyboardType="decimal-pad"
                        value={amount} onChangeText={setAmount} placeholder="0,00" placeholderTextColor="rgba(221, 247, 255, 0.45)"
                        autoCorrect={false} returnKeyType="done" onSubmitEditing={Keyboard.dismiss}
                        maxLength={30} style={{ height: '100%', flex: 1, paddingVertical: 0, paddingHorizontal: 14,
                            color: '#FFFFFF', fontSize: 18, fontWeight: '700' }} />
                        <Text style={{ marginLeft: 10, color: '#79DFFF', fontSize: 15, fontWeight: '900' }}>{unit}</Text>
                    </View>
                    <View style={{ minHeight: 46, gap: 6 }}>
                        {!!selected && <>
                        <Text accessibilityLiveRegion="polite" style={hint}>{balance != null ? 'Saldo disponibile: ' + formatSellAmount(balance, decimals) + ' ' + unit
                            : balanceError ? 'Saldo non raggiungibile. Riprova tra poco.' : 'Caricamento saldo…'}</Text>
                        {exceedsMaximum ? <Text accessibilityLiveRegion="polite" style={{ ...hint, color: '#FFB5B5' }}>
                            La quantità supera l’importo massimo di {String(maximum).replace('.', ',')} {unit}.
                        </Text> : insufficientBalance ? <Text accessibilityLiveRegion="polite" style={{ ...hint, color: '#FFB5B5' }}>
                            Saldo insufficiente per la vendita.
                        </Text> : !!amount && !cryptoAmount ? <Text adjustsFontSizeToFit accessibilityLiveRegion="polite"
                            numberOfLines={1}
                            style={{ ...hint, color: '#FFB5B5', fontSize: 13 }}>
                            Inserisci una quantità positiva, massimo {precision} decimali.
                        </Text> : selected.metadata.minSellAmount != null && <Text style={hint}>Importo minimo: {String(selected.metadata.minSellAmount).replace('.', ',')} {unit}</Text>}
                        </>}
                    </View>
                </View>
                {!!quote && <View style={{ marginTop: 14 }}>
                    <BuyQuoteCard quote={quote} direction="sell" />
                </View>}
            </>}
        {!!order && <Text selectable style={text}>Ordine MoonPay: {order}</Text>}
        {!!depositHash && <Text selectable style={text}>Deposito: {depositHash}</Text>}
        {!!status && <Text accessibilityLiveRegion="polite" style={text}>{status}</Text>}
        {checkout && wallet.moonpayEnvironment && <MoonpaySellCheckout key={checkout} url={checkout} environment={wallet.moonpayEnvironment}
            onClose={close} onDeposit={deposit} onTransaction={id => {
                if (/^[a-zA-Z0-9-]{1,128}$/.test(id)) setOrder(id)
            }} confirmation={confirmation} />}
    </View>

    return renderFrame(content, <View style={{ gap: 8 }}>
        {!!order && finished && button('Nuova vendita', async () => {
            if (depositing.current || preparingDeposit.current) return
            sequence.current++
            cancelApproval()
            setCheckout(null)
            setQuote(null)
            setOrder(null)
            setStatus('')
            setFinished(false)
            setDepositHash('')
            setAmount('')
            setMessage('')
        }, !!approval || depositing.current || preparingDeposit.current, true)}
        {!wallet.moonpayError && wallet.walletStatus === 'UNLOCKED' && !order && button(quote ? message === 'Preventivo scaduto: aggiornalo prima di continuare'
            ? 'Aggiorna preventivo' : 'Continua su MoonPay' : 'Mostra preventivo', async () => {
        if (balance == null || balanceError || insufficientBalance || exceedsMaximum) return
        if (!quote || message === 'Preventivo scaduto: aggiornalo prima di continuare' || !(Date.parse(quote.expiresAt) > Date.now())) {
            if (!cryptoAmount || (asset !== 'btc' && asset !== 'usdt' && asset !== 'xaut')) return
            const version = sequence.current
            const result = await current.current.fiat.quoteSell({ asset, cryptoAmount, externalTransactionId: randomUUID() })
            if (version === sequence.current) { setQuote(result); setOrder(null); setStatus(''); setDepositHash('') }
            return
        }
        const version = sequence.current
        const result = await current.current.fiat.createSellUrl(quote)
        const environment = current.current.moonpayEnvironment
        if (!environment) throw new Error('Checkout MoonPay non valido. Aggiorna il preventivo.')
        if (version === sequence.current) setCheckout(validateCheckoutUrl(result.sellUrl, environment, 'sell'))
    }, !selected || !cryptoAmount || exceedsMaximum || insufficientBalance || balance == null || balanceError ||
        !Boolean(asset === 'btc' ? wallet.bitcoinAccount.account : wallet.ethereumAccount.account), true)}
        {!!message && <Text accessibilityLiveRegion="polite" style={text}>{message}</Text>}
    </View>)

}


const sellStyles = { text, action, primaryButton, amountCard, hint }
