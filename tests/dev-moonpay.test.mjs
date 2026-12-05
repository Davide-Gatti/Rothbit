import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { prepareMoonpay } from '../scripts/dev-moonpay.mjs'
import { connectAndroid } from '../scripts/dev-gasfree.mjs'


const token = 't'.repeat(32)
const health = { ipMatching: true, environment: 'sandbox', walletNetwork: 'testnet', apiKey: 'pk_test_fixture' }
const response = () => Response.json(health)


async function local(t, extra = '') {

    const root = await mkdtemp(join(tmpdir(), 'rothbit-moonpay-'))
    t.after(() => rm(root, { recursive: true, force: true }))
    await writeFile(join(root, '.env.moonpay'), 'MOONPAY_API_KEY=pk_test_fixture\nMOONPAY_API_SECRET=secret-fixture\nMOONPAY_ACCESS_TOKEN=' + token + '\n' + extra)
    return root
}


test('MoonPay reuses authenticated local server and aligns public configuration only', async t => {

    const root = await local(t)
    const env = await prepareMoonpay(root, { EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT: 'http://10.0.2.2:9999/sign', EXPO_PUBLIC_MOONPAY_API_KEY: 'stale' }, {
        fetcher: async (url, options) => {
            assert.equal(url, 'http://127.0.0.1:8788/health')
            assert.equal(options.headers.Authorization, 'Bearer ' + token)
            return response()
        }, launch: () => assert.fail('Must reuse server')
    })
    assert.equal(env.EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT, 'http://127.0.0.1:8788/sign')
    assert.equal(env.EXPO_PUBLIC_MOONPAY_API_KEY, health.apiKey)
    assert.equal(env.EXPO_PUBLIC_MOONPAY_ENVIRONMENT, 'sandbox')
    assert.equal(env.EXPO_PUBLIC_MOONPAY_ACCESS_TOKEN, token)
    assert.equal(env.MOONPAY_API_SECRET, undefined)
})


test('MoonPay starts once after connection refusal and waits for health', async t => {

    const root = await local(t)
    let requests = 0
    let launches = 0
    await prepareMoonpay(root, {}, {
        fetcher: async () => {
            if (++requests < 3) throw Object.assign(new Error('offline'), { cause: { code: 'ECONNREFUSED' } })
            return response()
        }, launch: (_command, args, options) => {
            launches++
            assert.deepEqual(args, ['backend/startMoonpayServer.mjs'])
            assert.equal(options.env.MOONPAY_API_SECRET, 'secret-fixture')
            const child = new EventEmitter()
            child.unref = () => {}
            queueMicrotask(() => child.emit('spawn'))
            return child
        }
    })
    assert.equal(launches, 1)
    assert.equal(requests, 3)
})


test('MoonPay rejects unauthorized, slow, malformed and inconsistent active services without spawning', async t => {

    const root = await local(t)
    for (const fetcher of [async () => new Response('', { status: 401 }), async () => { throw new Error('timeout') },
        async () => new Response('invalid'), async () => Response.json({ ...health, environment: 'production' }),
        async () => Response.json({ ...health, walletNetwork: 'mainnet' }), async () => Response.json({ ...health, apiKey: 'pk_test_other' })]) {
        await assert.rejects(prepareMoonpay(root, {}, { fetcher, launch: () => assert.fail('Must not spawn') }))
    }
    await assert.rejects(prepareMoonpay(root, { EXPO_PUBLIC_WALLET_NETWORK: 'mainnet' }, { fetcher: () => assert.fail('Must not fetch') }), /rete/)
    for (const extra of ['MOONPAY_PORT=0', 'MOONPAY_HOST=0.0.0.0', 'MOONPAY_ENVIRONMENT=production', 'MOONPAY_ACCESS_TOKEN=short']) {
        await assert.rejects(prepareMoonpay(await local(t, extra), {}, { fetcher: () => assert.fail('Must not fetch') }))
    }
})


test('remote MoonPay endpoint and credentials are preserved', async () => {

    const input = { EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT: 'https://backend.example/sign',
        EXPO_PUBLIC_MOONPAY_API_KEY: health.apiKey, EXPO_PUBLIC_MOONPAY_ENVIRONMENT: 'sandbox', EXPO_PUBLIC_MOONPAY_ACCESS_TOKEN: token }
    assert.deepEqual(await prepareMoonpay('/unused', input, {
        fetcher: async url => { assert.equal(url, 'https://backend.example/health'); return response() },
        launch: () => assert.fail('Remote service')
    }), input)
    await assert.rejects(prepareMoonpay('/unused', { ...input, EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT: 'http://backend.example/sign' }))
})


test('Android connects both local ports for each device and preserves remote services', async () => {

    const calls = []
    const run = (_adb, args) => {
        calls.push(args)
        return { status: 0, stdout: 'List of devices attached\nphone device\nemulator device\noffline offline\n' }
    }
    await connectAndroid({ EXPO_PUBLIC_GASFREE_PROVIDER: 'http://127.0.0.1:8787/nile',
        EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT: 'http://127.0.0.1:8788/sign' }, { run })
    assert.deepEqual(calls.slice(1), ['phone', 'emulator'].flatMap(serial => [8787, 8788].map(port => ['-s', serial, 'reverse', 'tcp:' + port, 'tcp:' + port])))
    calls.length = 0
    await connectAndroid({ EXPO_PUBLIC_GASFREE_PROVIDER: 'https://remote.example/nile',
        EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT: 'https://remote.example/sign' }, { run })
    assert.equal(calls.length, 0)
    await assert.rejects(connectAndroid({ EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT: 'http://127.0.0.1:8788/sign' }, {
        run: () => ({ status: 1 })
    }), /ADB/)
})
