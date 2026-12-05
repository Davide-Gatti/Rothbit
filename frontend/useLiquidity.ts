import { useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useRothbitWallet } from '../runtime/useRothbitWallet'
import { useWalletConfiguration } from '../runtime/RothbitWdkProvider'
import { resolveSummaryUsdt } from '../runtime/walletConfig'
import { fetchSummaryMarket } from '../runtime/summaryMarket'
import { sendTransactionJournal } from '../runtime/sendTransactionJournal'
import { createLiquidity, type LiquidityRequest, type LiquidityQuote, type LiquidityRecord } from '../runtime/liquidity'


export function useLiquidity(request: LiquidityRequest, visible: boolean, onConfirmed: () => void) {
    const wallet = useRothbitWallet(), configuration = useWalletConfiguration()
    const [active, setActive] = useState(AppState.currentState === 'active')
    const identity = JSON.stringify([wallet.activeWalletId, configuration.network, wallet.ethereumAccount.address, configuration.walletConfig?.ethereum])
    const selection = JSON.stringify(request)
    const current = useRef({ wallet, configuration, identity, selection, request, visible, active, onConfirmed })
    current.current = { wallet, configuration, identity, selection, request, visible, active, onConfirmed }
    const session = () => {
        const value = current.current
        return { identity: value.identity, selection: value.selection, request: { ...value.request }, visible: value.visible,
            ready: value.active && value.wallet.walletStatus === 'UNLOCKED' && !!value.wallet.activeWalletId &&
                !!value.wallet.ethereumAccount.account && !value.wallet.configurationError,
            network: value.configuration.network, address: value.wallet.ethereumAccount.address ?? '',
            configuration: value.configuration.walletConfig ?? {}, ethereum: value.wallet.ethereum }
    }
    const controller = useMemo(() => createLiquidity({ session, journal: sendTransactionJournal,
        readPrice: async () => {
            const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 15000)
            try { return (await fetchSummaryMarket(abort.signal)).usdt.price } finally { clearTimeout(timer) }
        },
        verifyToken: () => resolveSummaryUsdt(current.current.configuration.network, current.current.configuration.walletConfig)
    }), [])
    const [preview, setPreview] = useState<LiquidityQuote | null>(null)
    const [saved, setSaved] = useState<{ identity: string; record: LiquidityRecord | null }>({ identity, record: null })
    const [working, setWorking] = useState(false)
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
        if (!quote) return
        const timer = setTimeout(() => { controller.invalidate(); setPreview(null); setError('Preventivo scaduto: aggiornalo'); tick(clock + 1) }, quote.expires - Date.now())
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
    return { quote, record, working, error,
        async execute() {
            if (gate.current || !session().ready || !current.current.visible) return
            gate.current = true; setWorking(true); setError('')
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
            } finally { gate.current = false; setWorking(false) }
        },
        reset() {
            try { controller.reset(); setSaved({ identity, record: null }); setPreview(null); setError('') }
            catch (cause) { setError(cause instanceof Error ? cause.message : 'Operazione ancora in verifica') }
        }
    }
}
