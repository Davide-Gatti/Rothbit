import { isEthereumFeeRejected } from './ethereumSubmission'
import { canSendAsset } from '../frontend/sendAvailability'
import { isValidEthereumAddress } from '../frontend/ethereumAddress'
import { parseSellAmount } from '../frontend/sellAmount'
import type { createWalletOperations, WalletTransactionStatus } from './walletOperations'
import type { PropertyHolding } from '../frontend/realEstate'
import type { PropertySnapshot } from './propertyPortfolio'
import type { WalletNetwork } from './walletConfig'


type Operations = ReturnType<typeof createWalletOperations>
export type SendSession = {
    identity: string
    ready: boolean
    asset: string | undefined
    network: string | null
    walletNetwork: WalletNetwork
    property?: PropertyHolding
    configuration?: unknown
    bitcoin: Operations['bitcoin']
    ethereum: Operations['ethereum']
}
export type SendRecord = {
    status: 'submitting' | 'pending' | 'uncertain' | 'confirmed' | 'failed'
    recipient: string
    amount: string
    fee: string
    hash?: string
    kind?: 'property'
    token?: string
    tokenAmount?: string
    feeUnit?: 'USDT'
    userOperationHash?: string
    transactionHash?: string
}


// Il diario viene scritto prima del broadcast: un timeout non autorizza un secondo invio.
export function createSendTransaction({ session, journal, resolveToken, resolveProperty }: {
    session(): SendSession
    journal: { get(key: string): string | undefined; set(key: string, value: string): void }
    resolveToken(): Promise<{ address: string; decimals: 6 }>
    resolveProperty?(initial: SendSession): Promise<PropertySnapshot[]>
}) {

    let running = false
    let approval: { identity: string; recipient: string; amount: string; token: string; maximum: bigint; expires: number } | undefined
    const approve = (initial: SendSession, recipient: string, amount: string, token: string, maximum: bigint) => {
        approval = { identity: initial.identity, recipient: recipient.trim(), amount, token, maximum, expires: Date.now() + 60000 }
    }
    const key = (identity: string) => 'send:ethereum-v1:' + identity
    const saved = (identity = session().identity): SendRecord | null => {
        const raw = journal.get(key(identity))
        if (!raw) return null
        const record = JSON.parse(raw) as SendRecord
        if (!record || !['submitting', 'pending', 'uncertain', 'confirmed', 'failed'].includes(record.status) ||
            typeof record.recipient !== 'string' || !/^\d+$/.test(record.amount) || !/^\d+$/.test(record.fee) ||
            (record.kind !== undefined && (!['property'].includes(record.kind) || record.feeUnit !== 'USDT' || !record.token || !isValidEthereumAddress(record.token) || !/^\d+$/.test(record.tokenAmount ?? ''))) ||
            (record.hash !== undefined && (typeof record.hash !== 'string' || !record.hash))) {
            throw new Error('Stato dell’ultimo invio non leggibile')
        }
        return record
    }
    const write = (identity: string, record: SendRecord) => journal.set(key(identity), JSON.stringify(record))
    const assertCurrent = (initial: SendSession) => {
        const current = session()
        if (!current.ready || current.identity !== initial.identity || current.configuration !== initial.configuration || current.property?.address !== initial.property?.address ||
            current.property?.tokenBalance !== initial.property?.tokenBalance || current.property?.propertyValue !== initial.property?.propertyValue ||
            current.property?.valueEuro?.numerator !== initial.property?.valueEuro?.numerator || current.property?.valueEuro?.denominator !== initial.property?.valueEuro?.denominator) throw new Error('Invio annullato: wallet o rete cambiati')
    }

    const prepareProperty = async (initial: SendSession, recipient: string, amount: string) => {
        assertCurrent(initial)
        const selected = initial.property
        if (initial.asset !== 'real-estate' || initial.network !== 'ethereum' || !selected || !resolveProperty ||
            !isValidEthereumAddress(selected.address) || !selected.tokenBalance || !selected.valueEuro ||
            selected.valueEuro.numerator <= 0n || selected.valueEuro.denominator <= 0n) throw new Error('Property non disponibile')
        if (!isValidEthereumAddress(recipient.trim())) throw new Error('Indirizzo di destinazione non valido')
        const cents = parseSellAmount(amount, 2)
        if (!cents) throw new Error('Inserisci un importo valido')
        const value = BigInt(cents) * selected.valueEuro.denominator * selected.tokenBalance / (100n * selected.valueEuro.numerator)
        if (value <= 0n || value > selected.tokenBalance) throw new Error('Importo Property superiore al saldo o troppo piccolo')
        const snapshots = await resolveProperty(initial)
        assertCurrent(initial)
        const actual = snapshots.find(item => item.address === selected.address)
        if (!actual || actual.tag !== selected.code || actual.value !== selected.propertyValue || actual.supply !== selected.tokenSupply || actual.decimals !== 6) {
            throw new Error('Property o valutazione cambiata: aggiorna il portafoglio')
        }
        const feeToken = await resolveToken()
        const balance = await initial.ethereum.getTokenBalance(selected.address)
        const feeBalance = await initial.ethereum.getTokenBalance(feeToken.address)
        assertCurrent(initial)
        if (value > balance) throw new Error('Saldo Property insufficiente')
        const transfer = { token: selected.address, recipient: recipient.trim(), amount: value }
        const quote = await initial.ethereum.quoteTransfer(transfer)
        assertCurrent(initial)
        if (typeof quote.fee !== 'bigint' || quote.fee < 0n) throw new Error('Commissione USDT non valida')
        approve(initial, recipient, amount, transfer.token, quote.fee)
        return { transfer, fee: quote.fee, maxFee: quote.fee, feeBalance, amount: cents }

    }

    return {
        saved,
        async prepareBitcoin(recipient: string, amount: string) {
            const initial = { ...session() }
            assertCurrent(initial)
            if (initial.asset !== 'bitcoin' || initial.network !== 'blockchain' ||
                !canSendAsset(initial.asset, initial.network, recipient, initial.walletNetwork)) throw new Error('Destinatario Bitcoin non valido')
            const parsed = parseSellAmount(amount, 8)
            if (!parsed) throw new Error('Inserisci un importo valido')
            const quote = await initial.bitcoin.quoteSend({ to: recipient.trim(), value: BigInt(parsed) })
            assertCurrent(initial)
            if (typeof quote.fee !== 'bigint' || quote.fee < 0n) throw new Error('Commissione Bitcoin non valida')
            return { fee: quote.fee }
        },
        async prepareUsdt(recipient: string, amount: string) {
            const initial = { ...session() }
            assertCurrent(initial)
            if (initial.asset !== 'usdt' || initial.network !== 'ethereum' || !isValidEthereumAddress(recipient.trim())) throw new Error('Destinatario USDT non valido')
            const parsed = parseSellAmount(amount, 6)
            if (!parsed) throw new Error('Inserisci un importo valido')
            const token = await resolveToken()
            const transfer = { token: token.address, recipient: recipient.trim(), amount: BigInt(parsed) }
            const quote = await initial.ethereum.quoteTransfer(transfer)
            const feeBalance = await initial.ethereum.getTokenBalance(token.address)
            assertCurrent(initial)
            if (quote.fee < 0n) throw new Error('Commissione USDT non valida')
            approve(initial, recipient, amount, transfer.token, quote.fee)
            return { transfer, fee: quote.fee, maxFee: quote.fee, feeBalance, amount: parsed }
        },
        prepareProperty(recipient: string, amount: string) { return prepareProperty({ ...session() }, recipient, amount) },
        reset() {
            const record = saved()
            if (running || (record && record.status !== 'confirmed' && record.status !== 'failed')) {
                throw new Error('L’ultimo invio è ancora in verifica')
            }
            journal.set(key(session().identity), '')
        },
        async submit({ recipient, amount, propertyQuote, approvedFee }: { recipient: string; amount: string; propertyQuote?: { maxFee: bigint; token: string }; approvedFee?: bigint }) {

            if (running) throw new Error('Invio già in corso')
            running = true
            const initial = { ...session() }
            let record: SendRecord | null = null
            try {
                assertCurrent(initial)
                if (saved(initial.identity)) throw new Error('Invio già registrato: controlla il suo esito')
                const bitcoin = initial.asset === 'bitcoin' && initial.network === 'blockchain'
                const usdt = initial.asset === 'usdt' && initial.network === 'ethereum'
                const property = initial.asset === 'real-estate' && initial.network === 'ethereum' && !!initial.property
                if (property || usdt) {
                    if (!approval || approval.identity !== initial.identity || approval.recipient !== recipient.trim() ||
                        approval.amount !== amount || approval.expires <= Date.now() || approval.maximum !== (property ? propertyQuote?.maxFee : approvedFee)) {
                        throw new Error('Aggiorna e approva il preventivo USDT prima di confermare')
                    }
                }
                if (property) {
                    const prepared = await prepareProperty(initial, recipient, amount)
                    if (!propertyQuote || propertyQuote.token !== prepared.transfer.token || prepared.fee > propertyQuote.maxFee) throw new Error('Aggiorna la stima prima di confermare')
                    if (prepared.feeBalance < propertyQuote.maxFee) throw new Error('Saldo USDT insufficiente per le commissioni')
                    record = { status: 'submitting', recipient: prepared.transfer.recipient, amount: prepared.amount,
                        fee: propertyQuote.maxFee.toString(), feeUnit: 'USDT', kind: 'property',
                        token: prepared.transfer.token, tokenAmount: prepared.transfer.amount.toString() }
                    write(initial.identity, record)
                    assertCurrent(initial)
                    const result = await initial.ethereum.transfer(prepared.transfer, propertyQuote.maxFee)
                    if (!result.hash) throw new Error('Identificativo dell’invio non disponibile')
                    record = { ...record, status: 'pending', hash: result.hash, userOperationHash: result.userOperationHash, fee: result.fee.toString() }
                    write(initial.identity, record)
                    return record
                }
                if (!bitcoin && !usdt) throw new Error('Invio non disponibile per questo asset')
                const to = recipient.trim()
                if (!canSendAsset(initial.asset, initial.network, to, initial.walletNetwork)) throw new Error('Indirizzo di destinazione non valido per la rete selezionata')
                const parsed = parseSellAmount(amount, bitcoin ? 8 : 6)
                if (parsed == null) throw new Error('Inserisci un importo valido')
                const value = BigInt(parsed)
                const token = usdt ? await resolveToken() : null
                assertCurrent(initial)
                if (token && (token.decimals !== 6 || !isValidEthereumAddress(token.address))) throw new Error('Token USDT non valido')
                const transfer = { token: token?.address ?? '', recipient: to, amount: value }
                const quote = bitcoin ? await initial.bitcoin.quoteSend({ to, value }) : await initial.ethereum.quoteTransfer(transfer)
                assertCurrent(initial)
                if (typeof quote.fee !== 'bigint' || quote.fee < 0n) throw new Error('Commissione non valida')
                if (usdt && (approvedFee === undefined || quote.fee > approvedFee)) throw new Error('Aggiorna e approva il preventivo USDT prima di confermare')
                const balance = bitcoin ? await initial.bitcoin.getBalance() : await initial.ethereum.getTokenBalance(transfer.token)
                assertCurrent(initial)
                if (value + (usdt ? approvedFee! : quote.fee) > balance) throw new Error('Saldo insufficiente: considera anche le commissioni')
                record = { status: 'submitting', recipient: to, amount: parsed, fee: (usdt ? approvedFee! : quote.fee).toString(), ...(usdt ? { feeUnit: 'USDT' as const } : {}) }
                write(initial.identity, record)
                // Nessun await tra l’ultimo controllo della sessione e l’invocazione WDK.
                assertCurrent(initial)
                const result = bitcoin ? await initial.bitcoin.send({ to, value }) : await initial.ethereum.transfer(transfer, approvedFee!)
                if (!result.hash) throw new Error('Identificativo dell’invio non disponibile')
                record = { ...record, status: 'pending', hash: result.hash, ...(usdt ? { userOperationHash: result.hash } : {}), fee: result.fee.toString() }
                write(initial.identity, record)
                return record
            } catch (cause) {
                if (record) write(initial.identity, { ...record, status: initial.asset !== 'bitcoin' && isEthereumFeeRejected(cause) ? 'failed' : 'uncertain' })
                throw cause
            } finally { running = false }
        },
        async refresh() {

            const initial = { ...session() }
            const record = saved(initial.identity)
            if (!record?.hash || record.status === 'confirmed' || record.status === 'failed') return record
            assertCurrent(initial)
            const result: WalletTransactionStatus = initial.asset === 'bitcoin'
                ? await initial.bitcoin.getTransaction(record.hash) : await initial.ethereum.getTransaction(record.hash)
            assertCurrent(initial)
            if (result.hash !== record.hash) throw new Error('Identificativo della transazione non corrispondente')
            const settled = result.finality === 'confirmed' || result.finality === 'final'
            const failed = result.finality === 'dropped' || (settled && result.success === false)
            const confirmed = settled && (result.success === true || (initial.asset === 'bitcoin' && result.success !== false))
            const updated: SendRecord = { ...record, status: failed ? 'failed' : confirmed ? 'confirmed' : 'pending', transactionHash: result.transactionHash }
            write(initial.identity, updated)
            return updated
        }
    }
}
