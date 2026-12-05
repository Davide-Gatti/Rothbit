import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { createWalletSession } = await loadTypescript(new URL('../runtime/walletSession.ts', import.meta.url))
const { createCustodyStorage } = await loadTypescript(new URL('../runtime/custodyStorage.ts', import.meta.url))
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }

function sessionHarness() {

    let now = 0, backgroundAt, valid = false, prompts = 0, stops = 0, clears = 0
    let request = deferred()
    const session = createWalletSession({
        valid: () => valid && (backgroundAt === undefined || now - backgroundAt < 30000),
        consent: async () => {},
        authorize: async () => { prompts++; await request.promise; valid = true },
        stop: async () => { stops++ },
        clear: () => { clears++; valid = false }
    })
    return { session, get prompts() { return prompts }, get stops() { return stops }, get clears() { return clears },
        approve: () => request.resolve(), cancel: () => request.reject(new Error('cancelled')),
        retry: () => { request = deferred() }, background: () => { backgroundAt = now }, advance: ms => { now += ms },
        active: () => { const result = session.canResume(); backgroundAt = undefined; return result } }
}


test('concurrent unlock requests share one authentication; cancellation is never retried automatically', async () => {

    const app = sessionHarness()
    const first = app.session.unlock(), second = app.session.unlock()
    assert.equal(first, second)
    await Promise.resolve(); await Promise.resolve()
    assert.equal(app.prompts, 1)
    app.cancel()
    await assert.rejects(first, /cancelled/)
    assert.equal(app.session.authorized, false)
    assert.equal(app.prompts, 1)
    app.retry()
    const retry = app.session.unlock()
    app.approve()
    await retry
    app.session.assertSession()
    assert.equal(app.prompts, 2)
})


test('a late authentication result cannot reopen a manually locked session', async () => {

    const app = sessionHarness()
    const opening = app.session.unlock()
    await app.session.lock()
    app.approve()
    await assert.rejects(opening, /scaduto/)
    assert.throws(app.session.assertSession, /Sbloccare/)
    assert.equal(app.stops, 1)
})


test('foreground before 30 seconds keeps the session; a suspended timer cannot extend it', async () => {

    const app = sessionHarness()
    app.approve(); await app.session.unlock()
    app.background(); app.advance(29999)
    assert.equal(app.active(), true)
    app.session.assertSession()
    app.background(); app.advance(30000)
    assert.equal(app.active(), false)
    assert.throws(app.session.assertSession, /Sbloccare/)
    assert.equal(app.stops, 1)
})


test('operations reject an expired session even before a foreground event', async () => {

    const app = sessionHarness()
    app.approve(); await app.session.unlock()
    app.background(); app.advance(60000)
    assert.throws(app.session.assertSession, /Sbloccare/)
    assert.equal(app.stops, 1)
})


const original = { encryptedSeed: 'seed-old', encryptedEntropy: 'entropy-old', encryptionKey: 'key-old' }
const rotated = { encryptedSeed: 'seed-new', encryptedEntropy: 'entropy-new', encryptionKey: 'key-new' }

function storageHarness(failure) {

    const state = { legacy: { ...original }, record: null, phase: null, verified: false, reads: 0, deleted: 0 }
    let authorized = false
    let fail = failure
    const interrupt = step => { if (fail === step) { fail = undefined; throw new Error('crash at ' + step) } }
    const legacy = {
        getAllEncrypted: async () => { state.reads++; interrupt('legacy'); return state.legacy },
        hasWallet: async () => Boolean(state.legacy),
        deleteWallet: async () => { interrupt('delete'); state.deleted++; state.legacy = null },
        cleanup() {}
    }
    const vault = {
        hasRecord: () => state.record !== null,
        recordState: () => state.phase,
        stage: async (_id, encryptedSeed, encryptedEntropy, encryptionKey) => {
            interrupt('stage-before')
            state.record = { encryptedSeed, encryptedEntropy, encryptionKey }; state.phase = 'staged'
            interrupt('stage-after')
        },
        read: async () => { interrupt('read'); return state.record },
        activate: async () => {
            interrupt('activate-before')
            assert.equal(state.verified, true, 'commit is only permitted after verification')
            state.phase = 'active'; interrupt('activate-after')
        }
    }
    const crypto = async (method, values) => {
        interrupt(method)
        if (method === 'rotate') { assert.deepEqual(values[0], original); return { ...rotated } }
        assert.deepEqual(values[1], rotated)
        assert.deepEqual(values[0], values[0].encryptionKey === original.encryptionKey ? original : rotated)
        state.verified = true
        return true
    }
    const create = () => createCustodyStorage({ legacy, vault, crypto,
        authorize: async () => { authorized = true }, assertSession: () => { if (!authorized) throw Error('locked') } })
    return { state, create, corrupt: () => { state.record.encryptedSeed = 'corrupt' }, lock: () => { authorized = false } }
}


test('migration rotates the key, rereads before activation and preserves wallet identity', async () => {

    const app = storageHarness()
    const storage = app.create()
    assert.deepEqual(await storage.prepareWallet('wallet-id'), rotated)
    assert.equal(app.state.phase, 'active')
    assert.equal(app.state.legacy, null)
    assert.equal(app.state.deleted, 1)
})


for (const phase of ['legacy', 'rotate', 'stage-before', 'stage-after', 'read', 'verify', 'activate-before', 'activate-after', 'delete']) {
    test('migration resumes after interruption at ' + phase + ' without losing the only copy', async () => {

        const app = storageHarness(phase)
        await assert.rejects(app.create().prepareWallet('same-id'), /crash/)
        assert.ok(app.state.legacy || app.state.phase === 'active')
        assert.deepEqual(await app.create().prepareWallet('same-id'), rotated)
        assert.equal(app.state.phase, 'active')
        assert.equal(app.state.legacy, null)
    })
}


test('active storage corruption never falls back to the weak copy', async () => {

    const app = storageHarness('delete')
    await assert.rejects(app.create().prepareWallet('same-id'))
    const reads = app.state.reads
    app.corrupt()
    await assert.rejects(app.create().prepareWallet('same-id'))
    assert.equal(app.state.reads, reads)
    assert.equal(app.state.phase, 'active')
    assert.ok(app.state.legacy)
})


test('new wallet staged data survives process death before activation', async () => {

    const app = storageHarness('activate-before')
    app.state.legacy = null
    const storage = app.create()
    await storage.setEncryptionKey(rotated.encryptionKey, 'new-id')
    await storage.setEncryptedSeed(rotated.encryptedSeed, 'new-id')
    await assert.rejects(storage.setEncryptedEntropy(rotated.encryptedEntropy, 'new-id'))
    assert.equal(app.state.phase, 'staged')
    assert.deepEqual(await app.create().prepareWallet('new-id'), rotated)
    assert.equal(app.state.phase, 'active')
})


test('WDK rollback cannot erase committed or staged protected material', async () => {

    const app = storageHarness()
    const storage = app.create()
    await storage.prepareWallet('wallet-id')
    await assert.rejects(storage.deleteWallet('wallet-id'), /esplicito/)
    assert.equal(app.state.phase, 'active')
    storage.clearSession(); app.lock()
    await assert.rejects(storage.setEncryptedSeed('ciphertext', 'wallet-id'), /locked/)
})


test('a late vault response from a previous session cannot populate the new session cache', async () => {

    const response = deferred()
    let valid = true
    const vault = {
        hasRecord: () => true, recordState: () => 'active', read: () => response.promise,
        activate: async () => {}, stage: async () => {}, deleteRecord: async () => {}
    }
    const storage = createCustodyStorage({ vault,
        legacy: { deleteWallet: async () => {} },
        authorize: async () => {}, assertSession: () => { if (!valid) throw Error('locked') },
        crypto: async () => true
    })
    const old = storage.prepareWallet('id')
    await Promise.resolve()
    valid = false; storage.clearSession(); valid = true
    response.resolve(rotated)
    await assert.rejects(old, /scaduta/)
    assert.deepEqual(await storage.prepareWallet('id'), rotated)
})


test('staged wallet identifiers rebuild the public inventory after a crash', () => {

    const storage = createCustodyStorage({
        vault: { listRecordIds: () => ['["rothbit-original-id"]'] },
        legacy: {}, authorize: async () => {}, assertSession() {}, crypto: async () => true
    })
    assert.deepEqual(storage.listWalletIdentifiers(), ['rothbit-original-id'])
})


test('concurrent unlocks share wallet loading too, and different targets cannot overlap', async () => {

    const app = sessionHarness()
    const loaded = deferred()
    let loads = 0
    const load = async () => { loads++; await loaded.promise }
    const first = app.session.unlockWallet('first', load)
    const same = app.session.unlockWallet('first', load)
    assert.equal(first, same)
    await assert.rejects(app.session.unlockWallet('second', load), /altro wallet/)
    app.approve()
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    loaded.resolve()
    await first
    assert.equal(app.prompts, 1)
    assert.equal(loads, 1)
})
