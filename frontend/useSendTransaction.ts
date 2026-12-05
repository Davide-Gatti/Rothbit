import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useRothbitWallet } from '../runtime/useRothbitWallet'
import { useWalletConfiguration } from '../runtime/RothbitWdkProvider'
import { resolveSummaryUsdt } from '../runtime/walletConfig'
import { createSendTransaction, type SendRecord } from '../runtime/sendTransaction'
import { readPropertySnapshots } from '../runtime/propertyPortfolio'
import type { PropertyHolding } from './realEstate'
import { sendTransactionJournal } from '../runtime/sendTransactionJournal'


export function useSendTransaction({ asset, network, visible, property, propertyAddress = property?.address, propertyReady, recipient = '', amount = '', onConfirmed }: {
    asset: string | undefined; network: string | null; visible: boolean
    property?: PropertyHolding; propertyAddress?: string; propertyReady?: boolean; recipient?: string; amount?: string; onConfirmed?(): void
}) {

    const wallet = useRothbitWallet()
    const configuration = useWalletConfiguration()
    const [active, setActive] = useState(AppState.currentState === 'active')
    const current = useRef({ wallet, configuration, asset, network, visible, active, property, propertyAddress, propertyReady, recipient, amount, onConfirmed })
    current.current = { wallet, configuration, asset, network, visible, active, property, propertyAddress, propertyReady, recipient, amount, onConfirmed }
    const session = () => {
        const value = current.current
        const bitcoin = value.asset === 'bitcoin' && value.network === 'blockchain'
        const usdt = value.asset === 'usdt' && value.network === 'ethereum'
        const property = value.asset === 'real-estate' && value.network === 'ethereum' && !!value.propertyAddress && !!value.propertyReady
        const account = bitcoin ? value.wallet.bitcoinAccount : value.wallet.ethereumAccount
        return {
            identity: JSON.stringify(["ethereum-v1", value.configuration.walletConfig?.ethereum, value.wallet.activeWalletId, value.configuration.network, value.asset, value.network, account.address, ...(value.asset === 'real-estate' ? [value.propertyAddress ?? null] : [])]),
            ready: value.visible && value.active && value.wallet.walletStatus === 'UNLOCKED' && !!value.wallet.activeWalletId &&
                !!account.account && (bitcoin || ((usdt || property) && !value.wallet.configurationError)),
            asset: value.asset, network: value.network, walletNetwork: value.configuration.network,
            property: value.property, configuration: value.configuration.walletConfig,
            bitcoin: value.wallet.bitcoin, ethereum: value.wallet.ethereum
        }
    }
    const [controller] = useState(() => createSendTransaction({ session, journal: sendTransactionJournal,
        resolveToken: () => resolveSummaryUsdt(current.current.configuration.network, current.current.configuration.walletConfig),
        resolveProperty: async initial => {
            const ethereum = current.current.configuration.walletConfig?.ethereum
            return readPropertySnapshots(initial.walletNetwork, await initial.ethereum.getAddress(), ethereum?.provider ?? '',
                undefined, fetch, initial.property ? [initial.property.address] : [], ethereum?.pools, undefined, undefined, 'selected')
        } }))
    const identity = session().identity
    const ready = session().ready
    const [state, setState] = useState<{ identity: string; record: SendRecord | null }>({ identity, record: null })
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const gate = useRef(false)
    const [propertyPreview, setPropertyPreview] = useState<Awaited<ReturnType<typeof controller.prepareProperty>> | null>(null)
    const [bitcoinQuote, setBitcoinQuote] = useState<{ key: string; fee: bigint } | null>(null)
    const propertyFeeAccount = null
    const [previewError, setPreviewError] = useState('')
    const previewKey = JSON.stringify([identity, ready, recipient, amount, property?.tokenBalance?.toString(), property?.propertyValue?.toString(),
        property?.valueEuro?.numerator.toString(), property?.valueEuro?.denominator.toString()])
    const previewCurrent = useRef(previewKey)
    previewCurrent.current = previewKey
    const record = state.identity === identity ? state.record : null
    const bitcoinPreview = bitcoinQuote?.key === previewKey && !busy && !record ? bitcoinQuote : null

    useEffect(() => {
        const subscription = AppState.addEventListener('change', value => {
            current.current.active = value === 'active'
            setActive(current.current.active)
        })
        return () => { subscription.remove(); current.current.visible = false }
    }, [])

    useEffect(() => {
        setError('')
        try { setState({ identity, record: controller.saved(identity) }) }
        catch { setError('Stato dell’ultimo invio non leggibile. Controlla la cronologia del wallet.') }
    }, [identity, visible, controller])

    useEffect(() => {
        if (!ready || !record?.hash || record.status === 'confirmed' || record.status === 'failed') return
        let stopped = false
        let timer: ReturnType<typeof setTimeout> | undefined
        const poll = async () => {
            let terminal = false
            try {
                const update = await controller.refresh()
                if (!stopped && current.current.visible && session().identity === identity) {
                    setState({ identity, record: update })
                    terminal = update?.status === 'confirmed' || update?.status === 'failed'
                    if (update?.status === 'confirmed') current.current.onConfirmed?.()
                    setError('')
                }
            } catch {
                if (!stopped) setError('Stato della transazione non raggiungibile. Il controllo riproverà automaticamente.')
            }
            if (!stopped && !terminal) timer = setTimeout(() => void poll(), 15000)
        }
        void poll()
        return () => { stopped = true; clearTimeout(timer) }
    }, [ready, identity, record?.hash, controller])

    useEffect(() => {
        setPropertyPreview(null)
        setBitcoinQuote(null)
        setPreviewError('')
        if (!ready || !['bitcoin', 'real-estate', 'usdt'].includes(asset ?? '') || (asset === 'bitcoin' && network !== 'blockchain') || (asset === 'real-estate' && !property) || !recipient.trim() || !amount.trim() || busy || record) return
        let stopped = false
        let timer: ReturnType<typeof setTimeout> | undefined
        const poll = async () => {
            try {
                if (asset === 'bitcoin') {
                    const quote = await controller.prepareBitcoin(recipient, amount)
                    if (!stopped && previewCurrent.current === previewKey) { setBitcoinQuote({ key: previewKey, fee: quote.fee }); setPreviewError('') }
                } else {
                    const quote = asset === 'real-estate' ? await controller.prepareProperty(recipient, amount) : await controller.prepareUsdt(recipient, amount)
                    if (!stopped && previewCurrent.current === previewKey) { setPropertyPreview(quote); setPreviewError('') }
                }
            } catch (cause) {
                if (!stopped && previewCurrent.current === previewKey) {
                    setPropertyPreview(null)
                    setBitcoinQuote(null)
                    setPreviewError(cause instanceof Error ? cause.message : 'Stima non disponibile')
                }
            }
            if (!stopped) timer = setTimeout(() => void poll(), 15000)
        }
        timer = setTimeout(() => void poll(), 500)
        return () => { stopped = true; clearTimeout(timer) }
    }, [previewKey, busy, record?.status, controller])

    const send = async (input: { recipient: string; amount: string }) => {
        if (gate.current || !session().ready) return
        gate.current = true
        setBusy(true)
        setError('')
        const initial = session().identity
        try {
            const result = await controller.submit({ ...input, ...(session().asset === 'real-estate' && propertyPreview ? {
                propertyQuote: { maxFee: propertyPreview.maxFee, token: propertyPreview.transfer.token }
            } : {}), ...(session().asset === 'usdt' && propertyPreview ? { approvedFee: propertyPreview.maxFee } : {}) })
            if (session().identity === initial) setState({ identity: initial, record: result })
        } catch (cause) {
            if (session().identity === initial) {
                try { setState({ identity: initial, record: controller.saved(initial) }) } catch {}
                setError(cause instanceof Error ? cause.message : 'Invio non riuscito')
            }
        } finally { gate.current = false; setBusy(false) }
    }
    const reset = () => {
        if (gate.current) return false
        try { controller.reset(); setState({ identity, record: null }); setError(''); return true }
        catch (cause) { setError(cause instanceof Error ? cause.message : 'Invio ancora in verifica'); return false }
    }
    const message = busy ? 'Preparazione e invio della transazione…'
        : record?.status === 'confirmed' ? 'Transazione confermata.'
        : record?.status === 'failed' ? 'Transazione fallita o scartata dalla rete.'
        : record?.status === 'pending' ? 'Transazione inviata. In attesa di conferma.'
        : record ? 'Esito dell’invio da verificare. Non ripetere la transazione.' : ''

    return { ready, busy, record, error: error || previewError, message, send, reset, propertyPreview, bitcoinPreview, propertyFeeAccount }
}
