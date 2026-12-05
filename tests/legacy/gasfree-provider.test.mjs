import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTypescript } from '../helpers/load-typescript.mjs'


const { resolveWalletConfig } = await loadTypescript(new URL('../../runtime/walletConfig.ts', import.meta.url))
// Indirizzi dalle fixture della documentazione; non costituiscono default di deployment.
const address = 'TQ6qStrS2ZJ96gieZJC8AurTxwqJETmjfp'
const otherAddress = 'TKtWbdzEq5ss9vTS9kwRhBp5mXmBfBns3E'

function providerResponse(providers) {

    return Response.json({ code: 200, data: { providers } })
}


test('automatically discovers a provider on the selected network without sending secrets', async () => {

    for (const [network, endpoint, chainId] of [
        ['testnet', 'https://open-test.gasfree.io/nile', 3448148188],
        ['mainnet', 'https://open.gasfree.io/tron', 728126428]
    ]) {
        let requests = 0
        const result = await resolveWalletConfig(network, {}, {
            fetcher: async (url, options) => {
                requests++
                assert.equal(url, endpoint + '/api/v1/config/provider/all')
                assert.equal(options.method, 'GET')
                assert.equal(options.body, undefined)
                assert.deepEqual(options.headers, { Accept: 'application/json' })
                return providerResponse([{ address }])
            }
        })
        assert.equal(requests, 1)
        assert.equal(result.error, null)
        assert.equal(result.wdkConfigs.networks.tron.config.serviceProvider, address)
        assert.equal(result.wdkConfigs.networks.tron.config.chainId, chainId)
        assert.equal(result.wdkConfigs.networks.tron.config.gasFreeProvider, endpoint)
    }
})


test('explicit provider configuration avoids discovery and normalizes the WDK endpoint', async () => {

    const result = await resolveWalletConfig('testnet', {
        tron: { serviceProvider: address, gasFreeProvider: 'https://proxy.example/nile/' }
    }, { fetcher: async () => { throw new Error('Must not fetch') } })
    assert.equal(result.wdkConfigs.networks.tron.config.serviceProvider, address)
    assert.equal(result.wdkConfigs.networks.tron.config.gasFreeProvider, 'https://proxy.example/nile')
})


test('connection checks contact the backend even with an already configured provider', async () => {

    const config = { tron: { serviceProvider: address } }
    let requests = 0
    await resolveWalletConfig('testnet', config, {
        verifyConnection: true,
        fetcher: async () => { requests++; return providerResponse([{ address }, { address: otherAddress }]) }
    })
    assert.equal(requests, 1)
    await assert.rejects(resolveWalletConfig('testnet', config, {
        verifyConnection: true, fetcher: async () => new Response('', { status: 503 })
    }), /HTTP 503/)
    await assert.rejects(resolveWalletConfig('testnet', config, {
        verifyConnection: true, fetcher: async () => providerResponse([{ address: otherAddress }])
    }), /non disponibile/)
})


test('discovery uses the configured proxy and preserves public overrides', async () => {

    const result = await resolveWalletConfig('testnet', {
        bitcoin: { bip: 44 },
        tron: { gasFreeProvider: 'https://proxy.example/nile/', provider: 'https://rpc.example' }
    }, {
        fetcher: async url => {
            assert.equal(url, 'https://proxy.example/nile/api/v1/config/provider/all')
            return providerResponse([{ address }])
        }
    })
    assert.equal(result.wdkConfigs.networks.bitcoin.config.bip, 44)
    assert.equal(result.wdkConfigs.networks.tron.config.provider, 'https://rpc.example')
})


test('denied access is reported explicitly instead of choosing a made-up provider', async () => {

    for (const status of [401, 403]) {
        await assert.rejects(resolveWalletConfig('testnet', {}, {
            fetcher: async () => new Response('', { status })
        }), /accesso negato/)
    }
    await assert.rejects(resolveWalletConfig('testnet', {}, {
        fetcher: async () => new Response('', { status: 503 })
    }), /Gasfree HTTP 503/)
})


test('empty, invalid or ambiguous provider lists cannot initialize the wallet', async () => {

    for (const providers of [[], [{ address: 'invalid' }], [{ address }, { address: otherAddress }]]) {
        await assert.rejects(resolveWalletConfig('testnet', {}, {
            fetcher: async () => providerResponse(providers)
        }))
    }
    for (const payload of [{ code: 400, data: null }, { code: 200, data: {} }]) {
        await assert.rejects(resolveWalletConfig('testnet', {}, {
            fetcher: async () => Response.json(payload)
        }), /non valida/)
    }
})


test('invalid settings are rejected before provider discovery', async () => {

    for (const tron of [
        { gasFreeProvider: 'invalid' },
        { gasFreeProvider: 'https://user:password@proxy.example' },
        { gasFreeApiSecret: 'secret' },
        { serviceProvider: '' }
    ]) {
        let called = false
        await assert.rejects(resolveWalletConfig('testnet', { tron }, {
            fetcher: async () => { called = true; return providerResponse([{ address }]) }
        }))
        assert.equal(called, false)
    }
})


test('discovery timeout aborts the HTTP request', async () => {

    await assert.rejects(resolveWalletConfig('testnet', {}, {
        timeoutMs: 5,
        fetcher: async (_url, { signal }) => new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        })
    }), /Timeout/)
})


test('changing configuration can cancel in-flight discovery', async () => {

    const controller = new AbortController()
    const discovery = resolveWalletConfig('testnet', {}, {
        signal: controller.signal,
        fetcher: async (_url, { signal }) => new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })
        })
    })
    controller.abort()
    await assert.rejects(discovery, /cancelled/)
})


test('discovery authenticates to the configured proxy and passes the session token to WDK', async () => {

    const token = 'fixture-token-00000000000000000000'
    const result = await resolveWalletConfig('testnet', {
        tron: { gasFreeProvider: 'http://127.0.0.1:8787/nile', proxyAccessToken: token }
    }, {
        fetcher: async (_url, options) => {
            assert.equal(options.headers.Authorization, 'Bearer ' + token)
            assert.equal(options.redirect, 'error')
            return providerResponse([{ address }])
        }
    })
    assert.equal(result.wdkConfigs.networks.tron.config.proxyAccessToken, token)
})


test('proxy credentials cannot be sent to the official service or an insecure remote endpoint', async () => {

    for (const endpoint of ['https://open-test.gasfree.io/nile', 'https://open.gasfree.io/tron', 'http://remote.example/nile']) {
        await assert.rejects(resolveWalletConfig('testnet', {
            tron: { gasFreeProvider: endpoint, proxyAccessToken: 'fixture-token-00000000000000000000' }
        }, { fetcher: async () => { assert.fail('Must not contact rejected endpoint') } }))
    }
})


test('pending discovery registers both networks before the worklet starts', async () => {

    const { buildWalletConfig, GasfreeProviderPendingError } = await loadTypescript(new URL('../../runtime/walletConfig.ts', import.meta.url))
    const initial = buildWalletConfig('testnet', {
        tron: { gasFreeProvider: 'https://proxy.example/nile', proxyAccessToken: 't'.repeat(32) }
    })
    assert.ok(initial.error instanceof GasfreeProviderPendingError)
    assert.deepEqual(Object.keys(initial.wdkConfigs.networks), ['bitcoin', 'tron'])
    assert.equal(initial.wdkConfigs.networks.tron.config.serviceProvider, undefined)
    assert.equal(initial.wdkConfigs.networks.tron.config.gasFreeProvider, 'https://proxy.example/nile')
    assert.equal(initial.wdkConfigs.networks.tron.config.proxyAccessToken, 't'.repeat(32))
})
