import assert from 'node:assert/strict'
import test from 'node:test'
import { remoteAndroidEndpoint, verifyAndroidApkConfig } from '../scripts/android-apk-config.mjs'


const settings = { EXPO_PUBLIC_WALLET_NETWORK: 'testnet', EXPO_PUBLIC_ETHEREUM_PROXY_URL: 'https://wallet.example',
    EXPO_PUBLIC_ETHEREUM_ACCESS_TOKEN: 'fixture-token-'.repeat(4) }
const config = { chainId: 11155111, verified: true, decimals: 6,
    entryPoint: '0x0000000071727De22E5E9d8BAf0edAc6f37da032', provider: 'https://rpc.example',
    paymasterAddress: '0x1111111111111111111111111111111111111111', usdtAddress: '0x2222222222222222222222222222222222222222' }


test('standalone Android builds reject emulator, local and unauthenticated service configuration before fetching', async () => {

    const fetcher = () => { throw new Error('Invalid build must not contact an upstream') }
    await assert.rejects(verifyAndroidApkConfig({}, { fetcher }), /\.env.android/)
    for (const endpoint of ['http://127.0.0.1:8787', 'https://10.0.2.2:8787', 'https://localhost',
        'https://192.168.1.2', 'https://172.16.1.2', 'https://[::1]', 'https://[::ffff:7f00:1]',
        'https://user:password@wallet.example', 'https://wallet.example?key=secret']) {
        await assert.rejects(verifyAndroidApkConfig({ ...settings, EXPO_PUBLIC_ETHEREUM_PROXY_URL: endpoint }, { fetcher }), /HTTPS online/)
    }
    await assert.rejects(verifyAndroidApkConfig({ ...settings, EXPO_PUBLIC_ETHEREUM_ACCESS_TOKEN: 'short' }, { fetcher }), /token di accesso/)
    await assert.rejects(verifyAndroidApkConfig({ ...settings, PIMLICO_API_KEY: 'server-only' }, { fetcher }), /configurazione pubblica/)
    await assert.rejects(verifyAndroidApkConfig({ ...settings, EXPO_PUBLIC_WALLET_NETWORK: 'mainnet' }, { fetcher }), /Sepolia/)
})


test('an APK requires authenticated, verified Sepolia configuration with a compatible token and paymaster', async () => {

    await assert.rejects(verifyAndroidApkConfig(settings, { fetcher: async () => new Response(null, { status: 401 }) }), /HTTP 401/)
    for (const invalid of [{ chainId: 1 }, { verified: false }, { decimals: 18 }, { entryPoint: config.usdtAddress },
        { paymasterAddress: '0x' + '0'.repeat(40) }, { usdtAddress: 'invalid' }, { provider: 'http://127.0.0.1:8545' }]) {
        await assert.rejects(verifyAndroidApkConfig(settings, { fetcher: async () => Response.json({ ...config, ...invalid }) }))
    }
})


test('validated public build settings preserve authentication and invalidate caches when the service changes', async () => {

    const fetcher = async (url, options) => {
        assert.equal(url, 'https://wallet.example/health')
        assert.equal(options.headers.Authorization, 'Bearer ' + settings.EXPO_PUBLIC_ETHEREUM_ACCESS_TOKEN)
        assert.equal(options.redirect, 'error')
        assert.ok(options.signal)
        return Response.json(config)
    }
    const result = await verifyAndroidApkConfig(settings, { fetcher })
    assert.deepEqual(result.env, settings)
    assert.match(result.fingerprint, /^[a-f0-9]{64}$/)
    const changed = await verifyAndroidApkConfig({ ...settings, EXPO_PUBLIC_ETHEREUM_PROXY_URL: 'https://other.example' }, {
        fetcher: async () => Response.json(config)
    })
    assert.notEqual(result.fingerprint, changed.fingerprint)
    assert.equal(remoteAndroidEndpoint('https://wallet.example/'), 'https://wallet.example')
})


test('MoonPay APK configuration requires an online authenticated signer with the same public key, environment and network', async () => {

    const moonpay = { EXPO_PUBLIC_MOONPAY_API_KEY: 'pk_test_example', EXPO_PUBLIC_MOONPAY_ENVIRONMENT: 'sandbox',
        EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT: 'https://moonpay.example/sign', EXPO_PUBLIC_MOONPAY_ACCESS_TOKEN: 'moonpay-token-'.repeat(4) }
    const health = { apiKey: moonpay.EXPO_PUBLIC_MOONPAY_API_KEY, environment: 'sandbox', walletNetwork: 'testnet', ipMatching: true }
    const fetcher = async (url, options) => {
        if (url === 'https://wallet.example/health') return Response.json(config)
        assert.equal(url, 'https://moonpay.example/health')
        assert.equal(options.headers.Authorization, 'Bearer ' + moonpay.EXPO_PUBLIC_MOONPAY_ACCESS_TOKEN)
        assert.equal(options.redirect, 'error')
        return Response.json(health)
    }
    await assert.rejects(verifyAndroidApkConfig(settings, { fetcher, requireMoonpay: true }), /MoonPay online/)
    const valid = await verifyAndroidApkConfig({ ...settings, ...moonpay }, { fetcher, requireMoonpay: true })
    assert.equal(valid.env.EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT, moonpay.EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT)
    for (const changed of [{ EXPO_PUBLIC_MOONPAY_API_KEY: '' }, { EXPO_PUBLIC_MOONPAY_API_KEY: 'pk_live_example' },
        { EXPO_PUBLIC_MOONPAY_ENVIRONMENT: 'production' }, { EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT: 'http://10.0.2.2:8788/sign' },
        { EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT: 'https://moonpay.example/other' }, { EXPO_PUBLIC_MOONPAY_ACCESS_TOKEN: 'short' },
        { MOONPAY_API_SECRET: 'never-in-apk' }]) {
        await assert.rejects(verifyAndroidApkConfig({ ...settings, ...moonpay, ...changed }, { fetcher }))
    }
    for (const changed of [{ apiKey: 'pk_test_other' }, { environment: 'production' }, { walletNetwork: 'mainnet' }, { ipMatching: false }]) {
        await assert.rejects(verifyAndroidApkConfig({ ...settings, ...moonpay }, {
            fetcher: async url => Response.json(url === 'https://wallet.example/health' ? config : { ...health, ...changed })
        }), /MoonPay non verificati/)
    }
    await assert.rejects(verifyAndroidApkConfig({ ...settings, ...moonpay }, {
        fetcher: async url => url === 'https://wallet.example/health' ? Response.json(config) : new Response(null, { status: 401 })
    }), /HTTP 401/)
    const other = await verifyAndroidApkConfig({ ...settings, ...moonpay, EXPO_PUBLIC_MOONPAY_ACCESS_TOKEN: 'different-'.repeat(4) }, {
        fetcher: async url => Response.json(url === 'https://wallet.example/health' ? config : health)
    })
    assert.notEqual(valid.fingerprint, other.fingerprint)
})
