import { useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useRothbitWallet } from '../runtime/useRothbitWallet'
import { useWalletConfiguration } from '../runtime/RothbitWdkProvider'
import { resolveSummaryUsdt } from '../runtime/walletConfig'
import { fetchSummaryMarket } from '../runtime/summaryMarket'
import { sendTransactionJournal } from '../runtime/sendTransactionJournal'
import { conversionPool, createPropertyConversion, estimatePropertyConversion, estimateTAGConversion, readConversionState, PropertyUnavailableError, type ConversionQuote, type ConversionRecord, type ConversionDirection } from '../runtime/propertyConversion'
import { parseSellAmount } from './sellAmount'
import { isValidEthereumAddress } from './ethereumAddress'
import type { Ratio } from './walletSummary'
import type { PropertyHolding, FundHolding } from './realEstate'


export function usePropertyConversion({ visible, route, property, category, amount, propertyReady,
    direction = 'property-to-tag', fund, propertyAddress = '', onConfirmed }: {
    visible: boolean; route: boolean; property?: PropertyHolding; category: string; amount: string; propertyReady: boolean
    direction?: ConversionDirection; fund?: FundHolding; propertyAddress?: string; onConfirmed?(): void
}) {

    const wallet = useRothbitWallet()
    const configuration = useWalletConfiguration()
    const [active, setActive] = useState(AppState.currentState === 'active')
    const current = useRef({ wallet, configuration, visible, active, route, property, category, amount, propertyReady, direction, fund, propertyAddress, onConfirmed })
    current.current = { wallet, configuration, visible, active, route, property, category, amount, propertyReady, direction, fund, propertyAddress, onConfirmed }
    const session = () => {
        const value = current.current
        return {
            identity: JSON.stringify([value.wallet.activeWalletId, value.configuration.network, value.wallet.ethereumAccount.address,
                value.configuration.walletConfig?.ethereum]),
            selection: JSON.stringify([value.route, value.property?.address, value.property?.code, value.category, value.amount, value.direction, value.fund?.address, value.fund?.pool, value.propertyAddress]),
            ready: value.visible && value.active && value.wallet.walletStatus === 'UNLOCKED' && !!value.wallet.activeWalletId &&
                !!value.wallet.ethereumAccount.account && !value.wallet.configurationError,
            supported: value.route && value.propertyReady && (value.direction === 'tag-to-property'
                ? !!value.fund && value.fund.code === value.category && isValidEthereumAddress(value.propertyAddress)
                : !!value.property && value.property.code === value.category),
            direction: value.direction, sourceTag: value.fund?.address, sourcePool: value.fund?.pool,
            address: value.wallet.ethereumAccount.address ?? '', network: value.configuration.network,
            property: value.direction === 'tag-to-property' ? value.propertyAddress : value.property?.address ?? '', category: value.category, amount: value.amount,
            configuration: value.configuration.walletConfig ?? {}, ethereum: value.wallet.ethereum
        }
    }
    const controller = useMemo(() => createPropertyConversion({ session, journal: sendTransactionJournal,
        readState: async initial => {
            const address = await initial.ethereum.getAddress()
            if (address !== initial.address) throw new Error('Indirizzo wallet cambiato')
            return readConversionState(initial.network, address, initial.property, initial.category, initial.configuration, undefined, undefined, initial.direction)
        },
        readMarket: async () => {
            const abort = new AbortController()
            const deadline = setTimeout(() => abort.abort(), 15000)
            try { return (await fetchSummaryMarket(abort.signal)).usdt.price }
            finally { clearTimeout(deadline) }
        },
        resolveToken: () => resolveSummaryUsdt(current.current.configuration.network, current.current.configuration.walletConfig)
    }), [createPropertyConversion])
    const initial = session()
    let availability = ''
    if (!route) availability = 'Scambio non disponibile per questa coppia'
    else if (direction === 'tag-to-property' && !fund) availability = 'Seleziona un fondo posseduto'
    else if (direction === 'tag-to-property' && !isValidEthereumAddress(propertyAddress)) availability = 'Inserisci un indirizzo Ethereum valido'
    else if (direction !== 'tag-to-property' && !property) availability = 'Seleziona un immobile posseduto'
    else if (!category) availability = 'Seleziona il fondo di destinazione'
    else if ((direction === 'tag-to-property' ? fund?.code : property?.code) !== category) availability = 'Immobile e fondo devono appartenere alla stessa categoria'
    else {
        try {
            const deployed = conversionPool(initial.network, category, initial.configuration)
            if (direction === 'tag-to-property' && (fund?.address?.toLowerCase() !== deployed.tag.toLowerCase() ||
                fund?.pool?.toLowerCase() !== deployed.pool.toLowerCase())) availability = 'Fondo posseduto incompatibile con il deployment'
        }
        catch (cause) { availability = cause instanceof Error ? cause.message : 'Deployment non disponibile' }
    }
    if (!availability && !propertyReady) availability = 'Saldo non aggiornato, attendi qualche minuto'
    if (!availability && !initial.ready) availability = 'Sblocca il wallet e attendi la verifica Ethereum'
    const ready = !availability && !!parseSellAmount(amount, 2)
    const [state, setState] = useState<{ identity: string; record: ConversionRecord | null }>({ identity: initial.identity, record: null })
    const [preview, setPreview] = useState<{ key: string; quote: ConversionQuote } | null>(null)
    const [estimate, setEstimate] = useState<{ key: string; netTAG: bigint; euro: Ratio; propertyAmount: bigint } | null>(null)
    const [unavailable, setUnavailable] = useState<string | null>(null)
    const [preparing, setPreparing] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [revision, setRevision] = useState(0)
    const requestedPreview = useRef<string | null>(null)
    const gate = useRef(false)
    const generation = useRef(0)
    const record = state.identity === initial.identity ? state.record : null
    const previewKey = JSON.stringify([initial.identity, initial.selection, ready, property?.tokenBalance?.toString(),
        property?.tokenSupply?.toString(), property?.propertyValue?.toString(), fund?.tokenBalance?.toString(),
        fund?.tokenSupply?.toString(), fund?.fundValue?.toString()])
    const previewCurrent = useRef(previewKey)
    previewCurrent.current = previewKey
    const propertyUnavailable = unavailable === previewKey
    const currentQuote = preview?.key === previewKey && !record && !propertyUnavailable ? preview.quote : null
    const quoteExpired = !!currentQuote && currentQuote.expires <= Date.now()
    const quote = quoteExpired ? null : currentQuote
    const estimatedEuro = ready && !record && estimate?.key === previewKey ? estimate.euro : null
    const estimatedTAG = ready && !record && estimate?.key === previewKey ? estimate.netTAG : null

    useEffect(() => {
        const subscription = AppState.addEventListener('change', value => {
            current.current.active = value === 'active'
            setActive(current.current.active)
        })
        return () => { subscription.remove(); current.current.visible = false; generation.current++; controller.invalidate() }
    }, [])

    useEffect(() => {
        setError('')
        try { setState({ identity: initial.identity, record: controller.saved(initial.identity) }) }
        catch { setError('Stato dell’ultima conversione non leggibile. Controlla la cronologia del wallet.') }
    }, [initial.identity, visible, controller])

    // La parte A stima le quote ricevute senza richiedere commissioni o approvare un preventivo.
    useEffect(() => {
        setEstimate(null)
        if ((!ready && (direction !== 'tag-to-property' || !!availability)) || record || !initial.ready) return
        const abort = new AbortController()
        let deadline: ReturnType<typeof setTimeout> | undefined
        const timer = setTimeout(() => {
            deadline = setTimeout(() => abort.abort(), 15000)
            void readConversionState(initial.network, initial.address, initial.property, initial.category, initial.configuration,
                abort.signal, undefined, initial.direction).then(async snapshot => {
                if (abort.signal.aborted || previewCurrent.current !== previewKey) return
                if (initial.direction === 'tag-to-property' && snapshot.deposited <= 0n) throw new PropertyUnavailableError()
                setUnavailable(null)
                if (!ready) return
                const market = await fetchSummaryMarket(abort.signal)
                if (abort.signal.aborted || previewCurrent.current !== previewKey) return
                const result = initial.direction === 'tag-to-property' ? estimateTAGConversion(snapshot, initial.amount, market.usdt.price)
                    : estimatePropertyConversion(snapshot, initial.amount, market.usdt.price)
                setEstimate({ key: previewKey, netTAG: result.netTAG, euro: result.euro, propertyAmount: result.propertyAmount })
            }).catch(cause => {
                if (!abort.signal.aborted && previewCurrent.current === previewKey) {
                    setEstimate(null)
                    if (cause instanceof PropertyUnavailableError) setUnavailable(previewKey)
                }
            }).finally(() => clearTimeout(deadline))
        }, 250)
        return () => { clearTimeout(timer); clearTimeout(deadline); abort.abort() }
    }, [previewKey, record?.status])

    useEffect(() => {
        const version = ++generation.current
        controller.invalidate()
        setPreview(previous => previous?.key === previewKey ? previous : null)
        setPreparing(false)
        const requested = requestedPreview.current === previewKey
        requestedPreview.current = null
        if (!ready || record || busy || !requested) return
        let expiry: ReturnType<typeof setTimeout> | undefined
        setPreparing(true)
        setError('')
        void controller.prepare().then(result => {
            if (generation.current !== version || previewCurrent.current !== previewKey) return
            setPreview({ key: previewKey, quote: result })
            expiry = setTimeout(() => {
                controller.invalidate()
                setError('Preventivo scaduto: aggiorna il preventivo')
            }, Math.max(0, result.expires - Date.now()))
        }).catch(cause => {
            if (generation.current === version) {
                setError(cause instanceof PropertyUnavailableError ? '' : cause instanceof Error ? cause.message : 'Preventivo non disponibile')
                if (cause instanceof PropertyUnavailableError) setUnavailable(previewKey)
            }
        }).finally(() => { if (generation.current === version) setPreparing(false) })
        return () => { clearTimeout(expiry); generation.current++ }
    }, [previewKey, revision, record?.status, controller])

    useEffect(() => {
        if (!initial.ready || !record?.hash || ['confirmed', 'failed'].includes(record.status)) return
        let stopped = false
        let timer: ReturnType<typeof setTimeout> | undefined
        const poll = async () => {
            try {
                const update = await controller.refresh()
                if (stopped || session().identity !== initial.identity) return
                setState({ identity: initial.identity, record: update })
                setError('')
                if (update?.status === 'confirmed') { current.current.onConfirmed?.(); return }
                if (update?.status === 'failed') return
            } catch {
                if (!stopped) setError('Stato della conversione non raggiungibile. Il controllo riproverà automaticamente.')
            }
            if (!stopped) timer = setTimeout(() => void poll(), 15000)
        }
        void poll()
        return () => { stopped = true; clearTimeout(timer) }
    }, [initial.identity, initial.ready, record?.hash, record?.status, controller])

    return { ready: ready && !propertyUnavailable, availability, preparing, busy,
        error: propertyUnavailable ? 'indirizzo immobile non disponibile' : error,
        quote, quoteExpired, estimatedTAG, estimatedEuro, record, address: initial.address,
        updateQuote() {
            if (!ready || propertyUnavailable || record || busy || preparing) return
            requestedPreview.current = previewKey
            setRevision(value => value + 1)
        },
        reset() {
            try { controller.reset(); setState({ identity: session().identity, record: null }); setRevision(value => value + 1); setError('') }
            catch (cause) { setError(cause instanceof Error ? cause.message : 'Conversione ancora in verifica') }
        },
        async submit() {
            if (!quote || quoteExpired || gate.current) return
            gate.current = true
            setBusy(true)
            setError('')
            const identity = session().identity
            try { await controller.submit(quote) }
            catch (cause) {
                if (session().identity === identity) {
                    setError(cause instanceof PropertyUnavailableError ? '' : cause instanceof Error ? cause.message : 'Conversione non disponibile')
                    if (cause instanceof PropertyUnavailableError && previewCurrent.current === previewKey) setUnavailable(previewKey)
                }
            } finally {
                if (session().identity === identity) {
                    try { setState({ identity, record: controller.saved(identity) }) } catch { setError('Stato della conversione non leggibile') }
                    setPreview(null)
                }
                gate.current = false
                setBusy(false)
            }
        }
    }
}
