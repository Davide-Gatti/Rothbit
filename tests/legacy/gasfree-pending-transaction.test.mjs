import assert from 'node:assert/strict'
import test from 'node:test'
import TronManager from '../../modules/rothbit-wdk-tron-gasfree/index.cjs'


const transferId = 'eb60d463-c7b8-4229-803d-5ed67c9e5fb7'

async function fixture(t) {

    const manager = new TronManager('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about', {
        chainId: 3448148188, provider: 'https://nile.trongrid.io',
        gasFreeProvider: 'http://127.0.0.1:8787/nile',
        serviceProvider: 'TQ6qStrS2ZJ96gieZJC8AurTxwqJETmjfp',
        verifyingContract: 'THQGuFzL87ZqhxkgqYEryRAd7gqFqL5rdc',
        proxyAccessToken: 'test-proxy-token-00000000000000000000'
    })
    t.after(() => manager.dispose())
    const account = await manager.getAccount(0)
    const calls = []
    const native = { async getTransaction(hash) {
        calls.push(hash)
        return { hash, finality: 'confirmed', success: true, receipt: { id: hash } }
    } }
    t.mock.method(account, '_getTronReadOnlyAccount', async () => native)
    return { manager, account, calls, native }
}


test('an accepted GasFree transfer without a TRON hash is pending, then resolves the native receipt', async t => {

    const app = await fixture(t)
    let published = false
    const chainHash = 'a'.repeat(64)
    t.mock.method(globalThis, 'fetch', async url => {
        assert.equal(url, 'http://127.0.0.1:8787/nile/api/v1/gasfree/' + transferId)
        return Response.json({ code: 200, data: { txnHash: published ? chainHash : null } })
    })
    const wrapped = app.account.getTransaction
    assert.equal(await app.manager.getAccount(0), app.account)
    assert.equal(app.account.getTransaction, wrapped)
    assert.deepEqual(await app.account.getTransaction(transferId), { hash: transferId, finality: 'pending' })
    assert.equal(app.calls.length, 0)
    published = true
    assert.deepEqual(await app.account.getTransaction(transferId), {
        hash: transferId, finality: 'confirmed', success: true, receipt: { id: chainHash }
    })
    assert.deepEqual(app.calls, [chainHash])
})


test('transport failures and provider rejections remain errors rather than pending confirmations', async t => {

    const app = await fixture(t)
    let response = Response.json({ code: 503 }, { status: 503 })
    t.mock.method(globalThis, 'fetch', async () => response)
    await assert.rejects(app.account.getTransaction(transferId), /HTTP 503/)
    response = Response.json({ code: 404, reason: 'ID non trovato' })
    await assert.rejects(app.account.getTransaction(transferId), /ID non trovato/)
    assert.equal(app.calls.length, 0)
})


test('native receipt errors and failed transactions retain their original outcome', async t => {

    const app = await fixture(t)
    const chainHash = 'b'.repeat(64)
    t.mock.method(globalThis, 'fetch', async () => Response.json({ code: 200, data: { txnHash: chainHash } }))
    t.mock.method(app.native, 'getTransaction', async () => { throw new Error('RPC non disponibile') })
    await assert.rejects(app.account.getTransaction(transferId), /RPC non disponibile/)
    app.native.getTransaction = async () => ({ hash: chainHash, finality: 'final', success: false })
    assert.deepEqual(await app.account.getTransaction(transferId), { hash: transferId, finality: 'final', success: false })
})
