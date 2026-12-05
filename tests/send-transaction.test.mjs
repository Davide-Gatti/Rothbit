import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { loadTypescript } from './helpers/load-typescript.mjs'


async function moduleUrl(path, dependencies = {}) {

    const source = await readFile(new URL(path, import.meta.url), 'utf8')
    const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
        .replace(/(['"])([^'"]+)\1/g, (match, quote, name) => name in dependencies ? JSON.stringify(dependencies[name]) : match)
    return 'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
}
const tronUrl = await moduleUrl('../frontend/ethereumAddress.ts', { ethers: import.meta.resolve('ethers') })
const availabilityUrl = await moduleUrl('../frontend/sendAvailability.ts', {
    'bitcoinjs-lib/src/address': import.meta.resolve('bitcoinjs-lib/src/address'), './ethereumAddress': tronUrl
})
const { createSendTransaction } = await loadTypescript(new URL('../runtime/sendTransaction.ts', import.meta.url), {
    '../frontend/sendAvailability': availabilityUrl, '../frontend/ethereumAddress': tronUrl,
    '../frontend/sellAmount': await moduleUrl('../frontend/sellAmount.ts')
})
const { createWalletOperations } = await loadTypescript(new URL('../runtime/walletOperations.ts', import.meta.url))
const btcAddress = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa'
const ethereumAddress = '0x9b860574471a8d0911fd88ed63cf94f6dcc8836f'
const tokenAddress = '0xfb2e4998929bc2df4bf6a158d887c5040987f3d7'


function fixture(asset = 'bitcoin', network = asset === 'bitcoin' ? 'blockchain' : 'ethereum', records = new Map()) {

    const calls = []
    const settings = { balance: 1000000n, fee: 100n, status: 'pending', success: undefined, sendError: null,
        onQuote: () => {}, onBalance: () => {}, onSend: () => {} }
    const quote = async name => { calls.push([name]); await settings.onQuote(); return { fee: settings.fee.toString(), activationFee: '30' } }
    const balance = async name => { calls.push([name]); await settings.onBalance(); return settings.balance.toString() }
    const send = async (name, options, config) => {
        calls.push([name, options, config]); await settings.onSend()
        if (settings.sendError) throw settings.sendError
        return { hash: asset + '-id', fee: settings.fee.toString(), activationFee: '30' }
    }
    const status = async hash => {
        calls.push(['status', hash])
        return { hash, finality: settings.status, success: settings.success, userOperationReceipt: { success: settings.success, receipt: { transactionHash: '0x' + 'b'.repeat(64) } } }
    }
    const operations = createWalletOperations({ walletManager: {}, requireReady() {},
        bitcoin: { quoteSendTransaction: () => quote('bitcoin.quote'), getBalance: () => balance('bitcoin.balance'),
            sendTransaction: options => send('bitcoin.send', options), getTransaction: status },
        ethereum: { quoteTransfer: () => quote('ethereum.quote'), getTokenBalance: token => balance('ethereum.balance:' + token),
            transfer: (options, config) => send('ethereum.transfer', options, config), getTransaction: status }
    })
    const session = { identity: 'wallet-one:' + asset, ready: true, asset, network, walletNetwork: 'mainnet', ...operations }
    const journal = { get: key => records.get(key), set: (key, value) => { records.set(key, value) } }
    const create = () => createSendTransaction({ session: () => session, journal, resolveToken: async () => {
        calls.push(['resolve.token']); return { address: tokenAddress, decimals: 6 }
    } })
    const controller = create()
    const submit = controller.submit.bind(controller)
    controller.submit = async input => {
        if (session.asset === 'usdt') await controller.prepareUsdt(input.recipient, input.amount)
        return submit({ ...input, approvedFee: settings.fee })
    }
    return { controller, create, calls, settings, session, records,
        input: { approvedFee: settings.fee, recipient: '  ' + (asset === 'bitcoin' ? btcAddress : ethereumAddress) + ' ', amount: '0,001' } }
}


test('the real WDK BTC operation receives exact satoshis after fresh balance and fee checks', async () => {

    const app = fixture()
    const result = await app.controller.submit(app.input)
    assert.equal(result.status, 'pending')
    assert.equal(result.hash, 'bitcoin-id')
    assert.equal(result.amount, '100000')
    assert.deepEqual(app.calls.map(call => call[0]), ['bitcoin.quote', 'bitcoin.balance', 'bitcoin.send'])
    assert.deepEqual(app.calls.at(-1)[1], { to: btcAddress, value: 100000n, feeRate: undefined, confirmationTarget: undefined })
    assert.equal(app.controller.saved().hash, 'bitcoin-id')
})


test('Bitcoin previews use exact satoshis and never broadcast or reserve an operation', async () => {
    const app = fixture()
    const quote = await app.controller.prepareBitcoin(app.input.recipient, app.input.amount)
    assert.equal(quote.fee, app.settings.fee)
    assert.deepEqual(app.calls.map(call => call[0]), ['bitcoin.quote'])
    assert.equal(app.controller.saved(), null)
    await assert.rejects(app.controller.prepareBitcoin(ethereumAddress, app.input.amount), /Destinatario Bitcoin non valido/)
    await assert.rejects(app.controller.prepareBitcoin(app.input.recipient, '0,000000001'), /Inserisci un importo valido/)
    app.settings.fee = -1n
    await assert.rejects(app.controller.prepareBitcoin(app.input.recipient, app.input.amount), /Commissione Bitcoin non valida/)
})


test('USDT uses the verified token, six decimals and a per-operation Ethereum fee cap', async () => {

    const app = fixture('usdt')
    app.input.amount = '0,9'
    app.settings.balance = 900100n
    const result = await app.controller.submit(app.input)
    assert.equal(result.hash, 'usdt-id')
    assert.deepEqual(app.calls.map(call => call[0]), ['resolve.token', 'ethereum.quote', 'ethereum.balance:' + tokenAddress, 'resolve.token', 'ethereum.quote', 'ethereum.balance:' + tokenAddress, 'ethereum.transfer'])
    assert.deepEqual(app.calls.at(-1).slice(1), [
        { token: tokenAddress, recipient: ethereumAddress, amount: 900000n }, { transferMaxFee: 100n, isSponsored: false, useNativeCoins: false }
    ])
})


test('invalid addresses, wrong networks, unsupported routes and mocks never broadcast', async () => {

    for (const [asset, network, address] of [['bitcoin', 'blockchain', ethereumAddress], ['usdt', 'ethereum', btcAddress],
        ['bitcoin', 'lightning', btcAddress], ['usdt', 'rgb', ethereumAddress], ['xaut', 'ethereum', ethereumAddress],
        ['real-estate', 'ethereum', ethereumAddress]]) {
        const app = fixture(asset, network)
        await assert.rejects(app.controller.submit({ ...app.input, recipient: address }))
        assert.equal(app.calls.length, 0)
        assert.equal(app.controller.saved(), null)
    }
    const app = fixture()
    app.session.walletNetwork = 'testnet'
    await assert.rejects(app.controller.submit(app.input), /Indirizzo/)
    app.input.recipient = 'mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn'
    assert.equal((await app.controller.submit(app.input)).status, 'pending')
})


test('amounts, precision and fees are checked before any broadcast', async () => {

    for (const asset of ['bitcoin', 'usdt']) {
        for (const amount of ['', '0', '-1', '1e-3', 'abc', asset === 'bitcoin' ? '0,000000001' : '0,0000001']) {
            const app = fixture(asset)
            await assert.rejects(app.controller.submit({ ...app.input, amount }), /importo valido/)
            assert.equal(app.calls.length, 0)
        }
        const app = fixture(asset)
        app.input.amount = '1'
        app.settings.balance = asset === 'bitcoin' ? 100000000n : 1000000n
        await assert.rejects(app.controller.submit(app.input), /anche le commissioni/)
        assert.equal(app.calls.some(call => call[0].endsWith('.send') || call[0].endsWith('.transfer')), false)
        assert.equal(app.controller.saved(), null)
        app.settings.balance += 100n
        assert.equal((await app.controller.submit(app.input)).status, 'pending')
    }
})


test('a locked wallet, changed session or configuration cancels preparation before broadcast', async () => {

    for (const phase of ['onQuote', 'onBalance']) {
        for (const change of [session => { session.ready = false }, session => { session.identity = 'other-wallet' },
            session => { session.configuration = {} }]) {
            const app = fixture()
            app.settings[phase] = () => change(app.session)
            await assert.rejects(app.controller.submit(app.input), /annullato/)
            assert.equal(app.calls.some(call => call[0] === 'bitcoin.send'), false)
        }
    }
})


test('double taps and reopened screens cannot duplicate a pending or ambiguous broadcast', async () => {

    const app = fixture()
    let release
    app.settings.onSend = () => new Promise(resolve => { release = resolve })
    const first = app.controller.submit(app.input)
    await assert.rejects(app.controller.submit(app.input), /già in corso/)
    while (!release) await Promise.resolve()
    assert.equal(app.controller.saved().status, 'submitting')
    release()
    await first
    await assert.rejects(app.create().submit(app.input), /già registrato/)
    assert.throws(() => app.controller.reset(), /ancora in verifica/)
    assert.equal(app.calls.filter(call => call[0] === 'bitcoin.send').length, 1)

    const ambiguous = fixture('usdt')
    ambiguous.settings.sendError = new Error('Timeout dopo la trasmissione')
    await assert.rejects(ambiguous.controller.submit(ambiguous.input), /Timeout/)
    assert.equal(ambiguous.controller.saved().status, 'uncertain')
    await assert.rejects(ambiguous.create().submit(ambiguous.input), /già registrato/)
    assert.throws(() => ambiguous.controller.reset(), /ancora in verifica/)
})


test('broadcast is separate from confirmation and resumed polling only reads transaction status', async () => {

    for (const asset of ['bitcoin', 'usdt']) {
        const app = fixture(asset)
        await app.controller.submit(app.input)
        const resumed = app.create()
        assert.equal((await resumed.refresh()).status, 'pending')
        app.settings.status = 'confirmed'
        assert.equal((await resumed.refresh()).status, asset === 'bitcoin' ? 'confirmed' : 'pending')
        app.settings.success = true
        assert.equal((await resumed.refresh()).status, 'confirmed')
        resumed.reset()
        assert.equal(resumed.saved(), null)
        assert.equal(app.calls.filter(call => call[0] === (asset === 'bitcoin' ? 'bitcoin.send' : 'ethereum.transfer')).length, 1)
    }
    for (const [status, success] of [['dropped', undefined], ['final', false]]) {
        const app = fixture('usdt')
        await app.controller.submit(app.input)
        app.settings.status = status; app.settings.success = success
        assert.equal((await app.controller.refresh()).status, 'failed')
        app.controller.reset()
    }
})


function propertyFixture() {

    const records = new Map(), calls = []
    const snapshot = { address: tokenAddress, tag: 'ITA03A', balance: 21000000000000n,
        supply: 21000000000000n, value: 300000000000n, decimals: 6, block: 1 }
    const selected = { address: tokenAddress, code: 'ITA03A', tokenBalance: snapshot.balance,
        tokenSupply: snapshot.supply, propertyValue: snapshot.value, valueEuro: { numerator: 300000n, denominator: 1n } }
    const state = { native: 0n, gasfree: snapshot.balance, trx: 100000000n, fee: 3500000n, finality: 'pending', success: true, error: null }
    const session = { identity: 'property-one', ready: true, asset: 'real-estate', network: 'ethereum', walletNetwork: 'testnet', property: selected,
        ethereum: { getNativePropertyBalance: async () => state.native, getTokenBalance: async () => state.gasfree,
            getPropertyFeeAccount: async () => ({ address: ethereumAddress, balance: state.trx }),
            quotePropertyTransfer: async options => { calls.push(['quote', options]); return { fee: state.fee } },
            transferProperty: async (options, maxFee) => {
                calls.push(['transfer', options, maxFee]); if (state.error) throw state.error
                return { hash: 'c'.repeat(64), fee: state.fee }
            },
            getPropertyTransaction: async hash => ({ hash, finality: state.finality, success: state.success })
        } }
    const controller = createSendTransaction({ session: () => session, journal: { get: k => records.get(k), set: (k, v) => records.set(k, v) },
        resolveToken: async () => { throw new Error('USDT must not be used') }, resolveProperty: async () => [snapshot] })
    const input = { recipient: tokenAddress, amount: '100' }
    const submit = async () => {
        const quote = await controller.prepareProperty(input.recipient, input.amount)
        return controller.submit({ ...input, propertyQuote: { maxFee: quote.maxFee, recover: quote.transfer.recover, token: quote.transfer.token } })
    }
    return { controller, session, selected, snapshot, state, calls, input, submit }
}


