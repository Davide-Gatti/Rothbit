import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import policy from '../modules/rothbit-wdk-moonpay/policy.cjs'
import { validateBuyUrl, validateSellUrl } from '../backend/moonpayServer.mjs'


const Adapter = createRequire(import.meta.url)('../modules/rothbit-wdk-moonpay/index.cjs')
const configuration = { apiKey: 'pk_test_fixture', environment: 'sandbox', walletNetwork: 'testnet', chainId: 11155111,
    ethereumProxyUrl: 'http://127.0.0.1', proxyAccessToken: 'test', signingEndpoint: 'http://127.0.0.1/sign', accessToken: 'test' }
const owner = '0x' + 'a'.repeat(40)
const currency = { code: 'usdc', type: 'crypto', decimals: 6, precision: 2, supportsTestMode: true, isSuspended: false,
    isSellSupported: true, addressRegex: '0x[0-9a-fA-F]{40}', testnetAddressRegex: '0x[0-9a-fA-F]{40}',
    metadata: { chainId: '1', networkCode: 'ethereum', contractAddress: '0x' + 'b'.repeat(40) } }
const euro = { code: 'eur', type: 'fiat', decimals: 2, precision: 2, isSellSupported: true }
const normalized = { code: 'usdc', decimals: 6, networkCode: 'ethereum', metadata: currency }


function adapter(config = configuration, currencies = [currency, euro]) {

    const instance = new Adapter({ getAddress: async () => owner }, config)
    instance._supportedCurrenciesCache = { timestamp: Date.now(), data: currencies }
    return instance
}


test('sandbox XAUT uses a supported USDC quote and receives distinct Sepolia MoonPayToken metadata', async t => {

    let token = { verified: true, chainId: 11155111, decimals: 18, tokenAddress: policy.MOONPAY_TEST_TOKEN }
    let quoted = 0
    t.mock.method(globalThis, 'fetch', async (raw, options) => {
        const url = new URL(raw)
        if (url.pathname === '/moonpay-token') return Response.json(token)
        if (url.pathname.endsWith('/buy_quote')) {
            quoted++
            assert.match(url.pathname, /\/usdc\/buy_quote$/)
            assert.equal(url.searchParams.get('walletAddress'), owner)
            return Response.json({ quoteCurrencyAmount: 23.21, baseCurrencyAmount: 20, feeAmount: 1,
                extraFeeAmount: 0, networkFeeAmount: 0, quoteCurrencyPrice: 1,
                expiresAt: new Date(Date.now() + 60000).toISOString() })
        }
        if (url.pathname === '/sign') {
            const original = JSON.parse(options.body).url
            validateBuyUrl(original, configuration, [normalized], { metadata: euro })
            return Response.json({ url: original + '&allowedIpAddress=' + encodeURIComponent('a'.repeat(43) + '=') + '&signature=test' })
        }
        throw new Error('Unexpected request')
    })
    const instance = adapter()
    const available = await instance.getAvailability()
    assert.equal(available.assets.xaut.code, 'usdc')
    assert.equal(available.assets.xaut.sandbox.tokenAddress, policy.MOONPAY_TEST_TOKEN)
    assert.equal(available.assets.xaut.sandbox.decimals, 18)
    assert.equal(available.assets.xaut.decimals, 6)
    const quote = await instance.quoteBuyForWallet({ asset: 'xaut', fiatAmountCents: '2000' })
    assert.equal(quote.code, 'usdc')
    assert.equal(quote.cryptoAmount, '23210000')
    assert.equal(quote.sandbox.label, 'MoonPayToken')
    assert.equal(quote.sandbox.chainId, 11155111)
    const checkout = await instance.createBuyUrl({ asset: 'xaut', fiatAmountCents: '2000', code: quote.code, recipient: quote.recipient })
    assert.equal(new URL(checkout.buyUrl).searchParams.get('currencyCode'), 'usdc')
    assert.equal(new URL(checkout.buyUrl).searchParams.get('walletAddress'), owner)
    for (const changed of [{ chainId: 1 }, { decimals: 6 }, { verified: false }, { tokenAddress: policy.MAINNET_XAUT }]) {
        token = { verified: true, chainId: 11155111, decimals: 18, tokenAddress: policy.MOONPAY_TEST_TOKEN, ...changed }
        assert.equal((await instance.getAvailability()).assets.xaut, null)
        await assert.rejects(instance.quoteBuyForWallet({ asset: 'xaut', fiatAmountCents: '2000' }), /Asset non disponibile/)
    }
    assert.equal(quoted, 1)
})


test('sandbox substitution cannot bypass unavailable assets or enable mainnet and sale flows', async t => {

    t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected verification') })
    for (const [changed, expected] of [[{ supportsTestMode: false }, 'sandbox'], [{ isSuspended: true }, 'suspended'],
        [{ metadata: { ...currency.metadata, chainId: '11155111' } }, 'ethereum']]) {
        const result = await adapter(configuration, [{ ...currency, ...changed }, euro]).getAvailability()
        assert.equal(result.assets.xaut, null)
        assert.equal(result.reasons.xaut, expected)
    }
    assert.equal((await adapter(configuration, [euro]).getAvailability()).assets.xaut, null)
    assert.equal((await adapter({ ...configuration, chainId: 1 }).getAvailability()).assets.xaut, null)
    assert.equal((await adapter({ ...configuration, environment: 'production', walletNetwork: 'mainnet' }).getAvailability()).assets.xaut, null)
    assert.equal((await adapter().getSellAvailability()).assets.xaut, null)
})


test('sandbox signer permits only the USDC Ethereum test route with a valid recipient', () => {

    const url = new URL('https://buy-sandbox.moonpay.com/')
    for (const [key, value] of Object.entries({ apiKey: configuration.apiKey, currencyCode: 'usdc', baseCurrencyCode: 'eur',
        baseCurrencyAmount: '20.00', walletAddress: owner, lockAmount: 'true', showOnlyCurrencies: 'usdc', showWalletAddressForm: 'false' })) url.searchParams.set(key, value)
    validateBuyUrl(url.href, configuration, [normalized], { metadata: euro })
    for (const changed of [{ walletNetwork: 'mainnet' }, { environment: 'production' }]) {
        assert.throws(() => validateBuyUrl(url.href, { ...configuration, ...changed }, [normalized], { metadata: euro }))
    }
    assert.throws(() => validateBuyUrl(url.href, configuration, [{ ...normalized, networkCode: 'base' }], { metadata: euro }))
    assert.throws(() => validateBuyUrl(url.href, configuration, [{ ...normalized, metadata: { ...currency, supportsTestMode: false } }], { metadata: euro }))
    url.searchParams.set('walletAddress', 'tb1wrong-network')
    assert.throws(() => validateBuyUrl(url.href, configuration, [normalized], { metadata: euro }))
    url.searchParams.set('walletAddress', owner)
    url.searchParams.set('currencyCode', 'link')
    url.searchParams.set('showOnlyCurrencies', 'link')
    assert.throws(() => validateBuyUrl(url.href, configuration, [normalized], { metadata: euro }))
    assert.throws(() => validateSellUrl(url.href, configuration, [normalized], { metadata: euro }))
})
