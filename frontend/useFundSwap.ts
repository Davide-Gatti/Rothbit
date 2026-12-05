import { useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useRothbitWallet } from '../runtime/useRothbitWallet'
import { useWalletConfiguration } from '../runtime/RothbitWdkProvider'
import { resolveSummaryUsdt } from '../runtime/walletConfig'
import { sendTransactionJournal } from '../runtime/sendTransactionJournal'
import { createFundSwap, type FundSwapRequest, type FundSwapQuote, type FundSwapRecord, type FundSwapMetrics } from '../runtime/fundSwap'
import { conversionPool } from '../runtime/propertyConversion'
import { propertySwapGuard } from '../runtime/propertySwapGuard'
import { isValidEthereumAddress } from './ethereumAddress'
import type { Ratio } from './walletSummary'
import { parseSellAmount } from './sellAmount'


export function useFundSwap(request: FundSwapRequest, visible: boolean, route: boolean, onConfirmed: () => void) {
    const wallet = useRothbitWallet(), configuration = useWalletConfiguration()
    const [active, setActive] = useState(AppState.currentState === 'active')
    const identity = JSON.stringify([wallet.activeWalletId, configuration.network, wallet.ethereumAccount.address, configuration.walletConfig?.ethereum])
    const selection = JSON.stringify([request, route])
    const current = useRef({ wallet, configuration, identity, selection, request, route, visible, active, onConfirmed })
    current.current = { wallet, configuration, identity, selection, request, route, visible, active, onConfirmed }
    const session = () => {
        const value = current.current
        return { identity: value.identity, selection: value.selection, request: { ...value.request }, visible: value.visible && value.route,
            ready: value.active && value.wallet.walletStatus === 'UNLOCKED' && !!value.wallet.activeWalletId &&
                !!value.wallet.ethereumAccount.account && !value.wallet.configurationError,
            network: value.configuration.network, address: value.wallet.ethereumAccount.address ?? '',
            configuration: value.configuration.walletConfig ?? {}, ethereum: value.wallet.ethereum }
    }
    const controller = useMemo(() => createFundSwap({ session, journal: sendTransactionJournal,
        verifyToken: () => resolveSummaryUsdt(current.current.configuration.network, current.current.configuration.walletConfig)
    }), [])
    let availability = ''
    if (!route) availability = 'Scambio non disponibile per questa coppia'
    else if (request.direction === 'property-to-usdt' && !isValidEthereumAddress(request.property ?? '')) availability = 'Seleziona un immobile posseduto'
    else if (request.direction === 'usdt-to-property' && !isValidEthereumAddress(request.property ?? '')) availability = 'Inserisci un indirizzo Ethereum valido'
    else if (request.direction === 'tag-to-usdt' && !request.tag) availability = 'Seleziona un fondo posseduto'
    else {
        try {
            conversionPool(configuration.network, request.category, configuration.walletConfig ?? {})
            if (request.direction === 'property-to-usdt') propertySwapGuard(configuration.network)
        }
        catch (cause) { availability = cause instanceof Error ? cause.message : 'Fondo non disponibile' }
    }
    if (!availability && !session().ready) availability = 'Sblocca il wallet e attendi la verifica Ethereum'
    const ready = !availability && !!parseSellAmount(request.amount, request.direction === 'property-to-usdt' ? 2 : 6)
    const [estimate, setEstimate] = useState<{ selection: string; identity: string; amountOut: bigint; metrics: FundSwapMetrics; propertyUnitUsd?: Ratio } | null>(null)
    const [preview, setPreview] = useState<FundSwapQuote | null>(null)
    const [saved, setSaved] = useState<{ identity: string; record: FundSwapRecord | null }>({ identity, record: null })
    const [phase, setPhase] = useState<'preparing' | 'submitting' | null>(null)
    const [error, setError] = useState('')
    const [clock, tick] = useState(0)
    const gate = useRef(false), epoch = useRef(0)
    const record = saved.identity === identity ? saved.record : null
    const quote = preview?.identity === identity && preview.selection === selection && preview.expires > Date.now() && active && visible ? preview : null
    useEffect(() => {
        const subscription = AppState.addEventListener('change', value => {
            current.current.active = value === 'active'
            if (!current.current.active) { controller.invalidate(); epoch.current++ }
            setActive(value === 'active')
        })
        return () => { subscription.remove(); current.current.active = false; controller.invalidate(); epoch.current++ }
    }, [])
    useEffect(() => {
        epoch.current++; controller.invalidate(); setPreview(null); setError('')
        try { setSaved({ identity, record: controller.saved(identity) }) }
        catch (cause) { setError(cause instanceof Error ? cause.message : 'Diario non disponibile') }
    }, [identity, selection, active, visible])
    useEffect(() => {
        setEstimate(null)
        if (!visible || !active || !ready || record) return
        let stopped = false
        const timer = setTimeout(() => {
            void controller.estimate().then(value => {
                if (!stopped) { setEstimate({ selection, identity, amountOut: value.amountOut, metrics: value.metrics, propertyUnitUsd: value.propertyUnitUsd }); setError('') }
            }).catch(cause => { if (!stopped) setError(cause instanceof Error ? cause.message : 'Stima non disponibile') })
        }, 300)
        return () => { stopped = true; clearTimeout(timer) }
    }, [identity, selection, active, visible, ready, record])
    useEffect(() => {
        if (!quote) return
        const timer = setTimeout(() => { controller.invalidate(); setError('Preventivo scaduto: aggiornalo'); tick(clock + 1) }, quote.expires - Date.now())
        return () => clearTimeout(timer)
    }, [quote, clock])
    useEffect(() => {
        if (!session().ready || !record?.hash || ['confirmed', 'failed'].includes(record.status)) return
        let stopped = false, timer: ReturnType<typeof setTimeout> | undefined
        const poll = async () => {
            try {
                const update = await controller.refresh()
                if (stopped || current.current.identity !== identity) return
                setSaved({ identity, record: update }); setError('')
                if (update?.status === 'confirmed') { current.current.onConfirmed(); return }
                if (update?.status === 'failed') return
            } catch { if (!stopped) setError('Verifica dell’operazione in corso. Riprovo automaticamente.') }
            if (!stopped) timer = setTimeout(() => void poll(), 15000)
        }
        void poll()
        return () => { stopped = true; clearTimeout(timer) }
    }, [identity, active, record?.hash, record?.status])
    return { quote, record, preparing: phase === 'preparing', busy: phase === 'submitting', error, ready, availability,
        quoteExpired: !!preview && preview.expires <= Date.now(), address: wallet.ethereumAccount.address ?? '',
        metrics: quote?.metrics ?? (estimate?.identity === identity && estimate.selection === selection ? estimate.metrics : null),
        propertyUnitUsd: quote?.propertyUnitUsd ?? (estimate?.identity === identity && estimate.selection === selection ? estimate.propertyUnitUsd : undefined),
        estimatedAmount: estimate?.identity === identity && estimate.selection === selection ? estimate.amountOut : null,
        async execute() {
            if (gate.current || !ready || !session().ready || !current.current.visible) return
            gate.current = true; setPhase(quote ? 'submitting' : 'preparing'); setError('')
            const initial = session(), generation = epoch.current
            try {
                if (quote) {
                    await controller.submit(quote)
                    if (current.current.identity === initial.identity) {
                        setSaved({ identity, record: controller.saved(identity) }); setPreview(null)
                    }
                } else {
                    const prepared = await controller.prepare()
                    if (current.current.identity === initial.identity && generation === epoch.current) setPreview(prepared)
                }
            } catch (cause) {
                if (current.current.identity === initial.identity && generation === epoch.current) {
                    setError(cause instanceof Error ? cause.message : 'Operazione non disponibile'); setPreview(null)
                    try { setSaved({ identity, record: controller.saved(identity) }) } catch {}
                }
            } finally { gate.current = false; setPhase(null) }
        },
        reset() {
            try { controller.reset(); setSaved({ identity, record: null }); setPreview(null); setError('') }
            catch (cause) { setError(cause instanceof Error ? cause.message : 'Operazione ancora in verifica') }
        }
    }
}
