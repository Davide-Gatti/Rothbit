import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { prepareGasfree } from '../../scripts/dev-gasfree.mjs'


const address = 'TQ6qStrS2ZJ96gieZJC8AurTxwqJETmjfp'
const token = 'development-fixture-'.repeat(3)
const response = () => Response.json({ code: 200, data: { providers: [{ address }] } })


async function local(t) {

    const root = await mkdtemp(join(tmpdir(), 'rothbit-dev-'))
    t.after(() => rm(root, { recursive: true, force: true }))
    await writeFile(join(root, '.env.gasfree'), [
        'GASFREE_NETWORK=testnet', 'GASFREE_API_KEY=fixture-key',
        'GASFREE_API_SECRET=fixture-secret', 'GASFREE_PROXY_TOKEN=' + token
    ].join('\n'))
    return root
}


test('development reuses a healthy proxy and configures verified bootstrap without exposing HMAC secrets', async t => {

    const root = await local(t)
    const env = await prepareGasfree(root, { EXPO_PUBLIC_GASFREE_PROVIDER: 'http://10.0.2.2:8787/nile' }, {
        fetcher: async (url, options) => {
            assert.equal(url, 'http://127.0.0.1:8787/nile/api/v1/config/provider/all')
            assert.equal(options.headers.Authorization, 'Bearer ' + token)
            return response()
        }, launch: () => assert.fail('An existing proxy must be reused')
    })
    assert.equal(env.EXPO_PUBLIC_GASFREE_PROVIDER, 'http://127.0.0.1:8787/nile')
    assert.equal(env.EXPO_PUBLIC_GASFREE_SERVICE_PROVIDER, address)
    assert.equal(env.EXPO_PUBLIC_GASFREE_ACCESS_TOKEN, token)
    assert.equal(env.GASFREE_API_KEY, undefined)
    assert.equal(env.GASFREE_API_SECRET, undefined)
})


test('development starts a missing backend once and waits for its authenticated response', async t => {

    const root = await local(t)
    let requests = 0
    let launches = 0
    await prepareGasfree(root, {}, {
        fetcher: async () => {
            if (++requests === 1) throw Object.assign(new Error('Offline'), { cause: { code: 'ECONNREFUSED' } })
            return response()
        },
        launch: (_command, args, options) => {
            launches++
            assert.deepEqual(args, ['backend/startGasfreeProxy.mjs'])
            assert.equal(options.env.GASFREE_API_SECRET, 'fixture-secret')
            assert.equal(options.detached, true)
            const child = new EventEmitter()
            child.unref = () => {}
            queueMicrotask(() => child.emit('spawn'))
            return child
        }
    })
    assert.equal(launches, 1)
    assert.equal(requests, 2)
})


test('access denial and timeouts do not launch competing local servers', async t => {

    const root = await local(t)
    for (const fetcher of [async () => new Response('', { status: 401 }), async () => { throw new Error('Timeout') }]) {
        await assert.rejects(prepareGasfree(root, {}, { fetcher, launch: () => assert.fail('Must not spawn') }))
    }
})


test('network mismatch fails before contacting or starting a backend', async t => {

    const root = await local(t)
    await assert.rejects(prepareGasfree(root, { EXPO_PUBLIC_WALLET_NETWORK: 'mainnet' }, {
        fetcher: () => assert.fail('Must not fetch'), launch: () => assert.fail('Must not spawn')
    }), /rete/)
})


test('remote deployments preserve their endpoint and credentials without loading local secrets', async () => {

    const env = await prepareGasfree('/unused', {
        EXPO_PUBLIC_GASFREE_PROVIDER: 'https://backend.example/nile', EXPO_PUBLIC_GASFREE_ACCESS_TOKEN: token
    }, {
        fetcher: async (url, options) => {
            assert.equal(url, 'https://backend.example/nile/api/v1/config/provider/all')
            assert.equal(options.headers.Authorization, 'Bearer ' + token)
            return response()
        }, launch: () => assert.fail('Remote deployments must not start local services')
    })
    assert.equal(env.EXPO_PUBLIC_GASFREE_PROVIDER, 'https://backend.example/nile')
    assert.equal(env.EXPO_PUBLIC_GASFREE_SERVICE_PROVIDER, address)
})


test('invalid or unverified provider choices cannot be embedded in the app', async () => {

    const env = { EXPO_PUBLIC_GASFREE_PROVIDER: 'https://backend.example/nile' }
    for (const payload of [{ code: 200, data: { providers: [] } }, { code: 200, data: { providers: [{ address: 'invalid' }] } }]) {
        await assert.rejects(prepareGasfree('/unused', env, { fetcher: async () => Response.json(payload) }))
    }
    await assert.rejects(prepareGasfree('/unused', { ...env, EXPO_PUBLIC_GASFREE_SERVICE_PROVIDER: 'unverified' }, {
        fetcher: async () => response()
    }), /service provider/)
})
