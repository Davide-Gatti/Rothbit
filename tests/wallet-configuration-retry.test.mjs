import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'


const source = await readFile(new URL('../runtime/RothbitWdkProvider.tsx', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React }
})


function provider() {

    const slots = []
    const requests = []
    const timers = new Map()
    let timerId = 0
    const initial = { error: new Error('Provider pending'), moonpayError: null, wdkConfigs: { networks: { bitcoin: {} } } }
    let cursor = 0
    let dirty = false
    let effects = []
    let tree
    let appState
    let network = 'testnet'
    const changed = (previous, deps) => !previous || deps.some((value, index) => value !== previous.deps[index])
    const hooks = {
        createContext: () => ({ Provider: 'Context' }),
        useRef: initial => { const index = cursor++; return slots[index] ??= { current: initial } },
        useState: initial => {
            const index = cursor++
            slots[index] ??= { value: initial }
            return [slots[index].value, update => {
                const value = typeof update === 'function' ? update(slots[index].value) : update
                if (value !== slots[index].value) { slots[index].value = value; dirty = true }
            }]
        },
        useMemo: (factory, deps) => {
            const index = cursor++
            if (changed(slots[index], deps)) slots[index] = { deps, value: factory() }
            return slots[index].value
        },
        useEffect: (effect, deps) => {
            const index = cursor++
            const previous = slots[index]
            if (changed(previous, deps)) effects.push(() => {
                previous?.cleanup?.()
                slots[index] = { deps, cleanup: effect() }
            })
        },
        createElement: (type, props, ...children) => ({ type, props: { ...props, children } })
    }
    hooks.useCallback = (callback, deps) => hooks.useMemo(() => callback, deps)
    const dependencies = {
        react: { default: hooks, ...hooks },
        'react-native': { AppState: { addEventListener: (_, listener) => { appState = listener; return { remove() {} } } } },
        '@tetherto/wdk-react-native-core': { WdkAppProvider: 'WDK', WorkletLifecycleService: { startWorklet: async () => {} } },
        '../.wdk': { bundle: 'bundle' },
        './androidCustody': {
            secureStorage: {}, walletSession: { canResume: () => true, lock: async () => {} },
            androidCustody: { subscribe: () => () => {}, isAuthenticating: () => false }
        },
        './walletConfig': {
            buildWalletConfig: () => initial,
            resolveWalletConfig: (network, config, { signal }) => new Promise((resolve, reject) => {
                requests.push({ network, signal, resolve, reject })
            })
        }
    }
    const module = { exports: {} }
    new Function('require', 'exports', 'setTimeout', 'clearTimeout', outputText)(
        name => dependencies[name], module.exports,
        (callback, delay) => { const id = ++timerId; timers.set(id, { callback, delay }); return id },
        id => timers.delete(id)
    )
    const render = () => {
        let iterations = 0
        do {
            assert.ok(iterations++ < 20)
            dirty = false; cursor = 0; effects = []
            tree = module.exports.RothbitWdkProvider({ network, children: 'home' })
            for (const effect of effects) effect()
        } while (dirty)
    }
    const settle = async () => { await Promise.resolve(); render() }
    render()
    return {
        requests, settle, render,
        get configuration() { return tree.props.children[0].props.value },
        get wdk() { return tree.props.children[0].props.children[0].props },
        active: () => { appState('active'); render() },
        background: () => { appState('background'); render() },
        get timers() { return [...timers.values()] },
        tick: () => { const [id, timer] = timers.entries().next().value; timers.delete(id); timer.callback(); render() },
        changeNetwork: () => { network = 'mainnet'; render() }
    }
}


const available = { error: null, moonpayError: null, wdkConfigs: { networks: { bitcoin: {}, ethereum: {} } } }


test('manual retry replaces an old discovery error and enables the resolved configuration', async () => {

    const app = provider()
    assert.equal(app.configuration.pending, true)
    app.requests[0].reject(new Error('Network request failed'))
    await app.settle()
    assert.equal(app.configuration.pending, false)
    assert.match(app.configuration.error.message, /Network request failed/)
    app.configuration.retry()
    app.render()
    assert.equal(app.configuration.pending, true)
    assert.equal(app.requests.length, 2)
    app.requests[1].resolve(available)
    await app.settle()
    assert.equal(app.configuration.pending, false)
    assert.equal(app.configuration.error, null)
    assert.equal(app.wdk.enableAutoInitialization, false)
    assert.ok(app.wdk.wdkConfigs.networks.ethereum)
})


test('a failed connection recovers automatically with bounded backoff and stops after success', async () => {

    const app = provider()
    for (const delay of [2000, 4000, 8000, 16000, 30000, 30000]) {
        app.requests.at(-1).reject(new Error('Unavailable'))
        await app.settle()
        assert.equal(app.timers.length, 1)
        assert.equal(app.timers[0].delay, delay)
        app.tick()
        assert.equal(app.configuration.pending, true)
        assert.equal(app.timers.length, 0)
    }
    app.requests.at(-1).resolve(available)
    await app.settle()
    assert.equal(app.configuration.error, null)
    assert.equal(app.timers.length, 0)
})


test('backgrounding cancels scheduled retries; foreground resumes immediately', async () => {

    const app = provider()
    app.requests[0].reject(new Error('Unavailable'))
    await app.settle()
    assert.equal(app.timers.length, 1)
    app.background()
    assert.equal(app.timers.length, 0)
    app.active()
    assert.equal(app.requests.length, 2)
    assert.equal(app.timers.length, 0)
})


test('returning to the app retries a failed request without duplicating pending requests', async () => {

    const app = provider()
    app.active()
    assert.equal(app.requests.length, 1)
    app.requests[0].reject(new Error('Timeout'))
    await app.settle()
    app.active()
    assert.equal(app.requests.length, 2)
    app.active()
    assert.equal(app.requests.length, 2)
    app.requests[1].resolve(available)
    await app.settle()
    app.active()
    assert.equal(app.requests.length, 2)
})


test('changing network aborts discovery and ignores a late response from the old network', async () => {

    const app = provider()
    app.changeNetwork()
    assert.equal(app.requests[0].signal.aborted, true)
    assert.equal(app.requests[1].network, 'mainnet')
    app.requests[0].resolve(available)
    await app.settle()
    assert.equal(app.configuration.pending, true)
    assert.ok(app.configuration.error)
    app.requests[1].resolve(available)
    await app.settle()
    assert.equal(app.configuration.error, null)
})
