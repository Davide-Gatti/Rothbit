import type { createEthereumSubmission } from './ethereumSubmission'
import type { useWalletManager } from '@tetherto/wdk-react-native-core'
import type { WalletAccountBtc, BtcTransaction, BtcUtxo, WaitForTransactionOptions, Finality } from '@tetherto/wdk-wallet-btc'
import type { WalletAccountEvmErc4337 } from '@tetherto/wdk-wallet-evm-erc-4337'


type BitcoinProxy = Pick<WalletAccountBtc,
    'getAddress' | 'getBalance' | 'quoteSendTransaction' | 'sendTransaction' | 'getTransaction' | 'waitForTransaction'
> & { getUtxos(): Promise<BtcUtxo[]> }

type EthereumProxy = Pick<WalletAccountEvmErc4337,
    'getAddress' | 'getTokenBalance' | 'quoteTransfer' | 'transfer' | 'getTransaction' | 'waitForTransaction' |
    'quoteSendTransaction' | 'sendTransaction'
>

type WalletLifecycle = Pick<ReturnType<typeof useWalletManager>,
    'generateMnemonic' | 'restoreWallet' | 'unlock' | 'lock'
>

export type BitcoinSendOptions = {
    to: string
    value: bigint
    feeRate?: bigint
    confirmationTarget?: number
}

export type EthereumTransferOptions = {
    token: string
    recipient: string
    amount: bigint
}

export type WalletTransactionStatus = {
    hash: string
    finality: Finality
    success?: boolean
    block?: number
    fee?: bigint
    confirmations?: number
    receipt?: unknown
    userOperationReceipt?: unknown
    userOperationHash?: string
    transactionHash?: string
}


//-------------------------------------------------------------------------------


// Valida gli input prima di contattare il worklet.
function requireText(value: string, field: string): string {

    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new Error(field + ': valore obbligatorio')
    }
    return value.trim()
}


function requireAmount(value: bigint, field: string): bigint {

    if (typeof value !== 'bigint' || value <= 0n) {
        throw new Error(field + ': usare un bigint positivo in unità minime')
    }
    return value
}


// HRPC restituisce bigint come stringhe; non passare mai attraverso Number().
function readInteger(value: unknown, field: string): bigint {

    if (typeof value === 'bigint') return value
    if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value)
    if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value)
    throw new Error(field + ': risposta WDK non valida')
}


function readRecord(value: unknown): Record<string, unknown> {

    if (!value || typeof value !== 'object') {
        throw new Error('Il worklet WDK non ha restituito una risposta valida')
    }
    return value as Record<string, unknown>
}


function readQuote(value: unknown) {

    const response = readRecord(value)
    return { fee: readInteger(response.fee, 'fee') }
}


function readStatus(value: unknown): WalletTransactionStatus {

    const response = readRecord(value)
    if (!['pending', 'confirmed', 'final', 'dropped'].includes(String(response.finality))) {
        throw new Error('Stato transazione WDK non valido')
    }
    return {
        hash: requireText(response.hash as string, 'hash'),
        finality: response.finality as Finality,
        success: response.success as boolean | undefined,
        block: response.block as number | undefined,
        fee: response.fee === undefined ? undefined : readInteger(response.fee, 'fee'),
        confirmations: response.confirmations as number | undefined,
        // Ricevuta nativa opaca: non viene ricostruita come oggetto con metodi.
        receipt: response.receipt
    }
}


function bitcoinTransaction(options: BitcoinSendOptions): BtcTransaction {

    if (options.confirmationTarget !== undefined &&
        (!Number.isSafeInteger(options.confirmationTarget) || options.confirmationTarget <= 0)) {
        throw new Error('confirmationTarget: usare un intero positivo')
    }
    return {
        to: requireText(options.to, 'to'),
        value: requireAmount(options.value, 'value'),
        feeRate: options.feeRate === undefined ? undefined : requireAmount(options.feeRate, 'feeRate'),
        confirmationTarget: options.confirmationTarget
    }
}


function ethereumTransfer(options: EthereumTransferOptions) {

    return {
        token: requireText(options.token, 'token'),
        recipient: requireText(options.recipient, 'recipient'),
        amount: requireAmount(options.amount, 'amount')
    }
}


//-------------------------------------------------------------------------------


// Adatta i proxy ufficiali; creazione delle chiavi e firma sono responsabilità WDK.
export function createWalletOperations({
    walletManager, bitcoin, ethereum, requireReady, submission, feeToken
}: {
    walletManager: WalletLifecycle
    bitcoin: BitcoinProxy
    ethereum: EthereumProxy
    requireReady(network: 'bitcoin' | 'ethereum'): void
    submission?: ReturnType<typeof createEthereumSubmission>
    feeToken?(): string
}) {

    // La seed e lo storage WDK sono locali; i servizi di rete servono agli account.
    const createNewWallet = async (walletId: string): Promise<string> => {

        const identifier = requireText(walletId, 'walletId')
        const mnemonic = await walletManager.generateMnemonic(24)
        await walletManager.restoreWallet(mnemonic, identifier)
        return mnemonic
    }


    const restoreWalletFromSeed = async (mnemonic: string, walletId: string): Promise<string> => {

        return walletManager.restoreWallet(
            requireText(mnemonic, 'mnemonic'),
            requireText(walletId, 'walletId')
        )
    }


    const unlockWallet = async (walletId?: string): Promise<void> => {

        await walletManager.unlock(walletId === undefined ? undefined : requireText(walletId, 'walletId'))
    }


    const bitcoinOperations = {

        async getAddress(): Promise<string> {

            requireReady('bitcoin')
            return requireText(await bitcoin.getAddress(), 'address')
        },

        async getBalance(): Promise<bigint> {

            requireReady('bitcoin')
            return readInteger(await bitcoin.getBalance(), 'balance')
        },

        async getUtxos() {

            requireReady('bitcoin')
            const utxos = await bitcoin.getUtxos()
            if (!Array.isArray(utxos)) throw new Error('Risposta UTXO WDK non valida')
            return utxos.map(utxo => ({ ...utxo, value: readInteger(utxo.value, 'utxo.value') }))
        },

        async quoteSend(options: BitcoinSendOptions) {

            requireReady('bitcoin')
            return readQuote(await bitcoin.quoteSendTransaction(bitcoinTransaction(options)))
        },

        async send(options: BitcoinSendOptions) {

            requireReady('bitcoin')
            const response = readRecord(await bitcoin.sendTransaction(bitcoinTransaction(options)))
            return { hash: requireText(response.hash as string, 'hash'), ...readQuote(response) }
        },

        async getTransaction(hash: string) {

            requireReady('bitcoin')
            return readStatus(await bitcoin.getTransaction(requireText(hash, 'hash')))
        },

        async waitForTransaction(hash: string, options?: WaitForTransactionOptions) {

            requireReady('bitcoin')
            return readStatus(await bitcoin.waitForTransaction(requireText(hash, 'hash'), options))
        }
    }


    const ethereumStatus = (value: unknown): WalletTransactionStatus => {
        const response = readRecord(value)
        const status = readStatus(response)
        const operationReceipt = response.userOperationReceipt as { success?: boolean; receipt?: { transactionHash?: string }; transactionHash?: string } | undefined
        // fee del receipt WDK è actualGasCost in ETH: non è un addebito USDT.
        const { fee, ...withoutNativeFee } = status
        submission?.confirmed(status.hash, operationReceipt?.success, status.finality)
        return { ...withoutNativeFee, receipt: status.receipt ?? operationReceipt?.receipt,
            userOperationReceipt: response.userOperationReceipt, success: operationReceipt?.success,
            userOperationHash: status.hash,
            transactionHash: operationReceipt?.receipt?.transactionHash ?? operationReceipt?.transactionHash }
    }
    const maximum = (fee: bigint) => {
        if (typeof fee !== 'bigint' || fee < 0n) throw new Error('Limite USDT non valido')
        return fee
    }
    const checkFeeBalance = async (maximum: bigint, transfer?: EthereumTransferOptions) => {
        if (!feeToken) throw new Error('Configurazione USDT per le commissioni mancante')
        const token = feeToken()
        const balance = readInteger(await ethereum.getTokenBalance(token), 'balance')
        const sameToken = transfer?.token.toLowerCase() === token.toLowerCase()
        if (balance < maximum + (sameToken ? transfer!.amount : 0n)) throw new Error('Saldo USDT insufficiente per importo e commissioni')
        if (transfer && !sameToken && readInteger(await ethereum.getTokenBalance(transfer.token), 'balance') < transfer.amount) throw new Error('Saldo asset insufficiente')
        requireReady('ethereum')
    }
    const requireCalls = (transaction: unknown) => {
        const calls = Array.isArray(transaction) ? transaction : [transaction]
        if (!calls.length || calls.some(call => !call || typeof call !== 'object' || 'sender' in call || 'signature' in call ||
            typeof call.to !== 'string')) throw new Error('Usare chiamate Ethereum non firmate con un preventivo USDT')
    }
    const ethereumOperations = {
        async getAddress() { requireReady('ethereum'); return requireText(await ethereum.getAddress(), 'address') },
        async getTokenBalance(token: string) { requireReady('ethereum'); return readInteger(await ethereum.getTokenBalance(requireText(token, 'token')), 'balance') },
        async quoteTransfer(options: EthereumTransferOptions) {
            requireReady('ethereum')
            return readQuote(await ethereum.quoteTransfer(ethereumTransfer(options)))
        },
        async transfer(options: EthereumTransferOptions, transferMaxFee: bigint) {
            requireReady('ethereum')
            const transfer = ethereumTransfer(options)
            maximum(transferMaxFee)
            if (feeToken) await checkFeeBalance(transferMaxFee, transfer)
            const reservation = submission?.reserve()
            let response
            try { response = readRecord(await ethereum.transfer(transfer, {
                transferMaxFee: maximum(transferMaxFee), isSponsored: false, useNativeCoins: false
            })) } catch (cause) {
                if (reservation) submission!.rejected(reservation, cause)
                throw cause
            }
            const hash = requireText(response.hash as string, 'userOperationHash')
            if (reservation) submission!.submitted(reservation, hash)
            return { hash, userOperationHash: hash, ...readQuote(response) }
        },
        async quoteSendTransaction(transaction: Parameters<WalletAccountEvmErc4337['quoteSendTransaction']>[0]) {
            requireReady('ethereum')
            requireCalls(transaction)
            return readQuote(await ethereum.quoteSendTransaction(transaction))
        },
        async sendTransaction(transaction: Parameters<WalletAccountEvmErc4337['sendTransaction']>[0], transactionMaxFee: bigint, beforeSend?: () => void) {
            requireReady('ethereum')
            requireCalls(transaction)
            maximum(transactionMaxFee)
            await checkFeeBalance(transactionMaxFee)
            beforeSend?.()
            const reservation = submission?.reserve()
            let response
            try { response = readRecord(await ethereum.sendTransaction(transaction, {
                transactionMaxFee: maximum(transactionMaxFee), isSponsored: false, useNativeCoins: false
            })) } catch (cause) {
                if (reservation) submission!.rejected(reservation, cause)
                throw cause
            }
            const hash = requireText(response.hash as string, 'userOperationHash')
            if (reservation) submission!.submitted(reservation, hash)
            return { hash, userOperationHash: hash, ...readQuote(response) }
        },
        async getTransaction(hash: string) {
            requireReady('ethereum')
            try { return ethereumStatus(await ethereum.getTransaction(requireText(hash, 'userOperationHash'))) }
            catch (cause) {
                let message = typeof cause === 'string' ? cause : cause && typeof cause === 'object' && 'message' in cause ? cause.message : undefined
                if (typeof message === 'string' && message.startsWith('{')) {
                    try { message = JSON.parse(message).message } catch { /* Conserva gli errori non JSON. */ }
                }
                if (/^0x[0-9a-fA-F]{64}$/.test(hash) && message === `No user operation found for '${hash}'.`) return { hash, userOperationHash: hash, finality: 'pending' as const }
                throw cause
            }
        },
        async waitForTransaction(hash: string, options?: WaitForTransactionOptions) {
            requireReady('ethereum')
            return ethereumStatus(await ethereum.waitForTransaction(requireText(hash, 'userOperationHash'), options))
        }
    }

    return {
        createNewWallet,
        restoreWalletFromSeed,
        unlockWallet,
        lockWallet: async () => { await walletManager.lock() },
        bitcoin: bitcoinOperations,
        ethereum: ethereumOperations
    }
}
