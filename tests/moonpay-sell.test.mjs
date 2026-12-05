import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { createHmac } from 'node:crypto'
import { Transaction, address, networks } from 'bitcoinjs-lib'
import { validateSellUrl, createMoonpayServer } from '../backend/moonpayServer.mjs'
import policy from '../modules/rothbit-wdk-moonpay/policy.cjs'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { createFiatOperations } = await loadTypescript(new URL('../runtime/fiatOperations.ts', import.meta.url))
const { parseSellAmount } = await loadTypescript(new URL('../frontend/sellAmount.ts', import.meta.url))
const { validateCheckoutUrl } = await loadTypescript(new URL('../frontend/moonpayCheckout.ts', import.meta.url))
const Adapter = createRequire(import.meta.url)('../modules/rothbit-wdk-moonpay/index.cjs')
const config = { apiKey: 'pk_test_example', apiSecret: 'server-test-secret', accessToken: 't'.repeat(32), environment: 'sandbox', walletNetwork: 'testnet' }
const currency = { id: 'btc-id', code: 'btc', type: 'crypto', decimals: 8, precision: 5, metadata: { networkCode: 'bitcoin' },
    isSuspended: false, isSellSupported: true, supportsTestMode: true, minSellAmount: 0.00023, maxSellAmount: 0.6,
    addressRegex: 'bc1[a-z0-9]+', testnetAddressRegex: 'tb1[a-z0-9]+' }
const asset = { code: 'btc', decimals: 8, networkCode: 'bitcoin', metadata: currency }
const euro = { code: 'eur', decimals: 2, metadata: { isSellSupported: true } }
const recipient = address.toBech32(new Uint8Array(20).fill(1), 0, 'tb')
const destination = address.toBech32(new Uint8Array(20).fill(2), 0, 'tb')
const sell = new URL('https://sell-sandbox.moonpay.com/')
for (const [key, value] of Object.entries({ lockAmount: 'true', showWalletAddressForm: 'false', externalTransactionId: 'session-one',
    mpSdk: JSON.stringify({ version: '1.1.8', environment: 'sandbox', flow: 'sell', variant: 'webview', platform: 'rn' }),
    baseCurrencyCode: 'btc', quoteCurrencyCode: 'eur', apiKey: config.apiKey, baseCurrencyAmount: '0.00100', refundWalletAddress: recipient })) sell.searchParams.append(key, value)


test('sell units remain exact and sell support, limits and sandbox are checked independently', () => {

    assert.equal(parseSellAmount('0,00100', 8, 5), '100000')
    assert.equal(parseSellAmount('9007199254.740993', 6), '9007199254740993')
    for (const raw of ['0', '-1', '1e3', '0.00023456', '0,']) assert.equal(parseSellAmount(raw, 8, 5), null)
    assert.equal(policy.selectAsset([asset], 'btc', 'sandbox', 'sell'), asset)
    assert.throws(() => policy.selectAsset([{ ...asset, metadata: { ...currency, isSellSupported: false } }], 'btc', 'sandbox', 'sell'))
    assert.throws(() => policy.selectAsset([{ ...asset, metadata: { ...currency, supportsTestMode: false } }], 'btc', 'sandbox', 'sell'))
    policy.checkLimits(23000n, currency, 8, 'sell')
    assert.throws(() => policy.checkLimits(22999n, currency, 8, 'sell'))
    assert.throws(() => policy.checkLimits(60000001n, currency, 8, 'sell'))
})


test('sell signing rejects substituted networks, refund destinations, amount, SDK parameters and duplicate fields', () => {

    assert.equal(validateSellUrl(sell.toString(), config, [asset], euro).href, sell.href)
    for (const [key, value] of [['apiKey', 'pk_live_other'], ['quoteCurrencyCode', 'usd'], ['baseCurrencyCode', 'usdt'],
        ['baseCurrencyAmount', '0.00022'], ['baseCurrencyAmount', '0.60001'], ['baseCurrencyAmount', '1e3'],
        ['refundWalletAddress', 'bc1wrongnet'], ['lockAmount', 'false'], ['redirectURL', 'https://evil.example'],
        ['signature', 'injected'], ['allowedIpAddress', 'injected'], ['mpSdk', '{}']]) {
        const changed = new URL(sell)
        changed.searchParams.set(key, value)
        assert.throws(() => validateSellUrl(changed.href, config, [asset], euro), key)
    }
    assert.throws(() => validateSellUrl(sell.href + '&baseCurrencyAmount=0.002', config, [asset], euro))
    assert.throws(() => validateSellUrl(sell.href.replace('sell-sandbox.moonpay.com', 'evil.example'), config, [asset], euro))
    assert.throws(() => validateSellUrl(sell.href, config, [asset], { ...euro, metadata: { isSellSupported: false } }))
})


test('server binds the exact WDK sell URL to the customer IP before signing', async t => {

    const server = createMoonpayServer({ ...config, getCustomerIp: async () => '203.0.113.42', catalog: async () => ({ assets: [asset], euro }) })
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
    t.after(() => { server.closeAllConnections(); server.close() })
    const endpoint = 'http://127.0.0.1:' + server.address().port + '/sign'
    const response = await fetch(endpoint, { method: 'POST', headers: { Authorization: 'Bearer ' + config.accessToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ url: sell.href }) })
    assert.equal(response.status, 200)
    const signed = (await response.json()).url
    const bound = sell.href + '&allowedIpAddress=' + encodeURIComponent(createHmac('sha256', config.apiSecret).update('203.0.113.42').digest('base64'))
    assert.equal(signed, bound + '&signature=' + encodeURIComponent(createHmac('sha256', config.apiSecret).update(new URL(bound).search).digest('base64')))
    assert.equal(validateCheckoutUrl(signed, 'sandbox', 'sell'), signed)
    assert.throws(() => validateCheckoutUrl(signed, 'sandbox'))
})


async function fixture(t, kind = 'btc') {

    const token = kind === 'xaut' ? policy.MAINNET_XAUT : '0x' + 'b'.repeat(40)
    const owner = kind === 'btc' ? recipient : '0x' + 'a'.repeat(40)
    const to = kind === 'btc' ? destination : '0x' + 'c'.repeat(40)
    const selected = kind === 'btc' ? currency : { ...currency, id: 'usdt-id', code: kind === 'xaut' ? 'xaut' : 'usdt_ethereum', decimals: 6, precision: 2,
        minSellAmount: 1, maxSellAmount: 10000, metadata: { networkCode: 'ethereum', chainId: '1', contractAddress: token },
        addressRegex: '0x[0-9a-fA-F]{40}', testnetAddressRegex: '0x[0-9a-fA-F]{40}' }
    const amount = kind === 'btc' ? '100000' : '20000000'
    const major = kind === 'btc' ? '0.001' : '20'
    const transaction = { id: 'order-one', externalTransactionId: 'session-one', status: 'waitingForDeposit', depositHash: null,
        refundWalletAddress: owner, baseCurrency: selected, quoteCurrency: { code: 'eur' }, baseCurrencyAmount: major,
        quoteCurrencyAmount: 70, quoteExpiresAt: new Date(Date.now() + 60000).toISOString(),
        depositWallet: { walletAddress: to, walletAddressTag: null } }
    let broadcasts = 0
    let signing = 0
    let balance = kind === 'btc' ? 200000n : 30000000n
    let fee = 1000n
    let gasBalance = 1000n
    let wrongOutput = false
    let fail = false
    let seenTransfer
    const account = {
        getAddress: async () => owner, getBalance: async () => balance, getTokenBalance: async address => kind === 'xaut' && address !== token ? gasBalance : balance,
        quoteSendTransaction: async () => ({ fee }), quoteTransfer: async () => ({ fee, activationFee: 0n }),
        signTransaction: async options => {
            signing++
            const tx = new Transaction()
            tx.addInput(new Uint8Array(32).fill(1), 0)
            tx.addOutput(address.toOutputScript(options.to, networks.testnet), wrongOutput ? BigInt(amount) - 1n : BigInt(amount))
            return tx.toHex()
        },
        sendTransaction: async () => { broadcasts++; if (fail) throw new Error('timeout'); return { hash: 'a'.repeat(64), fee } },
        transfer: async (options, limits) => { broadcasts++; seenTransfer = { options, limits }; return { hash: 'transfer-id', fee } }
    }
    t.mock.method(globalThis, 'fetch', async (raw, options) => {
        const url = new URL(raw)
        if (url.pathname === '/xaut') return Response.json({ verified: true, chainId: 1, xautAddress: token, usdtAddress: configuration.usdtAddress, decimals: 6 })
        if (url.pathname === '/config') return Response.json({ verified: true, chainId: 1, usdtAddress: token, decimals: 6 })
        if (url.pathname.endsWith('/sell_quote')) return Response.json({ baseCurrencyAmount: major, quoteCurrencyAmount: 70,
            feeAmount: 2, extraFeeAmount: 0, baseCurrencyPrice: 72000, expiresAt: transaction.quoteExpiresAt })
        if (url.pathname === '/sign') {
            const original = JSON.parse(options.body).url
            return Response.json({ url: original + '&allowedIpAddress=' + encodeURIComponent('a'.repeat(43) + '=') + '&signature=fixture-signature' })
        }
        if (url.pathname === '/v3/sell_transactions/order-one') return Response.json(transaction)
        throw new Error('Unexpected request')
    })
    const configuration = { ...config, signingEndpoint: 'http://127.0.0.1/sign', ethereumProxyUrl: 'http://127.0.0.1', usdtAddress: kind === 'xaut' ? '0x' + 'd'.repeat(40) : token, chainId: kind === 'btc' ? 11155111 : 1, walletNetwork: kind === 'btc' ? 'testnet' : 'mainnet' }
    const recreate = (owner = account, settings = configuration) => {
        const adapter = new Adapter(owner, settings)
        adapter._supportedCurrenciesCache = { timestamp: Date.now(), data: [selected, { code: 'eur', type: 'fiat', precision: 2, isSellSupported: true }] }
        return adapter
    }
    const adapter = recreate()
    const quote = await adapter.quoteSellForWallet({ asset: kind, cryptoAmount: amount, externalTransactionId: 'session-one' })
    const checkout = await adapter.createSellUrl(quote)
    const deposit = { transactionId: 'order-one', cryptoCurrency: { code: selected.code, networkCode: selected.metadata.networkCode, contractAddress: kind === 'btc' ? null : token },
        fiatCurrency: { code: 'eur' }, cryptoCurrencyAmount: major, cryptoCurrencyAmountSmallestDenomination: amount, depositWalletAddress: to, depositWalletAddressTag: null }
    return { adapter, recreate, account, configuration, transaction, quote, checkout, deposit, amount,
        options: { asset: kind, externalTransactionId: 'session-one', deposit, fiatAmount: '7000', expiresAt: transaction.quoteExpiresAt },
        counts: () => ({ broadcasts, signing }), setBalance: value => { balance = value }, setFee: value => { fee = value }, setGasBalance: value => { gasBalance = value },
        wrongOutput: () => { wrongOutput = true }, fail: () => { fail = true }, transfer: () => seenTransfer }
}


test('sell sessions survive protocol recreation through checkout, approval and deposit without duplicate sends', async t => {

    for (const kind of ['btc', 'usdt', 'xaut']) await t.test(kind, async t => {
        const f = await fixture(t, kind)
        const checkout = await f.recreate().createSellUrl(f.quote)
        assert.equal(new URL(checkout.sellUrl).searchParams.get('externalTransactionId'), 'session-one')
        const approval = await f.recreate().quoteSellDeposit(f.options)
        assert.deepEqual(f.counts(), { broadcasts: 0, signing: 0 })
        await f.recreate().sendSellDeposit({ ...f.options, maxFee: approval.fee })
        await assert.rejects(() => f.recreate().sendSellDeposit({ ...f.options, maxFee: approval.fee }), /Deposito già inviato/)
        assert.equal(f.counts().broadcasts, 1)
    })
})


test('recreated protocols keep wallet isolation, quote matching and actual expiry checks', async t => {

    const f = await fixture(t)
    await assert.rejects(() => f.recreate({ ...f.account }).createSellUrl(f.quote), /Preventivo scaduto/)
    await assert.rejects(() => f.recreate(f.account, { ...f.configuration }).createSellUrl(f.quote), /Preventivo scaduto/)
    await assert.rejects(() => f.recreate().createSellUrl({ ...f.quote, cryptoAmount: '200000' }), /Preventivo scaduto/)
    f.quote.expiresAt = new Date(Date.now() - 1000).toISOString()
    await assert.rejects(() => f.recreate().createSellUrl(f.quote), /Preventivo scaduto/)
    assert.deepEqual(f.counts(), { broadcasts: 0, signing: 0 })
})


test('WDK sell quote creates a signed checkout and only explicit deposit confirmation signs and broadcasts BTC', async t => {

    const f = await fixture(t)
    assert.deepEqual(f.counts(), { broadcasts: 0, signing: 0 })
    assert.equal(new URL(f.checkout.sellUrl).searchParams.get('refundWalletAddress'), recipient)
    const approval = await f.adapter.quoteSellDeposit(f.options)
    assert.equal(approval.to, destination)
    assert.equal(approval.fee, '1000')
    assert.deepEqual(f.counts(), { broadcasts: 0, signing: 0 })
    const result = await f.adapter.sendSellDeposit({ ...f.options, maxFee: approval.fee })
    assert.equal(result.hash, 'a'.repeat(64))
    await assert.rejects(() => f.adapter.sendSellDeposit({ ...f.options, maxFee: approval.fee }), /già inviato/)
    assert.deepEqual(f.counts(), { broadcasts: 1, signing: 1 })
})


test('deposit rejects changed assets, amount, owner, expired orders, already funded orders and low balances', async t => {

    const f = await fixture(t)
    for (const changed of [{ ...f.deposit, cryptoCurrencyAmountSmallestDenomination: '100001' },
        { ...f.deposit, cryptoCurrency: { ...f.deposit.cryptoCurrency, networkCode: 'ethereum' } },
        { ...f.deposit, depositWalletAddress: 'bc1wrongnetwork' }, { ...f.deposit, depositWalletAddressTag: 'required-tag' }]) {
        await assert.rejects(() => f.adapter.quoteSellDeposit({ ...f.options, deposit: changed }))
    }
    for (const [key, value] of [['status', 'completed'], ['externalTransactionId', 'another-session'],
        ['refundWalletAddress', destination], ['baseCurrencyAmount', '0.002'], ['depositHash', 'already-funded'],
        ['quoteExpiresAt', new Date(Date.now() - 1000).toISOString()]]) {
        const original = f.transaction[key]
        f.transaction[key] = value
        await assert.rejects(() => f.adapter.quoteSellDeposit(f.options), key)
        f.transaction[key] = original
    }
    f.setBalance(100000n)
    await assert.rejects(() => f.adapter.quoteSellDeposit(f.options), /Saldo insufficiente/)
    assert.deepEqual(f.counts(), { broadcasts: 0, signing: 0 })
})


test('BTC broadcast checks the approved fee and exact recipient output; uncertain broadcasts cannot repeat', async t => {

    await t.test('fiat proceeds change', async t => {
        const f = await fixture(t)
        f.transaction.quoteCurrencyAmount = 60
        await assert.rejects(() => f.adapter.sendSellDeposit({ ...f.options, maxFee: '1000' }), /Preventivo deposito cambiato/)
        assert.deepEqual(f.counts(), { broadcasts: 0, signing: 0 })
    })
    await t.test('fee changes', async t => {
        const f = await fixture(t)
        await f.adapter.quoteSellDeposit(f.options)
        f.setFee(1001n)
        await assert.rejects(() => f.adapter.sendSellDeposit({ ...f.options, maxFee: '1000' }), /Commissione cambiata/)
        assert.equal(f.counts().broadcasts, 0)
    })
    await t.test('output amount changes', async t => {
        const f = await fixture(t)
        await f.adapter.quoteSellDeposit(f.options)
        f.wrongOutput()
        await assert.rejects(() => f.adapter.sendSellDeposit({ ...f.options, maxFee: '1000' }), /Importo del deposito/)
        assert.equal(f.counts().broadcasts, 0)
    })
    await t.test('uncertain broadcast', async t => {
        const f = await fixture(t)
        await f.adapter.quoteSellDeposit(f.options)
        f.fail()
        await assert.rejects(() => f.adapter.sendSellDeposit({ ...f.options, maxFee: '1000' }), /timeout/)
        await assert.rejects(() => f.adapter.sendSellDeposit({ ...f.options, maxFee: '1000' }), /già inviato/)
        assert.equal(f.counts().broadcasts, 1)
    })
})


test('waiting orders without a provider quote expiry show a fresh local approval and send only after confirmation', async t => {

    for (const kind of ['btc', 'usdt', 'xaut']) await t.test(kind, async t => {
        const f = await fixture(t, kind)
        f.transaction.quoteExpiresAt = null
        const before = Date.now()
        const approval = await f.recreate().quoteSellDeposit(f.options)
        assert.ok(Date.parse(approval.expiresAt) >= before + 60000)
        assert.ok(Date.parse(approval.expiresAt) <= Date.now() + 60000)
        assert.deepEqual(f.counts(), { broadcasts: 0, signing: 0 })
        await f.recreate().sendSellDeposit({ ...f.options, ...approval, maxFee: approval.fee })
        assert.equal(f.counts().broadcasts, 1)
    })
})


test('a missing provider expiry never accepts an expired approval, substituted expiry or changed order', async t => {

    for (const change of ['expired', 'substituted', 'requote', 'destination']) await t.test(change, async t => {
        const f = await fixture(t)
        f.transaction.quoteExpiresAt = null
        const approval = await f.adapter.quoteSellDeposit(f.options)
        const options = { ...f.options, ...approval, maxFee: approval.fee }
        if (change === 'expired') t.mock.method(Date, 'now', () => Date.parse(approval.expiresAt) + 1)
        if (change === 'substituted') options.expiresAt = new Date(Date.parse(approval.expiresAt) + 100000).toISOString()
        if (change === 'requote') f.transaction.quoteExpiresAt = new Date(Date.now() + 60000).toISOString()
        if (change === 'destination') f.transaction.depositWallet.walletAddress = recipient
        await assert.rejects(() => f.recreate().sendSellDeposit(options))
        assert.equal(f.counts().broadcasts, 0)
    })
})


test('Ethereum USDT sale uses the Ethereum token contract and per-transfer approved fee', async t => {

    const f = await fixture(t, 'usdt')
    const approval = await f.adapter.quoteSellDeposit(f.options)
    await f.adapter.sendSellDeposit({ ...f.options, maxFee: approval.fee })
    assert.equal(f.transfer().options.token, f.deposit.cryptoCurrency.contractAddress)
    assert.equal(f.transfer().options.amount, 20000000n)
    assert.equal(f.transfer().limits.transferMaxFee, 1000n)
})


test('persistent deposit journal prevents another send after proxy recreation, and stale or locked wallets reject confirmation', async () => {

    let identity = 'wallet-one'
    let locked = false
    let sends = 0
    const journal = new Map()
    const quote = { asset: 'btc', identity, cryptoAmount: '100000', externalTransactionId: 'session-one' }
    const deposit = { transactionId: 'order-one', depositWalletAddress: destination }
    const approval = { to: destination, transactionId: 'order-one', cryptoAmount: '100000', fee: '1000', expiresAt: new Date(Date.now() + 60000).toISOString() }
    const proxy = { async sendSellDeposit() { sends++; throw new Error('timeout') } }
    const build = () => createFiatOperations({ bitcoin: proxy, ethereum: proxy, deposits: journal, identity: () => identity,
        requireReady: () => { if (locked) throw new Error('locked') } })
    locked = true
    await assert.rejects(() => build().sendSellDeposit(quote, deposit, approval), /locked/)
    locked = false
    identity = 'wallet-two'
    await assert.rejects(() => build().sendSellDeposit(quote, deposit, approval), /Wallet cambiato/)
    identity = 'wallet-one'
    await assert.rejects(() => build().sendSellDeposit(quote, deposit, approval), /timeout/)
    await assert.rejects(() => build().sendSellDeposit(quote, deposit, approval), /già inviato/)
    assert.equal(sends, 1)
})


test('XAUT deposits use XAUT principal and a separate USDT fee balance', async t => {

    const f = await fixture(t, 'xaut')
    f.setBalance(20000000n)
    f.setGasBalance(999n)
    await assert.rejects(f.adapter.quoteSellDeposit(f.options), /Saldo USDT insufficiente/)
    f.setGasBalance(1000n)
    const approval = await f.adapter.quoteSellDeposit(f.options)
    const result = await f.adapter.sendSellDeposit({ ...f.options, maxFee: approval.fee })
    assert.equal(result.userOperationHash, 'transfer-id')
    assert.equal(f.transfer().options.token, policy.MAINNET_XAUT)
    assert.equal(f.transfer().options.amount, 20000000n)
    assert.equal(f.transfer().limits.transferMaxFee, 1000n)
    await assert.rejects(f.adapter.sendSellDeposit({ ...f.options, maxFee: approval.fee }), /Deposito già inviato/)
})


test('XAUT rejects a substituted deposit token and USDT balance changes before signing', async t => {

    const f = await fixture(t, 'xaut')
    await assert.rejects(f.adapter.quoteSellDeposit({ ...f.options, deposit: { ...f.deposit,
        cryptoCurrency: { ...f.deposit.cryptoCurrency, contractAddress: f.configuration.usdtAddress } } }), /Deposito MoonPay non valido/)
    const approval = await f.adapter.quoteSellDeposit(f.options)
    f.setGasBalance(999n)
    await assert.rejects(f.adapter.sendSellDeposit({ ...f.options, maxFee: approval.fee }), /Saldo USDT insufficiente/)
    assert.equal(f.counts().broadcasts, 0)
})
