import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { loadTypescript } from './helpers/load-typescript.mjs'


const navigation = await loadTypescript(new URL('../frontend/moonpayCheckout.ts', import.meta.url))
const errors = await loadTypescript(new URL('../frontend/buyQuote.ts', import.meta.url))
const compile = source => ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React }
}).outputText
const sdkSource = compile(await readFile(new URL('../node_modules/@moonpay/react-native-moonpay-sdk/dist/index.js', import.meta.url), 'utf8'))
const checkoutSource = compile(await readFile(new URL('../frontend/MoonpaySellCheckout.tsx', import.meta.url), 'utf8'))
const url = 'https://sell-sandbox.moonpay.com/?apiKey=pk_test_fixture&refundWalletAddress=tb1qfixture&signature=fixture'
const request = { transactionId: 'order-one', cryptoCurrency: { code: 'btc', networkCode: 'bitcoin', contractAddress: null },
    fiatCurrency: { code: 'eur' }, cryptoCurrencyAmount: '0.0009', cryptoCurrencyAmountSmallestDenomination: '90000',
    depositWalletAddress: 'tb1qdeposit', depositWalletAddressTag: null }


function checkout() {

    const slots = [], replies = [], timers = new Map()
    let cursor = 0, dirty = false, effects = [], tree, requests = 0, closed = 0, failure, approve, reject
    const element = (type, props, ...children) => ({ type, props: { ...props, children } })
    const hooks = {
        createElement: element,
        useState(initial) {
            const index = cursor++
            slots[index] ??= { value: initial }
            return [slots[index].value, value => {
                const next = typeof value === 'function' ? value(slots[index].value) : value
                if (next !== slots[index].value) { slots[index].value = next; dirty = true }
            }]
        },
        useRef(initial) { const index = cursor++; slots[index] ??= { current: initial }; return slots[index] },
        useCallback(callback, deps) {
            const index = cursor++, previous = slots[index]
            if (!previous || deps.some((value, i) => value !== previous.deps[i])) slots[index] = { callback, deps }
            return slots[index].callback
        },
        useEffect(effect, deps) {
            const index = cursor++, previous = slots[index]
            if (!previous || deps.some((value, i) => value !== previous.deps[i])) effects.push(() => {
                previous?.cleanup?.()
                slots[index] = { deps, cleanup: effect() }
            })
        }
    }
    const native = { ActivityIndicator: 'Spinner', Modal: 'Modal', Pressable: 'Button', ScrollView: 'Scroll', Text: 'Text', View: 'View',
        StatusBar: { currentHeight: 24 }, Linking: { openURL() { throw new Error('Unexpected external navigation') } } }
    const dependencies = {
        react: { default: hooks, ...hooks }, 'react-native': native,
        'react/jsx-runtime': { jsx: (type, props) => ({ type, props }) },
        'react-native-webview': { default: 'WebView' }, './moonpayCheckout': navigation, './buyQuote': errors
    }
    const sdk = { exports: {} }
    new Function('require', 'exports', 'console', 'window', sdkSource)(name => dependencies[name], sdk.exports,
        { info() {}, warn() {}, error() {}, log() {} }, { crypto: globalThis.crypto })
    dependencies['@moonpay/react-native-moonpay-sdk'] = sdk.exports
    const module = { exports: {} }
    new Function('require', 'exports', 'setTimeout', 'clearTimeout', checkoutSource)(name => dependencies[name], module.exports,
        (callback, ms) => { const id = {}; timers.set(id, { callback, ms }); return id }, id => timers.delete(id))
    const props = { url, environment: 'sandbox', confirmation: null,
        onClose() { closed++ }, onTransaction() {},
        onDeposit(value) {
            requests++
            assert.deepEqual(value, request)
            if (failure) throw failure
            props.confirmation = element('Text', {}, 'Conferma e invia crypto')
            dirty = true
            return new Promise((resolve, rejectPromise) => { approve = resolve; reject = rejectPromise })
        }
    }
    const nodes = (node = tree) => Array.isArray(node) ? node.flatMap(item => nodes(item))
        : node && typeof node === 'object' ? [node, ...nodes(node.props.children)] : []
    const text = node => Array.isArray(node) ? node.map(text).join('')
        : node && typeof node === 'object' ? text(node.props.children) : String(node ?? '')
    const render = () => {
        let count = 0
        do {
            assert.ok(count++ < 20, 'render stabilizes')
            dirty = false; cursor = 0; effects = []
            tree = module.exports.MoonpaySellCheckout(props)
            effects.forEach(effect => effect())
        } while (dirty)
    }
    const webview = () => {
        const wrapper = nodes().find(node => typeof node.type === 'function')
        const view = wrapper.type(wrapper.props)
        view.props.ref.current = { postMessage(message) { replies.push(JSON.parse(message)) } }
        return view
    }
    const settle = async () => { for (let i = 0; i < 12; i++) { await Promise.resolve(); render() } }
    const message = async (action, payload, correlationId = action) => {
        webview().props.onMessage({ nativeEvent: { data: JSON.stringify({ appName: 'ramps', moonpaySdk: true,
            type: 'request', version: 1, correlationId, action, payload }) } })
        await settle()
    }
    render()
    return { props, replies, timers, message, settle, webview,
        get text() { return text(tree) }, get nodes() { return nodes() }, get requests() { return requests }, get closed() { return closed },
        approve() { props.confirmation = null; approve({ hash: 'deposit-hash' }) },
        reject() { props.confirmation = null; reject(new Error('Deposito annullato')) },
        fail(cause) { failure = cause },
        timeout() { for (const timer of [...timers.values()]) timer.callback(); render() }
    }
}


test('official SDK handshake and redirected sell event show a visible confirmation and await approval before replying', async () => {

    const app = checkout()
    assert.equal(app.webview().props.source.uri, url)
    await app.message('__handshake', { supportedVersions: [1], supportedAppVersions: [1] })
    assert.equal(app.replies[0].type, 'resolve')
    assert.equal(app.timers.size, 0)
    app.webview().props.onLoadStart({ nativeEvent: { url: 'https://buy.moonpay.com/v2/sell' } })
    await app.message('onInitiateDeposit', request)
    assert.equal(app.requests, 1)
    assert.match(app.text, /Conferma e invia crypto/)
    const overlay = app.nodes.find(node => node.type === 'Scroll')
    assert.equal(overlay.props.style.position, 'absolute')
    assert.equal(overlay.props.style.bottom, 0)
    assert.equal(app.replies.some(reply => reply.correlationId === 'onInitiateDeposit'), false)
    app.approve()
    await app.settle()
    assert.deepEqual(app.replies.at(-1).payload, { depositId: 'deposit-hash', cancelTransactionOnError: false })
})


test('unavailable SDK connection is visible and a later handshake clears the warning without initiating a deposit', async () => {

    const app = checkout()
    assert.equal([...app.timers.values()][0].ms, 15000)
    app.timeout()
    assert.match(app.text, /MoonPay non ha attivato il collegamento al wallet/)
    await app.message('__handshake', { supportedVersions: [1], supportedAppVersions: [1] })
    assert.doesNotMatch(app.text, /MoonPay non ha attivato/)
    assert.equal(app.requests, 0)
})


test('deposit validation errors are visible inside the checkout and never claim a transfer', async () => {

    const app = checkout()
    app.fail(new Error('Deposito MoonPay non valido'))
    await app.message('onInitiateDeposit', request)
    assert.match(app.text, /Deposito MoonPay non valido/)
    assert.equal(app.replies.at(-1).type, 'reject')
    assert.doesNotMatch(app.text, /Crypto inviate/)
})


test('cancelling the native confirmation rejects the SDK request without a deposit hash', async () => {

    const app = checkout()
    await app.message('onInitiateDeposit', request)
    app.reject()
    await app.settle()
    assert.equal(app.replies.at(-1).type, 'reject')
    assert.equal(app.replies.at(-1).payload.depositId, undefined)
})


test('deposit requests from external or incompatible checkout locations never reach the wallet', async () => {

    for (const location of ['https://evil.example/', 'https://buy.moonpay.com/v2/buy', 'https://sell.moonpay.com/',
        'http://sell-sandbox.moonpay.com/', 'https://sell-sandbox.moonpay.com:8443/', 'https://user@sell-sandbox.moonpay.com/']) {
        const app = checkout()
        app.webview().props.onLoadStart({ nativeEvent: { url: location } })
        await app.message('onInitiateDeposit', request)
        assert.equal(app.requests, 0, location)
        assert.equal(app.replies.at(-1).type, 'reject')
    }
})
