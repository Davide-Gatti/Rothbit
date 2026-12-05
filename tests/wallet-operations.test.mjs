import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { createWalletOperations } = await loadTypescript(new URL('../runtime/walletOperations.ts', import.meta.url))
const { buildWalletConfig } = await loadTypescript(new URL('../runtime/walletConfig.ts', import.meta.url))
const providerAddress = '0x8fa86ea1bfca8c040c001f726ca6077392e7b51d' // Fixture, not a service-provider setting.


function fixture() {

    const calls = []
    let locked = false
    const walletManager = {
        async generateMnemonic(words) { calls.push(['mnemonic', words]); return 'test mnemonic' },
        async restoreWallet(mnemonic, identifier) { calls.push(['restore', mnemonic, identifier]); return identifier },
        async unlock(identifier) { calls.push(['unlock', identifier]); locked = false },
        lock() { calls.push(['lock']); locked = true }
    }
    const bitcoin = {
        async getAddress() { calls.push(['bitcoin.address']); return 'tb1-test' },
        async getBalance() { return '9007199254740993123' },
        async getUtxos() { return [{ tx_hash: 'utxo', tx_pos: 0, value: 1234, height: 1 }] },
        async quoteSendTransaction(options) { calls.push(['bitcoin.quote', options]); return { fee: '1234' } },
        async sendTransaction(options) { calls.push(['bitcoin.send', options]); return { hash: 'btc-hash', fee: '1234' } },
        async getTransaction(hash) { calls.push(['bitcoin.status', hash]); return { hash, finality: 'confirmed', success: true, fee: '1234', confirmations: 1 } },
        async waitForTransaction(hash, options) { calls.push(['bitcoin.wait', hash, options]); return { hash, finality: 'final' } }
    }
    const ethereum = {
        async getAddress() { calls.push(['ethereum.address']); return providerAddress },
        async getTokenBalance(token) { calls.push(['ethereum.balance', token]); return '100000000000000000000' },
        async quoteTransfer(options) { calls.push(['ethereum.quote', options]); return { fee: '100', activationFee: '30' } },
        async transfer(options, config) { calls.push(['ethereum.transfer', options, config]); return { hash: 'gasfree-id', fee: '100', activationFee: '30' } },
        async getTransaction(hash) { calls.push(['ethereum.status', hash]); return { hash, finality: 'pending', receipt: { id: 'chain-id' } } },
        async waitForTransaction(hash, options) { calls.push(['ethereum.wait', hash, options]); return { hash, finality: 'final', success: false, userOperationReceipt: { success: false } } }
    }
    const operations = createWalletOperations({
        walletManager, bitcoin, ethereum,
        requireReady() { if (locked) throw new Error('Wallet locked') }
    })
    return { operations, calls, bitcoin, ethereum, walletManager }
}


test('creation, import, lock and unlock delegate to one WDK lifecycle', async () => {

    const { operations, calls } = fixture()
    assert.equal(await operations.createNewWallet(' primary '), 'test mnemonic')
    assert.equal(await operations.restoreWalletFromSeed(' imported words ', 'second'), 'second')
    operations.lockWallet()
    await operations.unlockWallet(' primary ')
    assert.deepEqual(calls, [
        ['mnemonic', 24], ['restore', 'test mnemonic', 'primary'],
        ['restore', 'imported words', 'second'], ['lock'], ['unlock', 'primary']
    ])
})


test('network service failure does not block local creation, recovery or unlock', async () => {

    const { walletManager, bitcoin, ethereum, calls } = fixture()
    const operations = createWalletOperations({
        walletManager, bitcoin, ethereum,
        requireReady() { throw new Error('Missing service provider') }
    })
    assert.equal(await operations.createNewWallet('wallet'), 'test mnemonic')
    assert.equal(await operations.restoreWalletFromSeed('words', 'recovered'), 'recovered')
    await operations.unlockWallet('wallet')
    await assert.rejects(operations.ethereum.getTokenBalance('token'), /Missing service provider/)
    await assert.rejects(operations.ethereum.transfer({ token: 'token', recipient: 'address', amount: 1n }), /Missing service provider/)
    assert.deepEqual(calls, [
        ['mnemonic', 24], ['restore', 'test mnemonic', 'wallet'],
        ['restore', 'words', 'recovered'], ['unlock', 'wallet']
    ])
})


test('balances and UTXO amounts preserve integer precision through HRPC', async () => {

    const { operations } = fixture()
    assert.equal(await operations.bitcoin.getBalance(), 9007199254740993123n)
    assert.equal(await operations.ethereum.getTokenBalance('token'), 100000000000000000000n)
    assert.deepEqual(await operations.bitcoin.getUtxos(), [{ tx_hash: 'utxo', tx_pos: 0, value: 1234n, height: 1 }])
})


test('BTC quote and send use only the Bitcoin proxy and amounts in satoshis', async () => {

    const { operations, calls } = fixture()
    const options = { to: ' destination ', value: 9007199254740993n, feeRate: 2n, confirmationTarget: 6 }
    assert.deepEqual(await operations.bitcoin.quoteSend(options), { fee: 1234n })
    assert.deepEqual(await operations.bitcoin.send(options), { hash: 'btc-hash', fee: 1234n })
    assert.deepEqual(calls, [
        ['bitcoin.quote', { ...options, to: 'destination' }],
        ['bitcoin.send', { ...options, to: 'destination' }]
    ])
})


test('Ethereum quote is in USDT and passes fee cap to the individual transfer', async () => {

    const { operations, calls } = fixture()
    const options = { token: ' token ', recipient: ' recipient ', amount: 1000000n }
    assert.deepEqual(await operations.ethereum.quoteTransfer(options), { fee: 100n })
    assert.deepEqual(await operations.ethereum.transfer(options, 100n), {
        hash: 'gasfree-id', userOperationHash: 'gasfree-id', fee: 100n
    })
    assert.deepEqual(calls, [
        ['ethereum.quote', { token: 'token', recipient: 'recipient', amount: 1000000n }],
        ['ethereum.transfer', { token: 'token', recipient: 'recipient', amount: 1000000n }, { transferMaxFee: 100n, isSponsored: false, useNativeCoins: false }]
    ])
})


test('amount, recipient and fee validations fail before any network call', async () => {

    const { operations, calls } = fixture()
    for (const value of [0n, -1n, 1, 1.5, '100']) {
        await assert.rejects(operations.bitcoin.send({ to: 'address', value }), /bigint positivo/)
        await assert.rejects(operations.ethereum.transfer({ token: 'token', recipient: 'address', amount: value }), /bigint positivo/)
    }
    await assert.rejects(operations.bitcoin.send({ to: ' ', value: 1n }), /to/)
    await assert.rejects(operations.bitcoin.quoteSend({ to: 'address', value: 1n, confirmationTarget: 0 }), /confirmationTarget/)
    await assert.rejects(operations.ethereum.transfer({ token: ' ', recipient: 'address', amount: 1n }), /token/)
    await assert.rejects(operations.ethereum.transfer({ token: 'token', recipient: ' ', amount: 1n }), /recipient/)
    await assert.rejects(operations.ethereum.transfer({ token: 'token', recipient: 'address', amount: 1n }, -1n), /Limite USDT/)
    assert.deepEqual(calls, [])
})


test('locked wallet rejects reads, quotes and sends without accessing either account', async () => {

    const { operations, calls } = fixture()
    operations.lockWallet()
    for (const run of [
        () => operations.bitcoin.getAddress(),
        () => operations.bitcoin.getBalance(),
        () => operations.bitcoin.getUtxos(),
        () => operations.bitcoin.quoteSend({ to: 'address', value: 1n }),
        () => operations.bitcoin.send({ to: 'address', value: 1n }),
        () => operations.ethereum.getAddress(),
        () => operations.ethereum.getTokenBalance('token'),
        () => operations.ethereum.quoteTransfer({ token: 'token', recipient: 'address', amount: 1n }),
        () => operations.ethereum.transfer({ token: 'token', recipient: 'address', amount: 1n }),
        () => operations.bitcoin.getTransaction('hash'),
        () => operations.ethereum.waitForTransaction('id')
    ]) await assert.rejects(run(), /locked/)
    assert.deepEqual(calls, [['lock']])
})


test('provider errors and invalid responses never become a zero balance or success', async () => {

    const { operations, bitcoin, ethereum } = fixture()
    const failure = new Error('Provider unavailable')
    bitcoin.getBalance = async () => { throw failure }
    await assert.rejects(operations.bitcoin.getBalance(), error => error === failure)
    ethereum.transfer = async () => { throw failure }
    await assert.rejects(operations.ethereum.transfer({ token: 'token', recipient: 'address', amount: 1n }, 100n), error => error === failure)
    bitcoin.getBalance = async () => undefined
    await assert.rejects(operations.bitcoin.getBalance(), /risposta WDK/)
    bitcoin.getBalance = async () => Number.MAX_SAFE_INTEGER + 1
    await assert.rejects(operations.bitcoin.getBalance(), /risposta WDK/)
    bitcoin.sendTransaction = async () => undefined
    await assert.rejects(operations.bitcoin.send({ to: 'address', value: 1n }), /risposta valida/)
})


test('an unavailable Ethereum account does not block Bitcoin operations', async () => {

    const { walletManager, bitcoin, ethereum } = fixture()
    const operations = createWalletOperations({
        walletManager, bitcoin, ethereum, requireConfiguration() {},
        requireReady(network) {
            if (network === 'ethereum') throw new Error('Ethereum unavailable')
        }
    })
    assert.equal(await operations.bitcoin.getBalance(), 9007199254740993123n)
    await assert.rejects(operations.ethereum.getTokenBalance('token'), /Ethereum unavailable/)
})


test('zero activation fee and a zero fee cap are preserved', async () => {

    const { operations, ethereum, calls } = fixture()
    ethereum.quoteTransfer = async () => ({ fee: '0', activationFee: '0' })
    assert.deepEqual(await operations.ethereum.quoteTransfer({ token: 'token', recipient: 'address', amount: 1n }), {
        fee: 0n
    })
    await operations.ethereum.transfer({ token: 'token', recipient: 'address', amount: 1n }, 0n)
    assert.equal(calls[0][2].transferMaxFee, 0n)
})


test('transaction status retains Ethereum identifier, receipt and actual execution outcome', async () => {

    const { operations, calls } = fixture()
    const btc = await operations.bitcoin.getTransaction(' btc-hash ')
    assert.equal(btc.finality, 'confirmed')
    assert.equal(btc.fee, 1234n)
    const gasfree = await operations.ethereum.getTransaction(' gasfree-id ')
    assert.equal(gasfree.hash, 'gasfree-id')
    assert.equal(gasfree.receipt.id, 'chain-id')
    const final = await operations.ethereum.waitForTransaction('gasfree-id', { target: 'final', timeout: 1000 })
    assert.equal(final.finality, 'final')
    assert.equal(final.success, false)
    await operations.bitcoin.waitForTransaction('btc-hash', { target: 'confirmed' })
    assert.deepEqual(calls, [
        ['bitcoin.status', 'btc-hash'], ['ethereum.status', 'gasfree-id'],
        ['ethereum.wait', 'gasfree-id', { target: 'final', timeout: 1000 }],
        ['bitcoin.wait', 'btc-hash', { target: 'confirmed' }]
    ])
})


