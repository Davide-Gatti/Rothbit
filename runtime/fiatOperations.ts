import { isEthereumFeeRejected, type createEthereumSubmission } from './ethereumSubmission'
export type FiatAsset = 'btc' | 'usdt' | 'xaut'
export type SandboxFiatToken = { tokenAddress: string; decimals: number; chainId: number; quoteAsset: string; label: string }
export type FiatQuote = {
    sandbox?: SandboxFiatToken
    cryptoAmount: string
    fiatAmount: string
    fee: string
    decimals: number
    recipient: string
    code: string
    networkCode: string
    expiresAt: string
}
export type FiatUnavailableReason = 'unsupported' | 'sandbox' | 'suspended' | 'ambiguous' | 'ethereum'
export type FiatAvailability = {
    euro?: { metadata: { minBuyAmount?: number | null; maxBuyAmount?: number | null } }
    reasons: Record<FiatAsset, FiatUnavailableReason | null>
    assets: Record<FiatAsset, null | { sandbox?: SandboxFiatToken; code: string; decimals: number; metadata: { precision?: number; minSellAmount?: number | null; maxSellAmount?: number | null; metadata: { contractAddress: string } } }>
}
export type SellQuote = FiatQuote & { externalTransactionId: string; asset: FiatAsset }
export type SellDepositRequest = {
    transactionId: string
    cryptoCurrency: { code: string; networkCode: string | null; contractAddress: string | null }
    fiatCurrency: { code: string }
    cryptoCurrencyAmount: string
    cryptoCurrencyAmountSmallestDenomination: string
    depositWalletAddress: string
    depositWalletAddressTag: string | null
}
export type SellDepositQuote = {
    fee: string; to: string; cryptoAmount: string; transactionId: string; fiatAmount: string; expiresAt: string
}
export type FiatProxy = {
    getAvailability(): Promise<FiatAvailability>
    quoteBuyForWallet(options: { asset: FiatAsset; fiatAmountCents: string }): Promise<FiatQuote>
    createBuyUrl(options: { asset: FiatAsset; fiatAmountCents: string; recipient: string; code: string }): Promise<{ buyUrl: string }>
    getTransactionDetail(id: string): Promise<{ status: string; cryptoAsset: string; fiatCurrency: string }>
    getSellAvailability(): Promise<FiatAvailability>
    quoteSellForWallet(options: { asset: FiatAsset; cryptoAmount: string; externalTransactionId: string }): Promise<SellQuote>
    createSellUrl(options: SellQuote): Promise<{ sellUrl: string }>
    quoteSellDeposit(options: { asset: FiatAsset; externalTransactionId: string; deposit: SellDepositRequest }): Promise<SellDepositQuote>
    sendSellDeposit(options: { asset: FiatAsset; externalTransactionId: string; deposit: SellDepositRequest; maxFee: string; fiatAmount: string; expiresAt: string }): Promise<{ hash: string; fee: string; userOperationHash?: string; transactionHash?: string }>
    getSellTransactionDetail(options: { id: string; externalTransactionId: string }): Promise<{ status: string; cryptoAsset: string; fiatCurrency: string }>
}


export function createFiatOperations({ bitcoin, ethereum, requireReady, identity, deposits, submission, confirmEthereum }: {
    bitcoin: FiatProxy
    ethereum: FiatProxy
    requireReady(asset: FiatAsset): void
    submission?: ReturnType<typeof createEthereumSubmission>
    confirmEthereum?(hash: string): Promise<{ success?: boolean; transactionHash?: string; finality: string }>
    identity(): string
    deposits?: { get(key: string): string | undefined; set(key: string, value: string): void }
}) {

    const protocol = (asset: FiatAsset) => {
        if (!['btc', 'usdt', 'xaut'].includes(asset)) throw new Error('Asset MoonPay non supportato')
        requireReady(asset)
        return asset === 'btc' ? bitcoin : ethereum
    }
    const request = (asset: FiatAsset, fiatAmountCents: bigint | string) => {
        if (!/^\d+$/.test(String(fiatAmountCents)) || BigInt(fiatAmountCents) < 2000n) {
            throw new Error('Importo minimo: 20,00 EUR')
        }
        return { asset, fiatAmountCents: String(fiatAmountCents) }
    }
    const journal = deposits ?? new Map<string, string>()
    const sellProtocol = (quote: SellQuote & { identity: string }) => {
        if (quote.identity !== identity()) throw new Error('Wallet cambiato: aggiornare il preventivo')
        return protocol(quote.asset)
    }
    const getSavedSale = (): { quote: SellQuote & { identity: string }; transactionId: string } | null => {
        const saved = journal.get('sale:' + identity())
        if (!saved) return null
        try {
            const value = JSON.parse(saved)
            return value?.quote?.identity === identity() && /^[a-zA-Z0-9-]{1,128}$/.test(value.transactionId ?? '') ? value : null
        } catch { return null }
    }
    return {
        getSavedSale,
        async getSellAvailability() {
            const current = identity()
            const result = await protocol('btc').getSellAvailability()
            protocol('btc')
            if (identity() !== current) throw new Error('Wallet cambiato: aggiornare il preventivo')
            if (!result?.assets || !result.reasons || !['btc', 'usdt', 'xaut'].every(asset =>
                Object.hasOwn(result.assets, asset) && Object.hasOwn(result.reasons, asset))) throw new Error('Disponibilità MoonPay non valida')
            return result
        },
        async quoteSell({ asset, cryptoAmount, externalTransactionId }: { asset: FiatAsset; cryptoAmount: string; externalTransactionId: string }) {
            if (!/^\d{1,30}$/.test(cryptoAmount) || BigInt(cryptoAmount) <= 0n) throw new Error('Importo crypto non valido')
            const current = identity()
            const quote = await protocol(asset).quoteSellForWallet({ asset, cryptoAmount, externalTransactionId })
            protocol(asset)
            if (identity() !== current) throw new Error('Wallet cambiato: aggiornare il preventivo')
            if (quote.cryptoAmount !== cryptoAmount || quote.asset !== asset || quote.externalTransactionId !== externalTransactionId ||
                !/^\d+$/.test(quote.fiatAmount) || !/^\d+$/.test(quote.fee)) throw new Error('Preventivo MoonPay non valido')
            return { ...quote, identity: current }
        },
        async createSellUrl(quote: SellQuote & { identity: string }) {
            if (!(Date.parse(quote.expiresAt) > Date.now())) throw new Error('Preventivo scaduto: aggiornalo prima di continuare')
            const result = await sellProtocol(quote).createSellUrl(quote)
            sellProtocol(quote)
            return result
        },
        async quoteSellDeposit(quote: SellQuote & { identity: string }, deposit: SellDepositRequest) {
            const result = await sellProtocol(quote).quoteSellDeposit({ asset: quote.asset, externalTransactionId: quote.externalTransactionId, deposit })
            sellProtocol(quote)
            if (!/^\d+$/.test(result.fee) || !/^\d+$/.test(result.fiatAmount) || result.to !== deposit.depositWalletAddress ||
                result.cryptoAmount !== quote.cryptoAmount || result.transactionId !== deposit.transactionId ||
                !(Date.parse(result.expiresAt) > Date.now())) throw new Error('Deposito MoonPay non valido')
            journal.set('sale:' + quote.identity, JSON.stringify({ quote, transactionId: deposit.transactionId }))
            return result
        },
        async sendSellDeposit(quote: SellQuote & { identity: string }, deposit: SellDepositRequest, approved: SellDepositQuote) {
            const proxy = sellProtocol(quote)
            if (approved.to !== deposit.depositWalletAddress || approved.cryptoAmount !== quote.cryptoAmount ||
                approved.transactionId !== deposit.transactionId || !/^\d+$/.test(approved.fee) ||
                !(Date.parse(approved.expiresAt) > Date.now())) throw new Error('Deposito MoonPay non valido')
            const key = JSON.stringify([quote.identity, deposit.transactionId])
            if (journal.get(key)) throw new Error('Deposito già inviato o in verifica: non ripetere l’invio')
            if (quote.asset === 'xaut' && (!submission || !confirmEthereum)) throw new Error('Conferma Ethereum non disponibile')
            const reservation = quote.asset !== 'btc' ? submission?.reserve() : undefined
            journal.set(key, 'pending')
            let result
            try { result = await proxy.sendSellDeposit({ asset: quote.asset, externalTransactionId: quote.externalTransactionId, deposit,
                maxFee: approved.fee, fiatAmount: approved.fiatAmount, expiresAt: approved.expiresAt }) } catch (cause) {
                if (reservation) {
                    submission!.rejected(reservation, cause)
                    if (isEthereumFeeRejected(cause)) journal.set(key, '')
                }
                throw cause
            }
            if (!result.hash) throw new Error('Esito deposito non disponibile')
            journal.set(key, JSON.stringify(result))
            if (reservation && result.userOperationHash) {
                submission!.submitted(reservation, result.userOperationHash)
                const receipt = await confirmEthereum!(result.userOperationHash)
                submission!.confirmed(result.userOperationHash, receipt.success, receipt.finality)
                if (receipt.success !== true || !receipt.transactionHash) throw new Error('Deposito Ethereum in verifica o non riuscito')
                const confirmed = { ...result, hash: receipt.transactionHash, transactionHash: receipt.transactionHash }
                journal.set(key, JSON.stringify(confirmed))
                return confirmed
            }
            return result
        },
        async getSellTransactionDetail(quote: SellQuote & { identity: string }, id: string) {
            if (!/^[a-zA-Z0-9-]{1,128}$/.test(id)) throw new Error('ID transazione non valido')
            const result = await sellProtocol(quote).getSellTransactionDetail({ id, externalTransactionId: quote.externalTransactionId })
            sellProtocol(quote)
            if (!['in_progress', 'completed', 'failed'].includes(result.status)) throw new Error('Stato MoonPay non valido')
            if (result.status === 'completed' || result.status === 'failed') {
                const saved = getSavedSale()
                if (saved?.transactionId === id && saved.quote.externalTransactionId === quote.externalTransactionId) {
                    journal.set('sale:' + quote.identity, '')
                }
            }
            return result
        },
        async getAvailability() {
            const current = identity()
            const result = await protocol('btc').getAvailability()
            protocol('btc')
            if (identity() !== current) throw new Error('Wallet cambiato: aggiornare la disponibilità')
            if (!result?.assets || !result.reasons || !['btc', 'usdt', 'xaut'].every(asset =>
                Object.hasOwn(result.assets, asset) && Object.hasOwn(result.reasons, asset))) {
                throw new Error('Disponibilità MoonPay non valida')
            }
            return result
        },
        async quoteBuy({ asset, fiatAmountCents }: { asset: FiatAsset; fiatAmountCents: bigint | string }) {
            const current = identity()
            const quote = await protocol(asset).quoteBuyForWallet(request(asset, fiatAmountCents))
            protocol(asset)
            if (identity() !== current) throw new Error('Wallet cambiato: aggiornare il preventivo')
            for (const value of [quote.cryptoAmount, quote.fiatAmount, quote.fee]) {
                if (!/^\d+$/.test(value)) throw new Error('Preventivo MoonPay non valido')
            }
            return { ...quote, identity: current, asset, fiatAmountCents: String(fiatAmountCents) }
        },
        async createBuyUrl(quote: FiatQuote & { identity: string; asset: FiatAsset; fiatAmountCents: string }) {
            const current = identity()
            if (current !== quote.identity || !(Date.parse(quote.expiresAt) > Date.now())) {
                throw new Error('Preventivo scaduto: aggiornalo prima di continuare')
            }
            const result = await protocol(quote.asset).createBuyUrl({
                ...request(quote.asset, quote.fiatAmountCents), recipient: quote.recipient, code: quote.code
            })
            protocol(quote.asset)
            if (identity() !== current) throw new Error('Wallet cambiato: aggiornare il preventivo')
            return result
        },
        async getTransactionDetail(id: string) {
            if (!/^[a-zA-Z0-9-]{1,128}$/.test(id)) throw new Error('ID MoonPay non valido')
            return protocol('btc').getTransactionDetail(id)
        }
    }
}
