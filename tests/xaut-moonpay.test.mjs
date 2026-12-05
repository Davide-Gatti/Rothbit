import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { validateBuyUrl, validateSellUrl } from '../backend/moonpayServer.mjs'
import policy from '../modules/rothbit-wdk-moonpay/policy.cjs'
import { loadTypescript } from './helpers/load-typescript.mjs'


const Adapter = createRequire(import.meta.url)('../modules/rothbit-wdk-moonpay/index.cjs')
const { buyAssetLabel } = await loadTypescript(new URL('../frontend/buyAvailability.ts', import.meta.url))
const owner = '0x' + 'a'.repeat(40)
const configuration = { apiKey: 'pk_test_fixture', environment: 'sandbox', walletNetwork: 'mainnet', chainId: 1,
    usdtAddress: '0x' + 'b'.repeat(40), ethereumProxyUrl: 'http://127.0.0.1', proxyAccessToken: 'test',
    signingEndpoint: 'http://127.0.0.1/sign', accessToken: 'test' }
const currency = { code: 'xaut', type: 'crypto', decimals: 6, precision: 6, isSuspended: false,
    supportsTestMode: true, isSellSupported: true, addressRegex: '0x[0-9a-fA-F]{40}',
    metadata: { chainId: '1', networkCode: 'ethereum', contractAddress: policy.MAINNET_XAUT } }
const euro = { code: 'eur', type: 'fiat', decimals: 2, precision: 2, isSellSupported: true }


function adapter() {

    const result = new Adapter({ getAddress: async () => owner }, configuration)
    result._supportedCurrenciesCache = { timestamp: Date.now(), data: [currency, euro] }
    return result
}


test('XAUT buy validates its contract, preserves six decimals and signs the Ethereum recipient', async t => {

    const instance = adapter()
    const calls = []
    let verified = true
    t.mock.method(globalThis, 'fetch', async (raw, options) => {
        const url = new URL(raw)
        calls.push(url)
        if (url.pathname === '/xaut') return Response.json({ chainId: 1, verified, decimals: 6,
            xautAddress: policy.MAINNET_XAUT, usdtAddress: configuration.usdtAddress })
        if (url.pathname.endsWith('/buy_quote')) return Response.json({ quoteCurrencyAmount: 0.012345,
            baseCurrencyAmount: 20, feeAmount: 1, extraFeeAmount: 0, networkFeeAmount: 0,
            quoteCurrencyPrice: 1500, expiresAt: new Date(Date.now() + 60000).toISOString() })
        if (url.pathname === '/sign') {
            const original = JSON.parse(options.body).url
            return Response.json({ url: original + '&allowedIpAddress=' + encodeURIComponent('a'.repeat(43) + '=') + '&signature=test' })
        }
        throw new Error('Unexpected request')
    })
    const available = await instance.getAvailability()
    assert.equal(available.assets.xaut.code, 'xaut')
    assert.equal(buyAssetLabel('xaut', available), '')
    const quote = await instance.quoteBuyForWallet({ asset: 'xaut', fiatAmountCents: '2000' })
    assert.equal(quote.cryptoAmount, '12345')
    assert.equal(quote.recipient, owner)
    const result = await instance.createBuyUrl({ asset: 'xaut', fiatAmountCents: '2000', recipient: owner, code: quote.code })
    const signed = new URL(result.buyUrl)
    assert.equal(signed.searchParams.get('currencyCode'), 'xaut')
    assert.equal(signed.searchParams.get('walletAddress'), owner)
    signed.searchParams.delete('signature')
    signed.searchParams.delete('allowedIpAddress')
    const normalized = available.assets.xaut
    validateBuyUrl(signed.href, configuration, [normalized], { metadata: euro })
    for (const change of [{ decimals: 18 }, { networkCode: 'tron' },
        { metadata: { ...normalized.metadata, metadata: { ...currency.metadata, chainId: '11155111' } } },
        { metadata: { ...normalized.metadata, metadata: { ...currency.metadata, contractAddress: configuration.usdtAddress } } }]) {
        assert.throws(() => validateBuyUrl(signed.href, configuration, [{ ...normalized, ...change }], { metadata: euro }))
    }
    verified = false
    assert.equal((await instance.getAvailability()).assets.xaut, null)
    await assert.rejects(instance.quoteBuyForWallet({ asset: 'xaut', fiatAmountCents: '2000' }), /Asset non disponibile/)
})


test('XAUT sandbox, suspension, missing catalog and sell support remain independent gates', async t => {

    t.mock.method(globalThis, 'fetch', async () => { throw new Error('Verification must not run') })
    for (const [changes, direction, reason] of [[{ supportsTestMode: false }, 'buy', 'sandbox'],
        [{ isSuspended: true }, 'buy', 'suspended'], [{ isSellSupported: false }, 'sell', 'unsupported']]) {
        const instance = adapter()
        instance._supportedCurrenciesCache.data[0] = { ...currency, ...changes }
        const available = await instance.getAvailability(direction)
        assert.equal(available.assets.xaut, null)
        assert.equal(available.reasons.xaut, reason)
    }
    const instance = adapter()
    instance._supportedCurrenciesCache.data = [euro]
    assert.equal((await instance.getAvailability()).reasons.xaut, 'unsupported')
})


test('XAUT sell signing requires catalog sale support and the pinned Ethereum contract', () => {

    const normalized = { code: 'xaut', networkCode: 'ethereum', decimals: 6, metadata: currency }
    const url = new URL('https://sell-sandbox.moonpay.com/')
    for (const [key, value] of Object.entries({ apiKey: configuration.apiKey, baseCurrencyCode: 'xaut',
        quoteCurrencyCode: 'eur', baseCurrencyAmount: '0.012345', refundWalletAddress: owner,
        lockAmount: 'true', showWalletAddressForm: 'false', externalTransactionId: 'xaut-sale',
        mpSdk: JSON.stringify({ version: '1.1.8', environment: 'sandbox', flow: 'sell', variant: 'webview', platform: 'rn' }) })) url.searchParams.set(key, value)
    validateSellUrl(url.href, configuration, [normalized], { metadata: euro })
    for (const changes of [{ isSellSupported: false }, { supportsTestMode: false },
        { metadata: { ...currency.metadata, contractAddress: configuration.usdtAddress } }]) {
        assert.throws(() => validateSellUrl(url.href, configuration, [{ ...normalized, metadata: { ...currency, ...changes } }], { metadata: euro }))
    }
})


test('XAUT fiat operations route to Ethereum and return the receipt hash after confirmation', async () => {

    const { createFiatOperations } = await loadTypescript(new URL('../runtime/fiatOperations.ts', import.meta.url))
    const calls = []
    const proxy = { sendSellDeposit: async options => { calls.push(options); return { hash: 'user-op', userOperationHash: 'user-op', fee: '1000' } } }
    const journal = new Map()
    const operations = createFiatOperations({ bitcoin: {}, ethereum: proxy, requireReady: asset => assert.equal(asset, 'xaut'),
        identity: () => 'wallet', deposits: journal,
        submission: { reserve: () => 'reservation', submitted: (reservation, hash) => calls.push([reservation, hash]),
            confirmed: (hash, success, finality) => calls.push([hash, success, finality]) },
        confirmEthereum: async hash => { assert.equal(hash, 'user-op'); return { success: true, finality: 'confirmed', transactionHash: 'ethereum-tx' } } })
    const quote = { asset: 'xaut', identity: 'wallet', cryptoAmount: '12345', externalTransactionId: 'sale' }
    const deposit = { transactionId: 'order', depositWalletAddress: owner }
    const approval = { to: owner, cryptoAmount: '12345', transactionId: 'order', fee: '1000', fiatAmount: '2000', expiresAt: new Date(Date.now() + 60000).toISOString() }
    const result = await operations.sendSellDeposit(quote, deposit, approval)
    assert.equal(result.hash, 'ethereum-tx')
    assert.equal(result.userOperationHash, 'user-op')
    assert.equal(calls[0].asset, 'xaut')
    assert.equal(calls[0].maxFee, '1000')
    assert.deepEqual(calls[1], ['reservation', 'user-op'])
    assert.deepEqual(calls[2], ['user-op', true, 'confirmed'])
    await assert.rejects(operations.sendSellDeposit(quote, deposit, approval), /Deposito già inviato/)
})
