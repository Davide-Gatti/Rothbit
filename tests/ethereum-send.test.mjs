import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { createSendTransaction } = await loadTypescript(new URL('../runtime/sendTransaction.ts', import.meta.url))
const owner = '0x1111111111111111111111111111111111111111'
const usdt = '0x2222222222222222222222222222222222222222'
const property = '0x3333333333333333333333333333333333333333'
const recipient = '0x4444444444444444444444444444444444444444'


function fixture(asset = 'real-estate') {
    const records = new Map(), calls = []
    const settings = { fee: 10n, usdt: 10000n, property: 1000n, timeout: false, success: true }
    const holding = { address: property, code: ' ITA03a ', tokenBalance: 1000n, tokenSupply: 1000n,
        propertyValue: 100000000n, valueEuro: { numerator: 100n, denominator: 1n } }
    const initial = { identity: 'ethereum-v1:11155111:' + owner + ':' + asset, ready: true, asset, network: 'ethereum', walletNetwork: 'testnet',
        configuration: {}, property: holding, bitcoin: {}, ethereum: {
            getTokenBalance: async token => token === usdt ? settings.usdt : settings.property,
            quoteTransfer: async transfer => { calls.push(['quote', transfer]); return { fee: settings.fee } },
            transfer: async (transfer, maximum) => { calls.push(['transfer', transfer, maximum]); if (settings.timeout) throw new Error('timeout'); return { hash: 'operation-hash', userOperationHash: 'operation-hash', fee: settings.fee } },
            getTransaction: async hash => ({ hash, userOperationHash: hash, transactionHash: 'transaction-hash', finality: 'confirmed', success: settings.success })
        } }
    const create = () => createSendTransaction({ session: () => initial, journal: records,
        resolveToken: async () => ({ address: usdt, decimals: 6 }), resolveProperty: async () => [{ address: property,
            tag: holding.code, balance: settings.property, supply: 1000n, value: holding.propertyValue, decimals: 6, block: 777 }] })
    return { controller: create(), create, initial, settings, records, calls }
}


test('Property sends directly from the smart account with the displayed USDT maximum and separate receipt hashes', async () => {
    const app = fixture()
    const quote = await app.controller.prepareProperty(recipient, '10')
    assert.equal(quote.transfer.amount, 100n)
    assert.equal(quote.maxFee, quote.fee)
    assert.equal(quote.transfer.recipient, recipient)
    assert.equal(quote.transfer.recover, undefined)
    const sent = await app.controller.submit({ recipient, amount: '10', propertyQuote: { token: property, maxFee: quote.maxFee } })
    assert.equal(sent.kind, 'property')
    assert.equal(sent.feeUnit, 'USDT')
    assert.equal(sent.userOperationHash, 'operation-hash')
    const confirmed = await app.controller.refresh()
    assert.equal(confirmed.status, 'confirmed')
    assert.equal(confirmed.transactionHash, 'transaction-hash')
    assert.equal(confirmed.userOperationHash, 'operation-hash')
})


test('missing approvals, changed amounts, fee increases and insufficient fee balance do not broadcast', async () => {
    const app = fixture()
    await assert.rejects(app.controller.submit({ recipient, amount: '10' }), /preventivo/)
    const quote = await app.controller.prepareProperty(recipient, '10')
    const approval = { token: property, maxFee: quote.maxFee }
    await assert.rejects(app.controller.submit({ recipient, amount: '20', propertyQuote: approval }), /preventivo/)
    app.settings.fee = 11n
    await assert.rejects(app.controller.submit({ recipient, amount: '10', propertyQuote: approval }), /stima/)
    app.settings.fee = 10n
    await app.controller.prepareProperty(recipient, '10')
    app.settings.usdt = 9n
    await assert.rejects(app.controller.submit({ recipient, amount: '10', propertyQuote: approval }), /Saldo USDT insufficiente/)
    assert.equal(app.calls.filter(call => call[0] === 'transfer').length, 0)
})


test('USDT transfers require an approved quote and balance for amount plus fee; timeout journals survive restart', async () => {
    const app = fixture('usdt')
    const quote = await app.controller.prepareUsdt(recipient, '0.001')
    app.settings.usdt = 1000n
    await assert.rejects(app.controller.submit({ recipient, amount: '0.001', approvedFee: quote.maxFee }), /Saldo insufficiente/)
    app.settings.usdt = 1010n
    app.settings.timeout = true
    await assert.rejects(app.controller.submit({ recipient, amount: '0.001', approvedFee: quote.maxFee }), /timeout/)
    const restarted = app.create()
    assert.equal(restarted.saved().status, 'uncertain')
    await assert.rejects(restarted.submit({ recipient, amount: '0.001', approvedFee: quote.maxFee }), /già registrato/)
    assert.equal(app.calls.filter(call => call[0] === 'transfer').length, 1)
})
