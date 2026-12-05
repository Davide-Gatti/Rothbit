import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'


const source = await readFile(new URL('../frontend/useSendTransaction.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText


function fixture() {

    const slots = [], timers = new Map(), records = new Map(), calls = []
    let cursor = 0, dirty = false, effects = [], tree, listener, pending, fail = false, confirmed = false
    const hooks = {
        useState(initial) {
            const index = cursor++
            slots[index] ??= { value: typeof initial === 'function' ? initial() : initial }
            return [slots[index].value, value => {
                const next = typeof value === 'function' ? value(slots[index].value) : value
                if (next !== slots[index].value) { slots[index].value = next; dirty = true }
            }]
        },
        useRef(initial) { const index = cursor++; slots[index] ??= { current: initial }; return slots[index] },
        useEffect(effect, deps) {
            const index = cursor++, previous = slots[index]
            if (!previous || deps.some((value, i) => value !== previous.deps[i])) effects.push(() => {
                previous?.cleanup?.()
                slots[index] = { deps, cleanup: effect() }
            })
        }
    }
    const wallet = { walletStatus: 'UNLOCKED', activeWalletId: 'one',
        bitcoinAccount: { account: {}, address: 'btc-owner' }, ethereumAccount: { account: {}, address: 'ethereum-owner' },
        bitcoin: {}, ethereum: { getPropertyFeeAccount: async () => ({ address: 'native-owner', balance: 10000000n }) } }
    const props = { asset: 'bitcoin', network: 'blockchain', visible: true }
    const configuration = { network: 'mainnet', walletConfig: {} }
    const dependencies = {
        react: hooks,
        'react-native': { AppState: { currentState: 'active', addEventListener: (_, next) => { listener = next; return { remove() {} } } } },
        '../runtime/useRothbitWallet': { useRothbitWallet: () => wallet },
        '../runtime/RothbitWdkProvider': { useWalletConfiguration: () => configuration },
        '../runtime/walletConfig': {}, '../runtime/propertyPortfolio': {}, '../runtime/sendTransactionJournal': {},
        '../runtime/sendTransaction': { createSendTransaction: ({ session }) => ({
            saved: id => records.get(id ?? session().identity) ?? null,
            async prepareBitcoin(recipient, amount) { return { fee: 125n } },
            async prepareProperty(recipient, amount) {
                return { transfer: { token: session().property?.address ?? 'property-one', recipient: 'native-owner', amount: 1000000n },
                    fee: 3500000n, maxFee: 4000000n, feeBalance: 10000000n, feeAddress: 'native-owner' }
            },
            async submit(input) {
                calls.push(input)
                const id = session().identity
                await new Promise(resolve => { pending = resolve })
                if (fail) throw new Error('Saldo insufficiente: considera anche le commissioni')
                const record = { status: 'pending', hash: 'tx-one', recipient: input.recipient, amount: '100000', fee: '100' }
                records.set(id, record)
                return record
            },
            async refresh() {
                const id = session().identity, record = records.get(id)
                if (confirmed) { const result = { ...record, status: 'confirmed' }; records.set(id, result); return result }
                return record
            },
            reset() { records.delete(session().identity) }
        }) }
    }
    const module = {}
    new Function('require', 'exports', 'setTimeout', 'clearTimeout', js)(name => dependencies[name], module,
        (fn, delay) => { const id = {}; timers.set(id, { fn, delay }); return id }, id => timers.delete(id))
    const render = () => {
        let count = 0
        do {
            assert.ok(count++ < 20)
            dirty = false; cursor = 0; effects = []
            tree = module.useSendTransaction(props)
            effects.forEach(effect => effect())
        } while (dirty)
    }
    const settle = async () => { for (let i = 0; i < 10; i++) { await Promise.resolve(); render() } }
    render()
    return { props, wallet, configuration, records, calls, render, settle, get tree() { return tree },
        release() { pending() }, fail() { fail = true }, confirm() { confirmed = true },
        background() { listener('background'); render() },
        async poll() { const [id, timer] = [...timers.entries()].sort((a, b) => a[1].delay - b[1].delay)[0]; timers.delete(id); timer.fn(); await settle() }
    }
}


test('the send UI blocks duplicate taps, displays broadcast state and exposes confirmation after polling', async () => {

    const app = fixture()
    assert.equal(app.tree.ready, true)
    const first = app.tree.send({ recipient: 'destination', amount: '0,001' })
    await app.tree.send({ recipient: 'destination', amount: '0,001' })
    app.render()
    assert.equal(app.calls.length, 1)
    assert.equal(app.tree.busy, true)
    app.release(); await first; await app.settle()
    assert.equal(app.tree.record.status, 'pending')
    assert.equal(app.tree.message, 'Transazione inviata. In attesa di conferma.')
    app.confirm(); await app.poll()
    assert.equal(app.tree.record.status, 'confirmed')
    assert.equal(app.tree.message, 'Transazione confermata.')
    assert.equal(app.tree.reset(), true)
    app.render()
    assert.equal(app.tree.record, null)
})


test('reopening the send screen restores the recorded transaction rather than sending again', async () => {

    const app = fixture()
    const first = app.tree.send({ recipient: 'destination', amount: '0,001' })
    app.release(); await first; await app.settle()
    app.props.visible = false; app.render()
    assert.equal(app.tree.ready, false)
    app.props.visible = true; await app.settle()
    assert.equal(app.tree.record.hash, 'tx-one')
    assert.equal(app.calls.length, 1)
})


test('unsupported assets, locked wallets and background sessions cannot invoke the sender', async () => {

    for (const [asset, network] of [['real-estate', 'ethereum'], ['xaut', 'ethereum'], ['bitcoin', 'lightning'], ['usdt', 'rgb']]) {
        const app = fixture()
        app.props.asset = asset; app.props.network = network; app.render()
        assert.equal(app.tree.ready, false)
        await app.tree.send({ recipient: 'destination', amount: '1' })
        assert.equal(app.calls.length, 0)
    }
    const app = fixture()
    app.wallet.walletStatus = 'LOCKED'; app.render()
    assert.equal(app.tree.ready, false)
    await app.tree.send({ recipient: 'destination', amount: '1' })
    app.wallet.walletStatus = 'UNLOCKED'; app.render(); app.background()
    assert.equal(app.tree.ready, false)
    await app.tree.send({ recipient: 'destination', amount: '1' })
    assert.equal(app.calls.length, 0)
})


test('preflight errors are displayed without claiming a transaction was sent', async () => {

    const app = fixture()
    app.fail()
    const first = app.tree.send({ recipient: 'destination', amount: '0,001' })
    app.release(); await first; await app.settle()
    assert.equal(app.tree.error, 'Saldo insufficiente: considera anche le commissioni')
    assert.equal(app.tree.message, '')
    assert.equal(app.tree.record, null)
    assert.equal(app.tree.busy, false)
})


test('Bitcoin previews its fee and clears it when the amount, destination or active session changes', async () => {
    const app = fixture()
    Object.assign(app.props, { recipient: 'bitcoin-destination', amount: '0,001' })
    await app.settle()
    await app.poll()
    assert.equal(app.tree.bitcoinPreview.fee, 125n)
    assert.equal(app.tree.propertyPreview, null)
    assert.equal(app.calls.length, 0)
    app.props.amount = '0,002'; app.render()
    assert.equal(app.tree.bitcoinPreview, null)
    await app.poll()
    assert.equal(app.tree.bitcoinPreview.fee, 125n)
    app.props.recipient = ''; app.render()
    assert.equal(app.tree.bitcoinPreview, null)
    app.props.recipient = 'another-destination'; app.render()
    await app.poll()
    assert.equal(app.tree.bitcoinPreview.fee, 125n)
    app.background()
    assert.equal(app.tree.bitcoinPreview, null)
})


test('the Property UI prepares a direct transfer with a visible USDT fee cap and passes the approved cap to the controller', async () => {
    const app = fixture()
    app.configuration.network = 'testnet'
    Object.assign(app.props, { asset: 'real-estate', network: 'ethereum', propertyReady: true, recipient: 'recipient', amount: '100',
        property: { address: 'property-one', tokenBalance: 1000000n, propertyValue: 300000000000n, valueEuro: { numerator: 100n, denominator: 1n } } })
    await app.settle()
    assert.equal(app.tree.ready, true)
    assert.equal(app.tree.propertyFeeAccount, null)
    await app.poll()
    assert.equal(app.tree.propertyPreview.maxFee, 4000000n)
    const sending = app.tree.send({ recipient: 'recipient', amount: '100' })
    assert.deepEqual(app.calls[0].propertyQuote, { maxFee: 4000000n, token: 'property-one' })
    app.release(); await sending; await app.settle()
    app.props.property = { ...app.props.property, address: 'property-two' }; app.render()
    assert.equal(app.tree.record, null)
    assert.equal(app.tree.propertyPreview, null)
})


test('sending all Property tokens keeps the receipt identity when the empty holding disappears', async () => {
    const app = fixture()
    app.configuration.network = 'testnet'
    Object.assign(app.props, { asset: 'real-estate', network: 'ethereum', propertyReady: true, propertyAddress: 'property-one',
        recipient: 'recipient', amount: '100', property: { address: 'property-one', tokenBalance: 1000000n } })
    await app.settle()
    const sending = app.tree.send({ recipient: 'recipient', amount: '100' })
    app.release(); await sending; await app.settle()
    app.props.property = undefined; await app.settle()
    assert.equal(app.tree.record.hash, 'tx-one')
    assert.equal(app.tree.ready, true)
    app.confirm(); await app.poll()
    assert.equal(app.tree.record.status, 'confirmed')
})


test('a confirmed Property send refreshes the portfolio immediately and only once', async () => {
    const app = fixture()
    let refreshes = 0
    app.configuration.network = 'testnet'
    Object.assign(app.props, { asset: 'real-estate', network: 'ethereum', propertyReady: true, propertyAddress: 'property-one',
        recipient: 'recipient', amount: '100', property: { address: 'property-one', tokenBalance: 1000000n }, onConfirmed: () => refreshes++ })
    await app.settle()
    const sending = app.tree.send({ recipient: 'recipient', amount: '100' })
    app.release(); await sending; await app.settle()
    assert.equal(refreshes, 0)
    app.confirm(); await app.poll()
    assert.equal(app.tree.record.status, 'confirmed')
    assert.equal(refreshes, 1)
    await app.settle()
    assert.equal(refreshes, 1)
})
