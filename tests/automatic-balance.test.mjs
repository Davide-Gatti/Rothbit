import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { observeAutomaticBalance } = await loadTypescript(new URL('../frontend/automaticBalance.ts', import.meta.url))
const settle = async () => { await Promise.resolve(); await Promise.resolve() }


function clock() {

    const timers = new Map()
    let id = 0
    return {
        timers,
        schedule(fn, delay) { timers.set(++id, { fn, delay }); return id },
        cancel(key) { timers.delete(key) },
        async next() {
            const [key, timer] = timers.entries().next().value
            timers.delete(key)
            timer.fn()
            await settle()
        }
    }
}


test('automatic balance discovers a delayed credit without a manual action', async () => {
    const time = clock()
    const updates = []
    const values = [0n, 0n, 25000n]
    const stop = observeAutomaticBalance(async () => values.shift(), update => updates.push(update),
        { busy: false }, time.schedule, time.cancel)
    await settle()
    assert.equal([...time.timers.values()][0].delay, 15000)
    await time.next()
    await time.next()
    assert.deepEqual(updates, [{ status: 'ready', value: 0n }, { status: 'ready', value: 0n }, { status: 'ready', value: 25000n }])
    stop()
    assert.equal(time.timers.size, 0)
})


test('network errors retry automatically and never replace a known balance with zero', async () => {
    const time = clock()
    const updates = []
    let calls = 0
    const stop = observeAutomaticBalance(async () => {
        if (++calls === 2) throw new Error('offline')
        return BigInt(calls)
    }, update => updates.push(update), { busy: false }, time.schedule, time.cancel)
    await settle()
    await time.next()
    assert.equal([...time.timers.values()][0].delay, 30000)
    await time.next()
    assert.deepEqual(updates, [{ status: 'ready', value: 1n }, { status: 'error' }, { status: 'ready', value: 3n }])
    stop()
})


test('wallet changes and background pause discard in-flight results and never overlap reads', async () => {
    const time = clock()
    const gate = { busy: false }
    const updates = []
    let resolve
    const stop = observeAutomaticBalance(() => new Promise(done => { resolve = done }),
        update => updates.push(update), gate, time.schedule, time.cancel)
    assert.equal(time.timers.size, 1)
    stop()
    let calls = 0
    const resume = observeAutomaticBalance(async () => { calls++; return 42n },
        update => updates.push(update), gate, time.schedule, time.cancel)
    assert.equal(calls, 0)
    resolve(123n)
    await settle()
    assert.deepEqual(updates, [])
    await time.next()
    assert.equal(calls, 1)
    assert.deepEqual(updates, [{ status: 'ready', value: 42n }])
    resume()
    assert.equal(time.timers.size, 0)
})


test('a stalled balance read leaves loading after 15 seconds and accepts a late result without overlapping reads', async () => {
    const time = clock()
    const gate = { busy: false }
    const updates = []
    let resolve
    let calls = 0
    const stop = observeAutomaticBalance(() => {
        calls++
        return new Promise(done => { resolve = done })
    }, update => updates.push(update), gate, time.schedule, time.cancel)
    assert.equal([...time.timers.values()][0].delay, 15000)
    await time.next()
    assert.deepEqual(updates, [{ status: 'error' }])
    assert.equal(calls, 1)
    assert.equal(gate.busy, true)
    resolve(0n)
    await settle()
    assert.deepEqual(updates, [{ status: 'error' }, { status: 'ready', value: 0n }])
    assert.equal(gate.busy, false)
    stop()
    assert.equal(time.timers.size, 0)
})


test('buy flow refreshes on selection and checkout return and removes manual balance action', async () => {
    const flow = await readFile(new URL('../frontend/EuroBuyFlow.tsx', import.meta.url), 'utf8')
    assert.doesNotMatch(flow, /Aggiorna saldo reale|pendingCheckout|returnRefresh/)
    assert.match(flow, /active && !checkout && wallet.walletStatus === 'UNLOCKED'/)
    assert.match(flow, /return observeAutomaticBalance/)
    assert.match(flow, /balanceStatus === 'error'/)
    assert.doesNotMatch(flow, /Il saldo si aggiorna automaticamente|Checkout chiuso|Caricamento saldo|checkoutReturned/)
})
