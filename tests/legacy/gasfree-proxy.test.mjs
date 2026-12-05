import assert from 'node:assert/strict'
import test from 'node:test'
import { createHmac } from 'node:crypto'
import { createGasfreeProxy } from '../../backend/gasfreeProxy.mjs'
import TronManager from '../../modules/rothbit-wdk-tron-gasfree/index.cjs'


const accessToken = 'test-proxy-token-00000000000000000000'
const address = 'TQ6qStrS2ZJ96gieZJC8AurTxwqJETmjfp'
const signed = {
    token: address, serviceProvider: address, user: address, receiver: address,
    value: '9007199254740993', maxFee: '1000000', deadline: 1800000000,
    version: 1, nonce: 0, sig: 'ab'.repeat(65)
}


async function proxy(t, overrides = {}) {

    const calls = []
    const server = createGasfreeProxy({
        apiKey: 'fixture-key', apiSecret: 'fixture-secret', accessToken,
        now: () => 1700000000000,
        fetcher: async (url, options) => {
            calls.push({ url, options })
            return Response.json({ code: 200, data: { providers: [{ address }] } })
        },
        ...overrides
    })
    await new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', resolve)
    })
    t.after(async () => {
        server.closeAllConnections()
        await new Promise(resolve => server.close(resolve))
    })
    const origin = 'http://127.0.0.1:' + server.address().port
    return {
        calls,
        request: (path, options = {}) => fetch(origin + path, {
            ...options,
            headers: { Authorization: 'Bearer ' + accessToken, ...options.headers }
        })
    }
}


test('proxy signs the exact selected network path and keeps the client token upstream-free', async t => {

    for (const [network, prefix, origin] of [
        ['testnet', '/nile', 'https://open-test.gasfree.io'],
        ['mainnet', '/tron', 'https://open.gasfree.io']
    ]) {
        const { request, calls } = await proxy(t, { network })
        const path = prefix + '/api/v1/config/provider/all'
        const response = await request(path)
        assert.equal(response.status, 200)
        assert.equal(response.headers.get('cache-control'), 'no-store')
        assert.equal(response.headers.get('authorization'), null)
        assert.equal(calls[0].url, origin + path)
        const signature = createHmac('sha256', 'fixture-secret').update('GET' + path + '1700000000').digest('base64')
        assert.equal(calls[0].options.headers.Authorization, 'ApiKey fixture-key:' + signature)
        assert.equal(calls[0].options.headers.Timestamp, '1700000000')
        assert.equal(calls[0].options.body, undefined)
        assert.equal(calls[0].options.redirect, 'error')
        assert.equal(JSON.stringify(calls).includes(accessToken), false)
    }
})


test('proxy rejects unauthorized requests and unsupported paths before contacting Gasfree', async t => {

    const { request, calls } = await proxy(t)
    for (const authorization of ['', 'Bearer wrong']) {
        assert.equal((await request('/nile/api/v1/config/provider/all', { headers: { Authorization: authorization } })).status, 401)
    }
    for (const path of ['/tron/api/v1/config/provider/all', '/nile/api/v1/config/provider/all?url=https://evil.example']) {
        assert.equal((await request(path)).status, 404)
    }
    for (const path of ['/nile/api/v1/gasfree/submit', '/nile/api/v1/other']) {
        assert.equal((await request(path)).status, 405)
    }
    assert.equal(calls.length, 0)
})


test('proxy forwards only signed transfers, preserving integer precision', async t => {

    const { request, calls } = await proxy(t)
    const response = await request('/nile/api/v1/gasfree/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(signed)
    })
    assert.equal(response.status, 200)
    assert.deepEqual(JSON.parse(calls[0].options.body), signed)
    const signature = createHmac('sha256', 'fixture-secret')
        .update('POST/nile/api/v1/gasfree/submit1700000000').digest('base64')
    assert.equal(calls[0].options.headers.Authorization, 'ApiKey fixture-key:' + signature)
})


test('proxy rejects secrets, malformed signatures and oversized bodies', async t => {

    const { request, calls } = await proxy(t)
    for (const body of [
        { ...signed, seed: 'never-forward' }, { ...signed, privateKey: 'never-forward' },
        { ...signed, sig: 'invalid' }, { ...signed, value: 9007199254740992 }, { ...signed, value: '0' }
    ]) {
        assert.equal((await request('/nile/api/v1/gasfree/submit', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        })).status, 400)
    }
    assert.equal((await request('/nile/api/v1/gasfree/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(17000)
    })).status, 413)
    assert.equal(calls.length, 0)
})


test('proxy preserves upstream errors, hides transport details and limits requests', async t => {

    const denied = await proxy(t, { fetcher: async () => Response.json({ code: 403 }, { status: 403 }) })
    assert.equal((await denied.request('/nile/api/v1/config/token/all')).status, 403)
    const failed = await proxy(t, { fetcher: async () => { throw new Error('fixture-secret') } })
    const response = await failed.request('/nile/api/v1/address/' + address)
    assert.equal(response.status, 502)
    assert.equal((await response.text()).includes('fixture-secret'), false)
    const limited = await proxy(t, { rateLimit: 1 })
    assert.equal((await limited.request('/nile/api/v1/gasfree/trace-id')).status, 200)
    assert.equal((await limited.request('/nile/api/v1/gasfree/trace-id')).status, 429)
})


test('proxy refuses to start without server credentials or a valid client token', () => {

    assert.throws(() => createGasfreeProxy({ accessToken }), /GASFREE_API_KEY/)
    assert.throws(() => createGasfreeProxy({ apiKey: 'fixture', apiSecret: 'fixture', accessToken: 'short' }), /GASFREE_PROXY_TOKEN/)
})


test('the official WDK account uses bearer proxy transport while retaining local derivation', async t => {

    const manager = new TronManager('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about', {
        chainId: 3448148188, provider: 'https://nile.trongrid.io',
        gasFreeProvider: 'http://127.0.0.1:8787/nile/', serviceProvider: address,
        verifyingContract: 'THQGuFzL87ZqhxkgqYEryRAd7gqFqL5rdc', proxyAccessToken: accessToken
    })
    const account = await manager.getAccount(0)
    t.after(() => manager.dispose())
    const calls = []
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        calls.push({ url, options })
        return Response.json({ code: 200 })
    })
    await account._sendRequestToGasfreeProvider('GET', '/api/v1/config/provider/all')
    await account._sendRequestToGasfreeProvider('POST', '/api/v1/gasfree/submit', signed)
    assert.equal(calls[0].url, 'http://127.0.0.1:8787/nile/api/v1/config/provider/all')
    assert.equal(calls[0].options.headers.Authorization, 'Bearer ' + accessToken)
    assert.equal(calls[0].options.redirect, 'error')
    assert.deepEqual(JSON.parse(calls[1].options.body), signed)
    assert.equal(JSON.stringify(calls).includes('gasFreeApiSecret'), false)
    assert.equal(account, await manager.getAccount(0))
})


test('TRON getAddress works when the runtime started before service-provider discovery', async t => {

    const manager = new TronManager('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about', {
        chainId: 3448148188, provider: 'https://nile.trongrid.io',
        gasFreeProvider: 'http://127.0.0.1:8787/nile',
        verifyingContract: 'THQGuFzL87ZqhxkgqYEryRAd7gqFqL5rdc', proxyAccessToken: accessToken
    })
    t.after(() => manager.dispose())
    const calls = []
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        calls.push(url)
        assert.equal(options.headers.Authorization, 'Bearer ' + accessToken)
        if (url.endsWith('/api/v1/config/provider/all')) {
            return Response.json({ code: 200, data: { providers: [{ address }] } })
        }
        assert.match(url, /\/api\/v1\/address\/T[1-9A-HJ-NP-Za-km-z]{33}$/)
        return Response.json({ code: 200, data: { gasFreeAddress: address } })
    })
    const [first, second] = await Promise.all([manager.getAccount(0), manager.getAccount(0)])
    assert.equal(first, second)
    assert.equal(first._config.serviceProvider, address)
    assert.equal(await first.getAddress(), address)
    assert.equal(calls.filter(url => url.endsWith('/api/v1/config/provider/all')).length, 1)
})


test('failed provider discovery can be retried on the same WDK manager', async t => {

    const manager = new TronManager('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about', {
        chainId: 3448148188, provider: 'https://nile.trongrid.io',
        gasFreeProvider: 'http://127.0.0.1:8787/nile',
        verifyingContract: 'THQGuFzL87ZqhxkgqYEryRAd7gqFqL5rdc', proxyAccessToken: accessToken
    })
    t.after(() => manager.dispose())
    let available = false
    t.mock.method(globalThis, 'fetch', async () => available
        ? Response.json({ code: 200, data: { providers: [{ address }] } })
        : Response.json({ code: 503 }, { status: 503 }))
    await assert.rejects(manager.getAccount(0), /HTTP 503/)
    assert.equal(manager._config.serviceProvider, undefined)
    available = true
    const account = await manager.getAccount(0)
    assert.equal(account._config.serviceProvider, address)
})
