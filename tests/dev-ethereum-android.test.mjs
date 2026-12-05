import assert from 'node:assert/strict'
import test from 'node:test'
import { connectAndroid, keepAndroidConnected } from '../scripts/dev-ethereum.mjs'


const env = { EXPO_PUBLIC_ETHEREUM_PROXY_URL: 'http://127.0.0.1:8787',
    EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT: 'http://127.0.0.1:8788/sign' }


test('service ports reconnect when the emulator arrives later or its reverse mappings are removed', async () => {
    let devices = 'List of devices attached\n', tick, cancelled = false
    const mappings = new Set()
    const run = (_, args) => {
        if (args[0] === 'devices') return { status: 0, stdout: devices }
        mappings.add(args.join(' '))
        return { status: 0, stdout: '' }
    }
    const stop = keepAndroidConnected(env, {
        connect: settings => connectAndroid(settings, { run }),
        schedule(callback, delay) { assert.equal(delay, 5000); tick = callback; return {} },
        cancel() { cancelled = true }
    })
    await tick()
    assert.equal(mappings.size, 0)
    devices += 'emulator-5554\tdevice\n'
    await tick()
    assert.ok(mappings.has('-s emulator-5554 reverse tcp:8787 tcp:8787'))
    assert.ok(mappings.has('-s emulator-5554 reverse tcp:8788 tcp:8788'))
    mappings.clear()
    await tick()
    assert.equal(mappings.size, 2)
    stop()
    assert.equal(cancelled, true)
    mappings.clear()
    await tick()
    assert.equal(mappings.size, 0)
})


test('connection attempts never overlap and temporary failures are retried', async () => {
    let tick, calls = 0, reject
    const stop = keepAndroidConnected(env, {
        connect() { calls++; return new Promise((_, no) => { reject = no }) },
        schedule(callback) { tick = callback; return {} }, cancel() {}
    })
    const pending = tick()
    await tick()
    assert.equal(calls, 1)
    reject(new Error('device disconnected'))
    await pending
    const retry = tick()
    assert.equal(calls, 2)
    reject(new Error('ADB unavailable'))
    await retry
    stop()
})
