const official = require('@tetherto/wdk-protocol-fiat-moonpay', { with: { imports: 'bare-node-runtime/imports' } })
const MoonPayProtocol = official.default || official
const { MAINNET_XAUT, MOONPAY_TEST_TOKEN, sandboxBuyAvailability, assetAvailability, checkLimits, checkRecipient, units } = require('./policy.cjs')


const sellState = new WeakMap()


// La firma URL è sul backend; seed e firma delle crypto restano WDK sul dispositivo.
class RothbitMoonPay extends MoonPayProtocol {

    constructor(account, config) {

        super(account, {
            apiKey: config.apiKey, environment: config.environment,
            signUrl: async url => {
                let response
                try {
                    response = await fetch(config.signingEndpoint, {
                        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.accessToken },
                        body: JSON.stringify({ url }), signal: AbortSignal.timeout(15000), redirect: 'error'
                    })
                } catch { throw new Error('Servizio di firma MoonPay non raggiungibile. Riprova.') }
                if (!response.ok) {
                    const safe = ['Accesso negato', 'Troppe richieste', 'Checkout MoonPay non valido o servizio non disponibile',
                        'Usare JSON', 'Richiesta troppo grande', 'Richiesta non valida', 'Percorso non disponibile']
                    let payload
                    try { payload = await response.json() } catch {}
                    throw new Error(safe.includes(payload?.error) ? payload.error : 'Firma MoonPay HTTP ' + response.status)
                }
                try {
                    const result = await response.json()
                    if (typeof result?.url !== 'string' || result.url.length > 4096) throw new Error()
                    const signed = new URL(result.url)
                    if (signed.searchParams.getAll('signature').length !== 1 || !signed.searchParams.get('signature') ||
                        signed.searchParams.getAll('allowedIpAddress').length !== 1 ||
                        !/^[a-zA-Z0-9+/]{43}=$/.test(signed.searchParams.get('allowedIpAddress') ?? '')) throw new Error()
                    const suffix = result.url.slice(url.length)
                    if (!result.url.startsWith(url) || !/^&allowedIpAddress=[^&]+&signature=[^&]+$/.test(suffix) || signed.hash) throw new Error()
                    return result.url
                } catch { throw new Error('Risposta firma MoonPay non valida') }
            }
        })
        this.rothbitConfig = config
        let configurations = sellState.get(account)
        if (!configurations) { configurations = new WeakMap(); sellState.set(account, configurations) }
        let state = configurations.get(config)
        if (!state) { state = { sessions: new Map(), deposits: new Map() }; configurations.set(config, state) }
        this.sellSessions = state.sessions
        this.sellDeposits = state.deposits
    }


    async getAvailability(direction = 'buy') {

        const [assets, currencies] = await Promise.all([super.getSupportedCryptoAssets(), super.getSupportedFiatCurrencies()])
        const euro = currencies.find(currency => currency.code === 'eur')
        if (!euro || euro.decimals !== 2) throw new Error('Euro non disponibile su MoonPay')
        const available = {}, reasons = {}
        for (const asset of ['btc', 'usdt', 'xaut']) {
            const sandbox = asset === 'xaut' ? sandboxBuyAvailability(assets, this.rothbitConfig.environment, this.rothbitConfig.walletNetwork, direction) : null
            const selection = sandbox ?? assetAvailability(assets, asset, this.rothbitConfig.environment, direction)
            available[asset] = selection.asset; reasons[asset] = selection.reason
            if (asset === 'btc' || !selection.asset) continue
            const selected = selection.asset
            if (sandbox) {
                if (this.rothbitConfig.chainId !== 11155111 || !this.rothbitConfig.ethereumProxyUrl || !this.rothbitConfig.proxyAccessToken) {
                    available[asset] = null; reasons[asset] = 'ethereum'; continue
                }
                let token
                try {
                    const response = await fetch(this.rothbitConfig.ethereumProxyUrl.replace(/\/+$/, '') + '/moonpay-token', {
                        headers: { Authorization: 'Bearer ' + this.rothbitConfig.proxyAccessToken }, signal: AbortSignal.timeout(15000), redirect: 'error'
                    })
                    if (!response.ok) throw new Error()
                    token = await response.json()
                } catch { throw new Error('Verifica MoonPayToken Sepolia non disponibile. Riprova.') }
                if (token.chainId !== 11155111 || token.verified !== true || token.decimals !== 18 ||
                    token.tokenAddress?.toLowerCase() !== MOONPAY_TEST_TOKEN) {
                    available[asset] = null; reasons[asset] = 'ethereum'; continue
                }
                available[asset] = { ...selected, sandbox: { tokenAddress: MOONPAY_TEST_TOKEN, decimals: token.decimals,
                    chainId: token.chainId, quoteAsset: 'USDC', label: 'MoonPayToken' } }
                continue
            }
            const contract = selected.metadata?.metadata?.contractAddress
            // supportsTestMode non indica supporto per Sepolia.
            if (this.rothbitConfig.walletNetwork !== 'mainnet' || this.rothbitConfig.chainId !== 1 || selected.decimals !== 6 ||
                typeof contract !== 'string' || contract.toLowerCase() !== (asset === 'xaut' ? MAINNET_XAUT : this.rothbitConfig.usdtAddress)?.toLowerCase() ||
                (asset === 'xaut' && (String(selected.metadata?.metadata?.chainId) !== '1' ||
                    !/^0x[0-9a-fA-F]{40}$/.test(this.rothbitConfig.usdtAddress ?? '')))) {
                available[asset] = null; reasons[asset] = 'ethereum'; continue
            }
            let payload
            try {
                const response = await fetch(this.rothbitConfig.ethereumProxyUrl.replace(/\/+$/, '') + (asset === 'xaut' ? '/xaut' : '/config'), {
                    headers: { Authorization: 'Bearer ' + this.rothbitConfig.proxyAccessToken }, signal: AbortSignal.timeout(15000), redirect: 'error'
                })
                if (!response.ok) throw new Error()
                payload = await response.json()
            } catch { throw new Error('Verifica token Ethereum non disponibile. Riprova.') }
            if (payload.chainId !== 1 || payload.verified !== true || payload.decimals !== 6 || (asset === 'xaut' ? payload.xautAddress : payload.usdtAddress)?.toLowerCase() !== contract.toLowerCase() ||
                (asset === 'xaut' && payload.usdtAddress?.toLowerCase() !== this.rothbitConfig.usdtAddress?.toLowerCase())) {
                available[asset] = null; reasons[asset] = 'ethereum'
            }
        }
        return { assets: available, reasons, euro }
    }


    async getSellAvailability() {

        return this.getAvailability('sell')
    }


    async prepareSell({ asset, cryptoAmount }) {

        if (!/^\d{1,30}$/.test(String(cryptoAmount)) || BigInt(cryptoAmount) <= 0n) throw new Error('Importo crypto non valido')
        const availability = await this.getSellAvailability()
        const selected = availability.assets[asset]
        if (!selected) throw new Error('Asset non disponibile')
        const amount = BigInt(cryptoAmount)
        const precision = selected.metadata.precision
        if (!Number.isInteger(precision) || precision < 0 || precision > selected.decimals ||
            amount % (10n ** BigInt(selected.decimals - precision)) !== 0n) throw new Error('Precisione vendita non supportata da MoonPay')
        checkLimits(amount, selected.metadata, selected.decimals, 'sell')
        const recipient = await this._account.getAddress()
        checkRecipient(recipient, selected.metadata, this.rothbitConfig.walletNetwork)
        const token = selected.metadata.metadata?.contractAddress
        const balance = asset === 'btc' ? await this._account.getBalance() : await this._account.getTokenBalance(token)
        if (BigInt(balance) < amount) throw new Error('Saldo insufficiente per la vendita')
        return { selected, amount, recipient, balance: BigInt(balance), token }
    }


    async quoteSellForWallet(options) {

        const { selected, amount, recipient } = await this.prepareSell(options)
        if (!/^[a-zA-Z0-9-]{1,128}$/.test(options.externalTransactionId ?? '') || this.sellSessions.has(options.externalTransactionId)) {
            throw new Error('Identificativo vendita non valido')
        }
        const quote = await super.quoteSell({ cryptoAsset: selected.code, fiatCurrency: 'eur', cryptoAmount: amount })
        if (quote.cryptoAmount !== amount || quote.fiatAmount <= 0n || quote.fee < 0n) throw new Error('Preventivo MoonPay non valido')
        const expiresAt = quote.metadata.expiresAt || new Date(Date.now() + 60000).toISOString()
        if (!(Date.parse(expiresAt) > Date.now())) throw new Error('Preventivo scaduto: aggiornalo prima di continuare')
        const result = {
            cryptoAmount: amount.toString(), fiatAmount: quote.fiatAmount.toString(), fee: quote.fee.toString(),
            decimals: selected.decimals, recipient, code: selected.code, networkCode: selected.networkCode, expiresAt,
            externalTransactionId: options.externalTransactionId, asset: options.asset
        }
        this.sellSessions.set(options.externalTransactionId, result)
        return result
    }


    async createSellUrl(options) {

        const session = this.sellSessions.get(options.externalTransactionId)
        if (!session || session.asset !== options.asset || session.cryptoAmount !== options.cryptoAmount ||
            session.recipient !== options.recipient || session.code !== options.code || !(Date.parse(session.expiresAt) > Date.now())) {
            throw new Error('Preventivo scaduto: aggiornalo prima di continuare')
        }
        const { selected, amount, recipient } = await this.prepareSell(options)
        if (recipient !== session.recipient || selected.code !== session.code) throw new Error('Wallet cambiato: aggiornare il preventivo')
        const result = await super.sell({
            cryptoAsset: selected.code, fiatCurrency: 'eur', cryptoAmount: amount, refundAddress: recipient,
            config: { lockAmount: true, showWalletAddressForm: false, externalTransactionId: session.externalTransactionId,
                mpSdk: JSON.stringify({ version: '1.1.8', environment: this.rothbitConfig.environment, flow: 'sell', variant: 'webview', platform: 'rn' }) }
        })
        const url = new URL(result?.sellUrl)
        const host = this.rothbitConfig.environment === 'sandbox' ? 'sell-sandbox.moonpay.com' : 'sell.moonpay.com'
        if (url.protocol !== 'https:' || url.host !== host || url.pathname !== '/' || url.username || url.password || url.hash ||
            url.searchParams.get('refundWalletAddress') !== recipient || url.searchParams.get('baseCurrencyCode') !== selected.code ||
            !url.searchParams.get('signature') || units(url.searchParams.get('baseCurrencyAmount'), selected.decimals) !== amount) throw new Error('Risposta checkout MoonPay non valida')
        session.opened = true
        return result
    }


    async verifySellDeposit(options) {

        const session = this.sellSessions.get(options.externalTransactionId)
        const request = options.deposit
        if (!session?.opened || session.asset !== options.asset || !request ||
            !/^[a-zA-Z0-9-]{1,128}$/.test(request.transactionId ?? '') ||
            request.cryptoCurrency?.code !== session.code || request.cryptoCurrency?.networkCode !== session.networkCode ||
            request.fiatCurrency?.code !== 'eur' || request.cryptoCurrencyAmountSmallestDenomination !== session.cryptoAmount ||
            (request.depositWalletAddressTag != null && request.depositWalletAddressTag !== '')) throw new Error('Deposito MoonPay non valido')
        const { selected, amount, recipient, balance, token } = await this.prepareSell({ asset: session.asset, cryptoAmount: session.cryptoAmount })
        if (recipient !== session.recipient || selected.code !== session.code ||
            (session.asset !== 'btc' && request.cryptoCurrency.contractAddress?.toLowerCase() !== token?.toLowerCase()) ||
            units(request.cryptoCurrencyAmount, selected.decimals) !== amount) throw new Error('Deposito MoonPay non valido')
        checkRecipient(request.depositWalletAddress, selected.metadata, this.rothbitConfig.walletNetwork)
        if (request.depositWalletAddress === recipient) throw new Error('Deposito MoonPay non valido')
        const detail = await super.getTransactionDetail(request.transactionId, 'sell')
        const transaction = detail.metadata
        if (transaction.id !== request.transactionId || transaction.status !== 'waitingForDeposit' || transaction.depositHash ||
            transaction.externalTransactionId !== session.externalTransactionId || transaction.refundWalletAddress !== recipient ||
            transaction.baseCurrency?.code !== session.code || transaction.baseCurrency?.metadata?.networkCode !== session.networkCode ||
            (session.asset === 'xaut' && transaction.baseCurrency?.metadata?.contractAddress?.toLowerCase() !== token?.toLowerCase()) ||
            transaction.quoteCurrency?.code !== 'eur' || units(transaction.baseCurrencyAmount, selected.decimals) !== amount ||
            (transaction.quoteExpiresAt !== null && !(Date.parse(transaction.quoteExpiresAt) > Date.now()))) {
            throw new Error('Ordine MoonPay non disponibile per il deposito')
        }
        if (transaction.depositWallet && (transaction.depositWallet.walletAddress !== request.depositWalletAddress ||
            (transaction.depositWallet.walletAddressTag ?? '') !== (request.depositWalletAddressTag ?? ''))) {
            throw new Error('Deposito MoonPay non valido')
        }
        return { session, amount, balance, token, transaction, to: request.depositWalletAddress }
    }


    async quoteSellDeposit(options) {

        const { session, amount, balance, token, transaction, to } = await this.verifySellDeposit(options)
        const quote = session.asset === 'btc'
            ? await this._account.quoteSendTransaction({ to, value: amount })
            : await this._account.quoteTransfer({ token, recipient: to, amount })
        const fee = BigInt(quote.fee)
        if (fee < 0n || balance < amount + (session.asset === 'xaut' ? 0n : fee)) throw new Error('Saldo insufficiente per vendita e commissioni')
        if (session.asset === 'xaut' && BigInt(await this._account.getTokenBalance(this.rothbitConfig.usdtAddress)) < fee) {
            throw new Error('Saldo USDT insufficiente per le commissioni Ethereum')
        }
        // MoonPay può non fissare la scadenza prima del deposito; la conferma locale resta valida un minuto.
        const approval = { fee: fee.toString(), to, cryptoAmount: amount.toString(), transactionId: transaction.id,
            fiatAmount: units(transaction.quoteCurrencyAmount, 2).toString(),
            expiresAt: transaction.quoteExpiresAt ?? new Date(Date.now() + 60000).toISOString() }
        session.depositApproval = { ...approval, quoteExpiresAt: transaction.quoteExpiresAt }
        return approval
    }


    async sendSellDeposit(options) {

        const id = options.deposit?.transactionId
        if (this.sellDeposits.has(id)) throw new Error('Deposito già inviato o in verifica: non ripetere l’invio')
        // Il blocco precede ogni await; anche un esito di rete incerto non permette un secondo invio.
        this.sellDeposits.set(id, 'pending')
        const { session, amount, balance, token, to, transaction } = await this.verifySellDeposit(options)
        if (!/^\d+$/.test(options.maxFee ?? '')) throw new Error('Commissione non valida')
        const approval = session.depositApproval
        if (!approval || approval.transactionId !== id || approval.to !== to || approval.fee !== options.maxFee ||
            approval.fiatAmount !== options.fiatAmount || approval.expiresAt !== options.expiresAt ||
            units(transaction.quoteCurrencyAmount, 2).toString() !== options.fiatAmount || transaction.quoteExpiresAt !== approval.quoteExpiresAt) {
            throw new Error('Preventivo deposito cambiato: aggiorna la conferma')
        }
        const maximum = BigInt(options.maxFee)
        let result
        if (session.asset === 'btc') {
            const { Transaction, address, networks } = require('bitcoinjs-lib')
            const hex = await this._account.signTransaction({ to, value: amount })
            const quote = await this._account.quoteSendTransaction(hex)
            if (BigInt(quote.fee) > maximum || balance < amount + BigInt(quote.fee)) throw new Error('Commissione cambiata: aggiorna il deposito')
            const tx = Transaction.fromHex(hex)
            const network = this.rothbitConfig.walletNetwork === 'testnet' ? networks.testnet : networks.bitcoin
            const script = address.toOutputScript(to, network)
            const outputs = tx.outs.filter(output => Buffer.from(output.script).equals(Buffer.from(script)))
            if (outputs.length !== 1 || outputs[0].value !== amount) throw new Error('Importo del deposito Bitcoin non valido')
            if (!(Date.parse(options.expiresAt) > Date.now())) throw new Error('Ordine MoonPay non disponibile per il deposito')
            result = await this._account.sendTransaction(hex)
        } else {
            if (!(Date.parse(options.expiresAt) > Date.now())) throw new Error('Ordine MoonPay non disponibile per il deposito')
            if (session.asset === 'xaut' && BigInt(await this._account.getTokenBalance(this.rothbitConfig.usdtAddress)) < maximum) {
                throw new Error('Saldo USDT insufficiente per le commissioni Ethereum')
            }
            result = await this._account.transfer({ token, recipient: to, amount }, { transferMaxFee: maximum })
        }
        if (typeof result.hash !== 'string' || !result.hash) throw new Error('Esito deposito non disponibile')
        this.sellDeposits.set(id, result.hash)
        if (session.asset !== 'btc') return { hash: result.hash, userOperationHash: result.hash, fee: String(result.fee) }
        return { hash: result.hash, fee: String(result.fee) }
    }


    async getSellTransactionDetail({ id, externalTransactionId }) {

        if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,128}$/.test(id)) throw new Error('ID transazione non valido')
        const detail = await super.getTransactionDetail(id, 'sell')
        if (detail.metadata.externalTransactionId !== externalTransactionId ||
            detail.metadata.refundWalletAddress !== await this._account.getAddress()) throw new Error('Ordine MoonPay non valido')
        return { status: detail.status, cryptoAsset: detail.cryptoAsset, fiatCurrency: detail.fiatCurrency }
    }


    async prepareBuy({ asset, fiatAmountCents }) {

        if (!/^\d+$/.test(String(fiatAmountCents)) || BigInt(fiatAmountCents) < 2000n) {
            throw new Error('Importo minimo: 20,00 EUR')
        }
        const availability = await this.getAvailability()
        const selected = availability.assets[asset]
        if (!selected) throw new Error('Asset non disponibile')
        const amount = BigInt(fiatAmountCents)
        checkLimits(amount, availability.euro.metadata, 2)
        const recipient = await this._account.getAddress()
        checkRecipient(recipient, selected.metadata, this.rothbitConfig.walletNetwork)
        return { selected, amount, recipient }
    }


    async quoteBuyForWallet(options) {

        const { selected, amount, recipient } = await this.prepareBuy(options)
        const quote = await super.quoteBuy({
            cryptoAsset: selected.code, fiatCurrency: 'eur', fiatAmount: amount,
            config: { walletAddress: recipient, areFeesIncluded: false }
        })
        checkLimits(quote.cryptoAmount, selected.metadata, selected.decimals)
        return {
            cryptoAmount: quote.cryptoAmount.toString(), fiatAmount: quote.fiatAmount.toString(),
            fee: quote.fee.toString(), decimals: selected.decimals, recipient,
            code: selected.code, networkCode: selected.networkCode,
            expiresAt: quote.metadata.expiresAt || new Date(Date.now() + 60000).toISOString(),
            ...(selected.sandbox ? { sandbox: selected.sandbox } : {})
        }
    }


    async createBuyUrl(options) {

        const { selected, amount, recipient } = await this.prepareBuy(options)
        if (recipient !== options.recipient || selected.code !== options.code) {
            throw new Error('Wallet o asset cambiato: aggiornare il preventivo')
        }
        const result = await super.buy({
            cryptoAsset: selected.code, fiatCurrency: 'eur', fiatAmount: amount, recipient,
            config: { lockAmount: true, showOnlyCurrencies: selected.code, showWalletAddressForm: false }
        })
        try {
            const url = new URL(result?.buyUrl)
            const origin = this.rothbitConfig.environment === 'sandbox' ? 'https://buy-sandbox.moonpay.com' : 'https://buy.moonpay.com'
            // Bare URL espone protocol e host, ma non origin.
            if (url.protocol + '//' + url.host !== origin || url.pathname !== '/' || url.username || url.password || url.hash ||
                url.searchParams.get('walletAddress') !== recipient ||
                url.searchParams.get('currencyCode') !== selected.code || !url.searchParams.get('signature')) throw new Error()
        } catch { throw new Error('Risposta checkout MoonPay non valida') }
        return result
    }


    async getTransactionDetail(id) {

        if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,128}$/.test(id)) throw new Error('ID transazione non valido')
        const detail = await super.getTransactionDetail(id, 'buy')
        return { status: detail.status, cryptoAsset: detail.cryptoAsset, fiatCurrency: detail.fiatCurrency }
    }
}


module.exports = RothbitMoonPay
