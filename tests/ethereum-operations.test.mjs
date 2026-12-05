import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { createWalletOperations } = await loadTypescript(new URL('../runtime/walletOperations.ts', import.meta.url))
const { createEthereumSubmission } = await loadTypescript(new URL('../runtime/ethereumSubmission.ts', import.meta.url))
const usdt = '0x1111111111111111111111111111111111111111'
const property = '0x2222222222222222222222222222222222222222'
const destination = '0x3333333333333333333333333333333333333333'


function fixture() {
    const records = new Map(), calls = []
    const settings = { usdt: 100n, property: 1000n, fee: 10n, timeout: false, success: true, lookupError: undefined }
    const userOperationHash = '0x' + 'a'.repeat(64), transactionHash = '0x' + 'b'.repeat(64)
    const submission = createEthereumSubmission(records, () => '11155111:smart-account')
    const account = {
        getTokenBalance: async token => token === usdt ? settings.usdt : settings.property,
        quoteTransfer: async () => ({ fee: settings.fee }), quoteSendTransaction: async () => ({ fee: settings.fee }),
        transfer: async (transfer, config) => { calls.push({ transfer, config }); if (settings.timeout) throw new Error('timeout'); return { hash: userOperationHash, fee: settings.fee } },
        sendTransaction: async (transaction, config) => { calls.push({ transaction, config }); return { hash: userOperationHash, fee: settings.fee } },
        getTransaction: async () => {
            if (settings.lookupError) throw settings.lookupError
            return { hash: userOperationHash, finality: 'confirmed', fee: '999999999999', success: true,
                userOperationReceipt: { success: settings.success, receipt: { transactionHash } } }
        }
    }
    const create = () => createWalletOperations({ walletManager: {}, bitcoin: {}, ethereum: account, requireReady() {}, feeToken: () => usdt, submission })
    return { operations: create(), create, calls, records, settings, account, userOperationHash, transactionHash }
}


test('Property transfers use separate asset and USDT balances, pass the approved cap and retain both receipt hashes', async () => {
    const app = fixture()
    app.settings.usdt = 9n
    await assert.rejects(app.operations.ethereum.transfer({ token: property, recipient: destination, amount: 100n }, 10n), /Saldo USDT insufficiente/)
    assert.equal(app.calls.length, 0)
    app.settings.usdt = 100n
    const result = await app.operations.ethereum.transfer({ token: property, recipient: destination, amount: 100n }, 10n)
    assert.equal(result.userOperationHash, app.userOperationHash)
    assert.deepEqual(app.calls[0].config, { transferMaxFee: 10n, isSponsored: false, useNativeCoins: false })
    await assert.rejects(app.create().ethereum.transfer({ token: usdt, recipient: destination, amount: 1n }, 10n), /in verifica/)
    const receipt = await app.operations.ethereum.getTransaction(app.userOperationHash)
    assert.equal(receipt.transactionHash, app.transactionHash)
    assert.equal(receipt.fee, undefined)
    assert.equal(receipt.success, true)
    app.settings.usdt = 10n
    await assert.rejects(app.operations.ethereum.transfer({ token: usdt, recipient: destination, amount: 1n }, 10n), /Saldo USDT insufficiente/)
})


test('contract calls enforce transactionMaxFee, reject signed operations and clear nonce only on an explicit UserOperation result', async () => {
    const app = fixture()
    await assert.rejects(app.operations.ethereum.sendTransaction({ sender: destination, signature: '0x' }, 10n), /non firmate/)
    await app.operations.ethereum.sendTransaction({ to: property, data: '0x1234', value: 0n }, 10n)
    assert.deepEqual(app.calls[0].config, { transactionMaxFee: 10n, isSponsored: false, useNativeCoins: false })
    app.settings.success = false
    assert.equal((await app.operations.ethereum.getTransaction(app.userOperationHash)).success, false)
    await app.operations.ethereum.sendTransaction({ to: property, data: '0x1234' }, 10n)
})


test('contract batches recheck the caller session after the final asynchronous balance read, before signing', async () => {

    const app = fixture()
    let current = true
    app.account.getTokenBalance = async () => { current = false; return 100n }
    await assert.rejects(app.operations.ethereum.sendTransaction([
        { to: property, data: '0x1234', value: 0n }, { to: destination, data: '0x5678', value: 0n }
    ], 10n, () => { if (!current) throw new Error('Wallet changed') }), /Wallet changed/)
    assert.equal(app.calls.length, 0)
    assert.equal(app.records.size, 0)
})


test('operation receipts retain their own logs for decoding a conversion inside a bundled transaction', async () => {

    const app = fixture()
    const logs = [{ address: destination, topics: [], data: '0x' }]
    app.account.getTransaction = async () => ({ hash: app.userOperationHash, finality: 'confirmed',
        userOperationReceipt: { success: true, logs, receipt: { transactionHash: app.transactionHash } } })
    const result = await app.operations.ethereum.getTransaction(app.userOperationHash)
    assert.deepEqual(result.userOperationReceipt.logs, logs)
    assert.equal(result.transactionHash, app.transactionHash)
})


test('a broadcast timeout keeps the persistent nonce reservation after controller recreation', async () => {
    const app = fixture()
    app.settings.timeout = true
    await assert.rejects(app.operations.ethereum.transfer({ token: property, recipient: destination, amount: 1n }, 10n), /timeout/)
    await assert.rejects(app.create().ethereum.transfer({ token: property, recipient: destination, amount: 1n }, 10n), /in verifica/)
    assert.equal(app.calls.length, 1)
})


test('an unknown UserOperation stays pending across bridge error shapes and keeps the persistent reservation', async () => {
    const app = fixture()
    await app.operations.ethereum.transfer({ token: usdt, recipient: destination, amount: 1n }, 10n)
    const message = `No user operation found for '${app.userOperationHash}'.`
    const serialized = JSON.stringify({ code: 'UNKNOWN', message, error: message })
    for (const cause of [new Error(message), { code: 'UNKNOWN', message, error: message }, message, serialized, new Error(serialized)]) {
        app.settings.lookupError = cause
        assert.deepEqual(await app.operations.ethereum.getTransaction(app.userOperationHash), {
            hash: app.userOperationHash, userOperationHash: app.userOperationHash, finality: 'pending'
        })
        await assert.rejects(app.create().ethereum.transfer({ token: usdt, recipient: destination, amount: 1n }, 10n), /in verifica/)
    }
    for (const cause of [new Error('timeout'), { message: `No user operation found for '${app.transactionHash}'.` }]) {
        app.settings.lookupError = cause
        await assert.rejects(app.operations.ethereum.getTransaction(app.userOperationHash), error => error === cause)
    }
    assert.equal(app.calls.length, 1)
    app.settings.lookupError = undefined
    assert.equal((await app.operations.ethereum.getTransaction(app.userOperationHash)).transactionHash, app.transactionHash)
    await app.create().ethereum.transfer({ token: usdt, recipient: destination, amount: 1n }, 10n)
})
