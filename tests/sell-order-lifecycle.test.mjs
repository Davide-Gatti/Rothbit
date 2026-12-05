import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { createFiatOperations } = await loadTypescript(new URL('../runtime/fiatOperations.ts', import.meta.url))
const amounts = await loadTypescript(new URL('../frontend/sellAmount.ts', import.meta.url))
const source = await readFile(new URL('../frontend/EuroSellFlow.tsx', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React }
})
const quote = { asset: 'btc', identity: 'wallet-one', cryptoAmount: '100000', externalTransactionId: 'session-one' }


function operations(status) {

    const journal = new Map([
        ['sale:wallet-one', JSON.stringify({ quote, transactionId: 'order-one' })],
        [JSON.stringify(['wallet-one', 'order-one']), 'deposit-hash']
    ])
    const proxy = { async getSellTransactionDetail() { return { status } } }
    const build = () => createFiatOperations({ bitcoin: proxy, ethereum: proxy, deposits: journal,
        identity: () => 'wallet-one', requireReady() {} })
    return { journal, build }
}


for (const status of ['completed', 'failed']) test(status + ' sales stop restoring without removing duplicate deposit protection', async () => {

    const app = operations(status)
    await app.build().getSellTransactionDetail(quote, 'order-one')
    assert.equal(app.build().getSavedSale(), null)
    assert.equal(app.journal.get(JSON.stringify(['wallet-one', 'order-one'])), 'deposit-hash')
})


test('pending and unverified orders remain restorable', async () => {

    for (const status of ['in_progress', 'unknown']) {
        const app = operations(status)
        await app.build().getSellTransactionDetail(quote, 'order-one').catch(() => {})
        assert.equal(app.build().getSavedSale().transactionId, 'order-one')
    }
})


test('a terminal response for an older order does not clear a newer saved sale', async () => {

    const app = operations('completed')
    app.journal.set('sale:wallet-one', JSON.stringify({ quote: { ...quote, externalTransactionId: 'session-two' }, transactionId: 'order-two' }))
    await app.build().getSellTransactionDetail(quote, 'order-one')
    assert.equal(app.build().getSavedSale().transactionId, 'order-two')
})


function flow(status) {

    const slots = [], timers = new Map(), quotes = []
    let cursor = 0, dirty = false, effects = [], tree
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
    const wallet = { walletStatus: 'UNLOCKED', activeWalletId: 'wallet-one', network: 'testnet',
        bitcoinAccount: { account: {} }, ethereumAccount: {},
        fiat: {
            getSavedSale: () => ({ quote, transactionId: 'order-one' }),
            getSellTransactionDetail: async () => { if (status === 'offline') throw new Error('offline'); return { status } },
            quoteSell: async request => { quotes.push(request); return { ...request, expiresAt: new Date(Date.now() + 60000).toISOString() } }
        }
    }
    const dependencies = { './useResponsiveStyles': { useResponsiveStyles: styles => styles },
        react: { default: hooks, ...hooks },
        'react-native': { AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
            Keyboard: { dismiss() {} }, Pressable: 'Button', Text: 'Text', TextInput: 'Input', View: 'View' },
        'expo-linear-gradient': { LinearGradient: 'Gradient' }, 'expo-crypto': { randomUUID: () => 'session-new' },
        '../runtime/useRothbitWallet': { useRothbitWallet: () => wallet },
        './WalletOnboarding': { useWalletOnboarding: () => ({ openWalletSetup() {} }) },
        './buyAvailability': { buyAssetLabel: () => '', observeBuyAvailability: (ready, request, publish) => {
            publish({ status: 'ready', value: { assets: { btc: { decimals: 8, metadata: { metadata: {} } } } } }); return () => {}
        } },
        './automaticBalance': { observeAutomaticBalance: (request, publish) => { publish({ status: 'ready', value: 500000n }); return () => {} } },
        './sellAmount': amounts, './buyQuote': { buyErrorMessage: cause => cause.message },
        './BuyQuoteCard': { BuyQuoteCard: 'Quote' }, './MoonpaySellCheckout': { MoonpaySellCheckout: 'Checkout' }
    }
    const module = { exports: {} }
    new Function('require', 'exports', 'setTimeout', 'clearTimeout', outputText)(name => dependencies[name] ?? {}, module.exports,
        callback => { const id = {}; timers.set(id, callback); return id }, id => timers.delete(id))
    const props = { asset: 'btc', onAvailability() {}, renderFrame: (content, action) => [content, action] }
    const nodes = (node = tree) => Array.isArray(node) ? node.flatMap(item => nodes(item))
        : node && typeof node === 'object' ? [node, ...nodes(node.props.children)] : []
    const text = node => Array.isArray(node) ? node.map(text).join('')
        : node && typeof node === 'object' ? text(node.props.children) : String(node ?? '')
    const render = () => {
        let count = 0
        do {
            assert.ok(count++ < 20)
            dirty = false; cursor = 0; effects = []
            tree = module.exports.EuroSellFlow(props)
            effects.forEach(effect => effect())
        } while (dirty)
    }
    const settle = async () => { for (let i = 0; i < 12; i++) { await Promise.resolve(); render() } }
    render()
    return { quotes, nodes, settle, get text() { return text(tree) },
        async press(label) {
            const button = nodes().find(node => node.type === 'Button' && text(node) === label)
            assert.ok(button, label)
            assert.equal(button.props.disabled, false)
            button.props.onPress()
            await settle()
        },
        async amount(value) { nodes().find(node => node.type === 'Input').props.onChangeText(value); await settle() }
    }
}


for (const status of ['completed', 'failed']) test(status + ' restored order can start a new sale with a fresh quote', async () => {

    const app = flow(status)
    await app.settle()
    assert.match(app.text, /Nuova vendita/)
    await app.press('Nuova vendita')
    assert.doesNotMatch(app.text, /Ordine MoonPay|Vendita completata|Vendita fallita/)
    assert.equal(app.nodes().some(node => node.type === 'Quote'), false)
    await app.amount('0,002')
    await app.press('Mostra preventivo')
    assert.deepEqual(app.quotes, [{ asset: 'btc', cryptoAmount: '200000', externalTransactionId: 'session-new' }])
    assert.match(app.text, /Continua su MoonPay/)
})


for (const status of ['in_progress', 'offline']) test(status + ' order does not offer terminal reset', async () => {

    const app = flow(status)
    await app.settle()
    assert.doesNotMatch(app.text, /Nuova vendita|Mostra preventivo/)
    assert.match(app.text, /Ordine MoonPay: order-one/)
})
