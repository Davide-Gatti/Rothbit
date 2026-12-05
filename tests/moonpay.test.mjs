import assert from 'node:assert/strict'
import test from 'node:test'
import { createHmac } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import policy from '../modules/rothbit-wdk-moonpay/policy.cjs'
import { validateBuyUrl, createMoonpayServer, bindAndSignBuyUrl, canonicalIp } from '../backend/moonpayServer.mjs'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { createFiatOperations } = await loadTypescript(new URL('../runtime/fiatOperations.ts', import.meta.url))
const { buildWalletConfig } = await loadTypescript(new URL('../runtime/walletConfig.ts', import.meta.url))
const config = { apiKey: 'pk_test_example', apiSecret: 'server-secret-fixture', accessToken: 't'.repeat(32), environment: 'sandbox', walletNetwork: 'testnet', getCustomerIp: async () => '203.0.113.42' }
const metadata = {
    isSuspended: false, supportsTestMode: true, addressRegex: 'bc1[a-z0-9]+', testnetAddressRegex: 'tb1[a-z0-9]+',
    minBuyAmount: null, maxBuyAmount: null
}
const btc = { code: 'btc', networkCode: 'bitcoin', decimals: 8, metadata }
const usdt = { code: 'usdt_ethereum', networkCode: 'ethereum', decimals: 6, metadata: { ...metadata, addressRegex: '0x[0-9a-fA-F]{40}', testnetAddressRegex: '0x[0-9a-fA-F]{40}' } }
const assets = [btc, usdt, { ...usdt, code: 'usdt', networkCode: 'tron' }]
const euro = { decimals: 2, metadata: { minBuyAmount: 20, maxBuyAmount: 10000 } }
const buy = new URL('https://buy-sandbox.moonpay.com/')
for (const [key, value] of Object.entries({ apiKey: config.apiKey, currencyCode: 'btc', baseCurrencyCode: 'eur', baseCurrencyAmount: '20.00', walletAddress: 'tb1qexample', lockAmount: 'true', showOnlyCurrencies: 'btc', showWalletAddressForm: 'false' })) buy.searchParams.set(key, value)


test('selects only Bitcoin and Ethereum USDT; suspension and test mode fail closed', () => {
    assert.equal(policy.selectAsset(assets, 'usdt', 'sandbox'), usdt)
    assert.equal(policy.selectAsset(assets, 'btc', 'sandbox'), btc)
    assert.throws(() => policy.selectAsset(assets.filter(a => a !== usdt), 'usdt', 'sandbox'))
    assert.throws(() => policy.selectAsset([{ ...btc, metadata: { ...metadata, supportsTestMode: false } }], 'btc', 'sandbox'))
    assert.throws(() => policy.selectAsset([{ ...btc, metadata: { ...metadata, isSuspended: true } }], 'btc', 'production'))
    assert.throws(() => policy.selectAsset([btc, btc], 'btc', 'sandbox'))
})


test('integer precision and provider limits are exact', () => {
    assert.equal(policy.units('9007199254740993.01', 2), 900719925474099301n)
    assert.throws(() => policy.units('20.001', 2))
    policy.checkLimits(2000n, euro.metadata, 2)
    assert.throws(() => policy.checkLimits(1999n, euro.metadata, 2))
    assert.throws(() => policy.checkLimits(1000001n, euro.metadata, 2))
    assert.throws(() => policy.checkRecipient('bc1qexample', metadata, 'testnet'))
})


test('signing policy rejects arbitrary origins, parameters, duplicates, networks, recipients and amounts', () => {
    assert.equal(validateBuyUrl(buy.toString(), config, assets, euro).toString(), buy.toString())
    for (const [key, value] of [['apiKey', 'pk_live_other'], ['currencyCode', 'usdt'], ['baseCurrencyCode', 'usd'], ['baseCurrencyAmount', '19.99'], ['baseCurrencyAmount', '10000.01'], ['baseCurrencyAmount', '2e3'], ['walletAddress', 'bc1qexample'], ['redirectURL', 'https://evil.example'], ['signature', 'injected'], ['lockAmount', 'false'], ['networkCode', 'ethereum']]) {
        const changed = new URL(buy)
        changed.searchParams.set(key, value)
        assert.throws(() => validateBuyUrl(changed.toString(), config, assets, euro), key)
    }
    const duplicate = new URL(buy)
    duplicate.searchParams.append('walletAddress', 'tb1qother')
    assert.throws(() => validateBuyUrl(duplicate.toString(), config, assets, euro))
    for (const raw of [buy.toString().replace('buy-sandbox.moonpay.com', 'evil.example'), buy.toString() + '#fragment', buy.toString().replace('/?', '/other?')]) {
        assert.throws(() => validateBuyUrl(raw, config, assets, euro))
    }
})


test('MoonPay invalid configuration leaves wallet operational and never serializes a Secret', () => {
    const wallet = { ethereum: { proxyUrl: 'http://127.0.0.1:8787', proxyAccessToken: 't'.repeat(32), provider: 'https://rpc.example', chainId: 11155111, usdtAddress: '0x' + '1'.repeat(40), paymasterAddress: '0x' + '2'.repeat(40) } }
    const missing = buildWalletConfig('testnet', wallet)
    assert.equal(missing.error, null)
    assert.ok(missing.moonpayError)
    const moonpay = { apiKey: config.apiKey, environment: 'sandbox', signingEndpoint: 'http://127.0.0.1:8788/sign', accessToken: config.accessToken }
    const valid = buildWalletConfig('testnet', { ...wallet, moonpay })
    assert.equal(valid.moonpayError, null)
    assert.deepEqual(Object.keys(valid.wdkConfigs.protocols), ['moonpay_bitcoin', 'moonpay_ethereum'])
    for (const changed of [{ ...moonpay, apiSecret: 'secret-never-bundled' }, { ...moonpay, environment: 'production', apiKey: 'pk_live_example' }, { ...moonpay, signingEndpoint: 'http://remote.example/sign' }]) {
        const result = buildWalletConfig('testnet', { ...wallet, moonpay: changed })
        assert.equal(result.error, null)
        assert.ok(result.moonpayError)
        assert.equal(result.wdkConfigs.protocols, undefined)
        assert.ok(!JSON.stringify(result.wdkConfigs).includes('secret-never-bundled'))
    }
})


test('fiat proxy preserves integer input, guards locked wallets and invalidates account changes', async () => {
    let ready = true
    let identity = 'wallet-1:account-0:testnet'
    let seen
    let change = false
    const proxy = {
        async quoteBuyForWallet(options) {
            seen = options
            if (change) identity = 'wallet-2:account-0:testnet'
            return { cryptoAmount: '900719925474099301', fiatAmount: options.fiatAmountCents, fee: '123', recipient: 'real-address', code: 'btc', decimals: 8, expiresAt: new Date(Date.now() + 60000).toISOString() }
        },
        async createBuyUrl(options) { seen = options; return { buyUrl: buy.toString() } }
    }
    const fiat = createFiatOperations({ bitcoin: proxy, ethereum: proxy, identity: () => identity, requireReady: () => { if (!ready) throw new Error('locked') } })
    const quote = await fiat.quoteBuy({ asset: 'btc', fiatAmountCents: 900719925474099301n })
    assert.equal(seen.fiatAmountCents, '900719925474099301')
    assert.equal(quote.cryptoAmount, '900719925474099301')
    await fiat.createBuyUrl(quote)
    assert.equal(seen.recipient, 'real-address')
    identity = 'other-account'
    await assert.rejects(() => fiat.createBuyUrl(quote))
    change = true
    await assert.rejects(() => fiat.quoteBuy({ asset: 'btc', fiatAmountCents: 2000n }))
    ready = false
    await assert.rejects(() => fiat.quoteBuy({ asset: 'btc', fiatAmountCents: 2000n }), /locked/)
})


test('local server authenticates, signs query with HMAC and limits requests', async t => {
    const server = createMoonpayServer({ ...config, rateLimit: 2, catalog: async () => ({ assets, euro }) })
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
    t.after(() => { server.closeAllConnections(); server.close() })
    const endpoint = 'http://127.0.0.1:' + server.address().port + '/sign'
    const send = (token, body) => fetch(endpoint, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    assert.equal((await send('wrong', { url: buy.toString() })).status, 401)
    const response = await send(config.accessToken, { url: buy.toString() })
    assert.equal(response.status, 200)
    const result = new URL((await response.json()).url)
    const signature = result.searchParams.get('signature')
    result.searchParams.delete('signature')
    assert.equal(signature, createHmac('sha256', config.apiSecret).update(result.search).digest('base64'))
    assert.equal(result.searchParams.get('allowedIpAddress'), createHmac('sha256', config.apiSecret).update('203.0.113.42').digest('base64'))
    result.searchParams.delete('allowedIpAddress')
    assert.equal(result.toString(), buy.toString())
    assert.equal((await send(config.accessToken, { url: 'https://evil.example' })).status, 400)
    assert.equal((await send(config.accessToken, { url: buy.toString() })).status, 429)
})


test('app imports public config only and source sends only checkout URL to signer', async () => {
    const app = await readFile(new URL('../frontend/App.tsx', import.meta.url), 'utf8')
    assert.doesNotMatch(app, /MOONPAY_API_SECRET|\.env\.moonpay/)
    const worklet = await readFile(new URL('../modules/rothbit-wdk-moonpay/index.cjs', import.meta.url), 'utf8')
    assert.match(worklet, /body: JSON.stringify\(\{ url \}\)/)
    assert.doesNotMatch(worklet, /console\.|mnemonic|apiSecret/)
    const ui = await readFile(new URL('../frontend/EuroBuyFlow.tsx', import.meta.url), 'utf8')
    const onboarding = await readFile(new URL('../frontend/WalletOnboarding.tsx', import.meta.url), 'utf8')
    assert.match(onboarding, /generateMnemonic\(24\)/)
    assert.match(onboarding, /!backupConfirmed/)
    assert.doesNotMatch(ui, /generateMnemonic|restoreWalletFromSeed|TextInput/)
    assert.doesNotMatch(ui, /console\.|getTransactionDetail\(/)
})


test('worklet uses the real Ethereum recipient and checks token contract before USDT quote', async t => {
    const { createRequire } = await import('node:module')
    const Adapter = createRequire(import.meta.url)('../modules/rothbit-wdk-moonpay/index.cjs')
    const NativeURL = globalThis.URL
    globalThis.URL = class extends NativeURL { get origin() { return undefined } }
    t.after(() => { globalThis.URL = NativeURL })
    const actualRecipient = '0x' + 'a'.repeat(40)
    const actualContract = '0x' + 'b'.repeat(40)
    let supported = true
    const currencies = [
        { ...btc.metadata, code: 'btc', type: 'crypto', decimals: 8, precision: 8, metadata: { networkCode: 'bitcoin' } },
        { ...usdt.metadata, code: usdt.code, type: 'crypto', decimals: 6, precision: 6, metadata: { networkCode: 'ethereum', contractAddress: actualContract } },
        { ...euro.metadata, code: 'eur', type: 'fiat', decimals: 2, precision: 2 }
    ]
    const requests = []
    t.mock.method(globalThis, 'fetch', async (raw, options) => {
        const url = new URL(raw)
        requests.push({ url, options })
        if (url.pathname === '/config') return Response.json({ verified: true, chainId: 1, usdtAddress: supported ? actualContract : 'different-contract', decimals: 6 })
        if (url.pathname.endsWith('/buy_quote')) return Response.json({
            quoteCurrencyAmount: 18.123456, baseCurrencyAmount: 20,
            feeAmount: 1, extraFeeAmount: 0, networkFeeAmount: 0.25,
            quoteCurrencyPrice: 1.03, expiresAt: new Date(Date.now() + 60000).toISOString()
        })
        if (url.pathname === '/sign') {
            const original = new URL(JSON.parse(options.body).url)
            original.searchParams.set('allowedIpAddress', 'a'.repeat(43) + '=')
            original.searchParams.set('signature', 'fixture-signature')
            return Response.json({ url: original.toString() })
        }
        throw new Error('Unexpected request')
    })
    const adapter = new Adapter({ getAddress: async () => actualRecipient }, {
        ...config, signingEndpoint: 'http://127.0.0.1:8788/sign',
        ethereumProxyUrl: 'http://127.0.0.1:8787', proxyAccessToken: 'session', chainId: 1, walletNetwork: 'mainnet', usdtAddress: actualContract
    })
    adapter._supportedCurrenciesCache = { timestamp: Date.now(), data: currencies }
    const quote = await adapter.quoteBuyForWallet({ asset: 'usdt', fiatAmountCents: '2000' })
    assert.equal(quote.recipient, actualRecipient)
    assert.equal(quote.cryptoAmount, '18123456')
    assert.equal(quote.fee, '125')
    assert.equal(quote.metadata, undefined)
    const quoteRequest = requests.find(item => item.url.pathname.endsWith('/buy_quote'))
    assert.equal(quoteRequest.url.searchParams.get('walletAddress'), actualRecipient)
    assert.equal(quoteRequest.url.searchParams.get('areFeesIncluded'), 'false')
    const checkout = await adapter.createBuyUrl({ asset: 'usdt', fiatAmountCents: '2000', recipient: actualRecipient, code: usdt.code })
    assert.equal(new URL(checkout.buyUrl).searchParams.get('walletAddress'), actualRecipient)
    const signedRequest = requests.find(item => item.url.pathname === '/sign')
    assert.deepEqual(Object.keys(JSON.parse(signedRequest.options.body)), ['url'])
    await assert.rejects(() => adapter.createBuyUrl({ asset: 'usdt', fiatAmountCents: '2000', recipient: 'other', code: usdt.code }))
    supported = false
    assert.equal((await adapter.getAvailability()).assets.usdt, null)
    await assert.rejects(() => adapter.quoteBuyForWallet({ asset: 'usdt', fiatAmountCents: '2000' }))
})


test('server rejects excessive bodies and unsupported methods', async t => {
    const server = createMoonpayServer({ ...config, catalog: async () => ({ assets, euro }) })
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
    t.after(() => { server.closeAllConnections(); server.close() })
    const endpoint = 'http://127.0.0.1:' + server.address().port
    const headers = { Authorization: 'Bearer ' + config.accessToken, 'Content-Type': 'application/json' }
    assert.equal((await fetch(endpoint + '/sign', { method: 'POST', headers, body: 'x'.repeat(5000) })).status, 413)
    assert.equal((await fetch(endpoint + '/sign', { headers })).status, 404)
    assert.equal((await fetch(endpoint + '/sign', { method: 'POST', headers, body: JSON.stringify({ url: buy.toString(), extra: true }) })).status, 400)
    assert.equal((await fetch(endpoint + '/health', { headers })).status, 200)
})


test('BTC sandbox remains available while Ethereum USDT is excluded; network failures remain errors', async t => {

    const { createRequire } = await import('node:module')
    const Adapter = createRequire(import.meta.url)('../modules/rothbit-wdk-moonpay/index.cjs')
    const adapter = new Adapter({ getAddress: async () => 'tb1qexample' }, config)
    const currencies = [
        { ...metadata, code: 'btc', type: 'crypto', decimals: 8, metadata: { networkCode: 'bitcoin' } },
        { ...metadata, supportsTestMode: false, code: 'usdt_ethereum', type: 'crypto', decimals: 6, metadata: { networkCode: 'ethereum' } },
        { ...euro.metadata, code: 'eur', type: 'fiat', decimals: 2 }
    ]
    adapter._supportedCurrenciesCache = { timestamp: Date.now(), data: currencies }
    t.mock.method(globalThis, 'fetch', async () => { throw new Error('network') })
    const available = await adapter.getAvailability()
    assert.equal(available.assets.btc.code, 'btc')
    assert.equal(available.assets.usdt, null)
    assert.deepEqual(available.reasons, { btc: null, usdt: 'sandbox', xaut: 'unsupported' })
    currencies[1].supportsTestMode = true
    assert.equal((await adapter.getAvailability()).assets.usdt, null)
    adapter._supportedCurrenciesCache = null
    await assert.rejects(adapter.getAvailability())
})


test('signing errors are useful and sanitized; malformed signing and protocol responses fail closed', async t => {

    const { createRequire } = await import('node:module')
    const Adapter = createRequire(import.meta.url)('../modules/rothbit-wdk-moonpay/index.cjs')
    const adapter = new Adapter({ getAddress: async () => 'tb1qexample' }, {
        ...config, signingEndpoint: 'http://127.0.0.1:8788/sign'
    })
    const currencies = [
        { ...metadata, code: 'btc', type: 'crypto', decimals: 8, metadata: { networkCode: 'bitcoin' } },
        { ...euro.metadata, code: 'eur', type: 'fiat', decimals: 2 }
    ]
    adapter._supportedCurrenciesCache = { timestamp: Date.now(), data: currencies }
    let reply = () => Response.json({ error: 'Accesso negato' }, { status: 401 })
    t.mock.method(globalThis, 'fetch', async () => reply())
    const options = { asset: 'btc', fiatAmountCents: '2000', recipient: 'tb1qexample', code: 'btc' }
    await assert.rejects(adapter.createBuyUrl(options), /Accesso negato/)
    reply = () => Response.json({ error: 'https://secret.example/sign?apiKey=secret' }, { status: 400 })
    await assert.rejects(adapter.createBuyUrl(options), error => error.message === 'Firma MoonPay HTTP 400')
    for (const payload of [null, {}, { url: 7 }, { url: 'https://evil.example/?signature=fake' }, { url: buy.toString() }]) {
        reply = () => Response.json(payload)
        await assert.rejects(adapter.createBuyUrl(options), /Risposta firma MoonPay non valida/)
    }
    reply = () => { throw new Error('https://secret.example') }
    await assert.rejects(adapter.createBuyUrl(options), error => error.message === 'Servizio di firma MoonPay non raggiungibile. Riprova.')
    adapter._signUrl = async () => undefined
    await assert.rejects(adapter.createBuyUrl(options), /Risposta checkout MoonPay non valida/)
})


test('availability rejects stale wallets and malformed protocol payloads', async () => {

    let identity = 'first'
    const proxy = { getAvailability: async () => {
        identity = 'second'
        return { assets: { btc, usdt: null, xaut: null }, reasons: { btc: null, usdt: 'sandbox', xaut: 'unsupported' } }
    } }
    const fiat = createFiatOperations({ bitcoin: proxy, ethereum: proxy, identity: () => identity, requireReady: () => {} })
    await assert.rejects(fiat.getAvailability(), /Wallet cambiato/)
    proxy.getAvailability = async () => ({ assets: {} })
    await assert.rejects(fiat.getAvailability(), /non valida/)
})


test('MoonPay inherits the same FiatProtocol used by WDK and registers for both wallet networks', async () => {

    const { default: WDK } = await import('@tetherto/wdk')
    const { createRequire } = await import('node:module')
    const Adapter = createRequire(import.meta.url)('../modules/rothbit-wdk-moonpay/index.cjs')
    // Mnemonic pubblica di fixture; nessun account o servizio di rete viene aperto.
    const wdk = new WDK('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about')
    try {
        for (const network of ['bitcoin', 'ethereum']) {
            wdk.registerProtocol(network, 'moonpay', Adapter, config)
            assert.equal(wdk._protocols.fiat[network]?.moonpay?.Protocol, Adapter)
        }
    } finally { wdk.dispose() }
})


test('IP binding preserves signed query bytes and signs the final URL', () => {

    const raw = buy.toString().replace('currencyCode=btc', 'currencyCode=%62tc')
    const signed = bindAndSignBuyUrl(new URL(raw), config.apiSecret, '::ffff:203.0.113.42')
    assert.ok(signed.startsWith(raw + '&allowedIpAddress='))
    const unsigned = signed.slice(0, signed.lastIndexOf('&signature='))
    const parsed = new URL(signed)
    assert.equal(parsed.searchParams.get('allowedIpAddress'), createHmac('sha256', config.apiSecret).update('203.0.113.42').digest('base64'))
    assert.equal(parsed.searchParams.get('signature'), createHmac('sha256', config.apiSecret).update(new URL(unsigned).search).digest('base64'))
    assert.equal(canonicalIp('2001:0DB8:0000:0000:0000:0000:0000:0001'), '2001:db8::1')
    assert.equal(canonicalIp('::ffff:cb00:712a'), '203.0.113.42')
    for (const ip of ['127.0.0.1', '::1', '', 'garbage', '1.2.3.4:443']) {
        assert.throws(() => bindAndSignBuyUrl(buy, config.apiSecret, ip))
    }
    const injected = new URL(buy)
    injected.searchParams.set('allowedIpAddress', 'fake')
    assert.throws(() => validateBuyUrl(injected.toString(), config, assets, euro))
})


test('IP discovery is sandbox-only, ignores spoofed headers and fails closed on discovery errors', async t => {

    assert.throws(() => createMoonpayServer({ ...config, environment: 'production', walletNetwork: 'mainnet', apiKey: 'pk_live_fixture', localSandbox: true }))
    let seen
    let valid = true
    const server = createMoonpayServer({ ...config, getCustomerIp: undefined, localSandbox: true,
        catalog: async () => ({ assets, euro }), fetcher: async raw => {
            seen = new URL(raw)
            return Response.json({ ipAddress: valid ? '203.0.113.42' : 'invalid' })
        }
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    t.after(() => { server.closeAllConnections(); server.close() })
    const endpoint = 'http://127.0.0.1:' + server.address().port + '/sign'
    const send = () => fetch(endpoint, { method: 'POST', headers: {
        Authorization: 'Bearer ' + config.accessToken, 'Content-Type': 'application/json', 'True-Client-IP': '198.51.100.1'
    }, body: JSON.stringify({ url: buy.toString() }) })
    const result = await send()
    assert.equal(result.status, 200)
    assert.equal(seen.hostname, 'api.moonpay.com')
    assert.equal(seen.pathname, '/v4/ip_address')
    const signed = new URL((await result.json()).url)
    assert.equal(signed.searchParams.get('allowedIpAddress'), createHmac('sha256', config.apiSecret).update('203.0.113.42').digest('base64'))
    valid = false
    assert.equal((await send()).status, 400)
})
