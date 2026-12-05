import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { loadTypescript } from './helpers/load-typescript.mjs'


const summary = await loadTypescript(new URL('../frontend/walletSummary.ts', import.meta.url))
const observer = await loadTypescript(new URL('../frontend/automaticBalance.ts', import.meta.url))
const source = await readFile(new URL('../frontend/useSwapSourceBalance.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React }
})


function balance() {

    const slots = [], timers = new Map(), reads = []
    let cursor = 0, dirty = false, effects = [], tree, btc = async () => 123456n, usdt = async () => 7654321n
    const hooks = {
        createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
        useState(initial) {
            const index = cursor++
            slots[index] ??= { value: initial }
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
    const wallet = { walletStatus: 'UNLOCKED', activeWalletId: 'wallet-one',
        bitcoinAccount: { account: {}, address: 'btc-owner' }, ethereumAccount: { account: {}, address: 'ethereum-owner' },
        bitcoin: { getBalance: () => { reads.push('btc'); return btc() } },
        ethereum: { getTokenBalance: token => { reads.push(token); return usdt() } }
    }
    const configuration = { network: 'testnet', walletConfig: {} }
    const schedule = (fn, delay) => { const id = {}; timers.set(id, { fn, delay }); return id }
    const dependencies = {
        react: { default: hooks, ...hooks },
        'react-native': { Text: 'Text', AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } },
        '../runtime/useRothbitWallet': { useRothbitWallet: () => wallet },
        '../runtime/RothbitWdkProvider': { useWalletConfiguration: () => configuration },
        '../runtime/walletConfig': { resolveSummaryUsdt: async network => ({ address: network + '-usdt' }) },
        './automaticBalance': { observeAutomaticBalance: (read, publish, gate) => observer.observeAutomaticBalance(read, publish, gate, schedule, id => timers.delete(id)) },
        './walletSummary': summary
    }
    const module = { exports: {} }
    new Function('require', 'exports', outputText)(name => dependencies[name], module.exports)
    const props = { asset: 'bitcoin', network: 'blockchain', visible: true, style: {} }
    const render = () => {
        let count = 0
        do {
            assert.ok(count++ < 20)
            dirty = false; cursor = 0; effects = []
            tree = module.exports.useSwapSourceBalance(props)
            effects.forEach(effect => effect())
        } while (dirty)
    }
    const settle = async () => { for (let i = 0; i < 12; i++) { await Promise.resolve(); render() } }
    render()
    return { props, wallet, reads, render, settle,
        get text() { return tree.label }, get maximum() { return tree.maximum },
        setBtc(read) { btc = read }, setUsdt(read) { usdt = read },
        async refresh() {
            const [id, timer] = timers.entries().next().value
            timers.delete(id); timer.fn(); await settle()
        }
    }
}


test('source maximum loads the real BTC balance, displays zero and updates automatically', async () => {

    const app = balance()
    assert.equal(app.text, 'MAX: Caricamento saldo…')
    assert.equal(app.maximum, null)
    await app.settle()
    assert.equal(app.text, 'MAX: 0,00123456 BTC')
    assert.equal(app.maximum, 123456n)
    app.setBtc(async () => 0n)
    await app.refresh()
    assert.equal(app.text, 'MAX: 0 BTC')
    assert.equal(app.maximum, 0n)
})


test('a selected Property maximum is in EUR and stale valuations cannot authorize an amount', async () => {

    const app = balance()
    app.props.asset = 'real-estate'
    app.props.network = null
    app.props.property = { address: 'property', valueEuro: { numerator: 90123n, denominator: 100n } }
    app.props.propertyReady = true
    await app.settle()
    assert.equal(app.text, 'MAX: 901,23 EUR')
    assert.equal(app.maximum, 90123n)
    app.props.propertyReady = false
    await app.settle()
    assert.equal(app.text, 'MAX: 901,23 EUR · Non aggiornato')
    assert.equal(app.maximum, null)
    app.props.property = undefined
    await app.settle()
    assert.equal(app.maximum, null)
})


test('switching source loads USDT on the configured Ethereum network', async () => {

    const app = balance()
    await app.settle()
    app.props.asset = 'usdt'; app.props.network = 'ethereum'
    await app.settle()
    assert.equal(app.text, 'MAX: 7,654321 USDT')
    assert.equal(app.reads.at(-1), 'testnet-usdt')
})


test('late results from a previous source or wallet never appear in the new source', async () => {

    const app = balance()
    await app.settle()
    let resolve
    app.setBtc(() => new Promise(done => { resolve = done }))
    await app.refresh()
    app.props.asset = 'usdt'; app.props.network = 'ethereum'
    app.render()
    resolve(900000000n)
    await app.settle()
    assert.doesNotMatch(app.text, /9 BTC/)
    await app.refresh()
    assert.equal(app.text, 'MAX: 7,654321 USDT')
    app.wallet.walletStatus = 'LOCKED'
    app.render()
    assert.equal(app.text, 'MAX: Sblocca il wallet')
    assert.equal(app.maximum, null)
})


test('read errors preserve the last measured balance with an explicit stale notice', async () => {

    const app = balance()
    await app.settle()
    app.setBtc(async () => { throw new Error('offline') })
    await app.refresh()
    assert.equal(app.text, 'MAX: 0,00123456 BTC · Non aggiornato')
    assert.equal(app.maximum, null)
})


test('MAX is mounted once, in the source card, and never in the destination card', async () => {

    const screen = await readFile(new URL('../frontend/RothbitWalletScreen.tsx', import.meta.url), 'utf8')
    assert.equal((screen.match(/useSwapSourceBalance\(\{/g) ?? []).length, 1)
    assert.match(screen, /useSwapSourceBalance\(\{ asset: swapFromAsset.id, network: swapNetworkSelections.from/)
    assert.equal((screen.match(/\{swapBalance.label\}/g) ?? []).length, 1)
    assert.doesNotMatch(screen, /MAX:|swapToAsset.balance|swapFromAsset.balance/)
})


test('the previous MAX component remains a valid named export during hot reload', async () => {

    const component = await readFile(new URL('../frontend/SwapSourceBalance.tsx', import.meta.url), 'utf8')
    const { outputText } = ts.transpileModule(component, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React }
    })
    const dependencies = {
        react: { __esModule: true, default: { createElement: (type, props, ...children) => ({ type, props, children }) } },
        'react-native': { Text: 'Text' },
        './useSwapSourceBalance': { useSwapSourceBalance: () => ({ label: 'MAX: 1 USDT' }) }
    }
    const module = { exports: {} }
    new Function('require', 'exports', outputText)(name => dependencies[name], module.exports)
    assert.equal(typeof module.exports.SwapSourceBalance, 'function')
    const tree = module.exports.SwapSourceBalance({ asset: 'usdt', network: 'ethereum', visible: true, style: {} })
    assert.equal(tree.type, 'Text')
    assert.deepEqual(tree.children, ['MAX: 1 USDT'])
})



test('a selected fund has the same EUR MAX behavior as a Property, including stale and locked states', async () => {

    const app = balance()
    app.props.asset = 'real-estate'; app.props.network = null; app.props.realEstateMode = 'funds'
    app.props.fund = { address: 'tag', pool: 'pool', valueEuro: { numerator: 90123n, denominator: 100n } }
    app.props.propertyReady = true
    await app.settle()
    assert.equal(app.text, 'MAX: 901,23 EUR')
    assert.equal(app.maximum, 90123n)
    app.props.propertyReady = false
    await app.settle()
    assert.equal(app.text, 'MAX: 901,23 EUR · Non aggiornato')
    assert.equal(app.maximum, null)
    app.props.fund = undefined; await app.settle()
    assert.equal(app.text, 'MAX: Seleziona un fondo posseduto')
    app.wallet.walletStatus = 'LOCKED'; await app.settle()
    assert.equal(app.text, 'MAX: Sblocca il wallet')
    assert.equal(app.maximum, null)
})
