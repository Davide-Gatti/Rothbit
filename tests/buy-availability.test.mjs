import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { observeBuyAvailability, buyAssetId, buyAssetLabel } = await loadTypescript(new URL('../frontend/buyAvailability.ts', import.meta.url))
const value = { assets: { btc: { code: 'btc' }, usdt: null }, reasons: { btc: null, usdt: 'sandbox' } }
const flush = () => new Promise(resolve => setImmediate(resolve))


test('availability waits for the account, retries after errors, and discards prior wallet results', async () => {

    const states = []
    let requests = 0
    const request = async () => { requests++; return value }
    let stop = observeBuyAvailability(false, request, state => states.push(state))
    await flush()
    assert.equal(requests, 0)
    assert.equal(states.at(-1).status, 'loading')
    stop()
    stop = observeBuyAvailability(true, async () => { throw new Error('offline') }, state => states.push(state))
    await flush()
    assert.equal(states.at(-1).status, 'error')
    stop()
    stop = observeBuyAvailability(true, request, state => states.push(state))
    await flush()
    assert.equal(states.at(-1).status, 'ready')
    assert.equal(states.at(-1).value, value)
    stop()
    let finish
    stop = observeBuyAvailability(true, () => new Promise(resolve => { finish = resolve }), state => states.push(state))
    await flush()
    stop()
    observeBuyAvailability(false, request, state => states.push(state))
    finish(value)
    await flush()
    assert.equal(states.at(-1).status, 'loading')
})


test('Bitcoin identifiers map to BTC and sandbox exclusions have no label', () => {

    assert.equal(buyAssetId('bitcoin'), 'btc')
    assert.equal(buyAssetId('usdt'), 'usdt')
    assert.equal(buyAssetLabel('bitcoin', value), '')
    assert.equal(buyAssetLabel('usdt', value), '')
    assert.equal(buyAssetLabel('xaut', value), 'Non disponibile')
    assert.equal(buyAssetLabel('usdt', null), '')
})
