import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'


const { outputText } = ts.transpileModule(await readFile(new URL('../frontend/WalletConnectionNotice.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React }
})


function notice(overrides = {}) {

    const slots = []
    const requests = []
    const timers = new Map()
    let cursor = 0
    let effects = []
    let tree
    let listener
    const configuration = { network: 'testnet', walletConfig: {}, error: null, ...overrides }
    const hooks = {
        useState: initial => {
            const index = cursor++
            slots[index] ??= { value: initial }
            return [slots[index].value, value => { slots[index].value = value }]
        },
        useEffect: (effect, deps) => {
            const index = cursor++
            const previous = slots[index]
            if (!previous || deps.some((value, i) => value !== previous.deps[i])) effects.push(() => {
                previous?.cleanup?.()
                slots[index] = { deps, cleanup: effect() }
            })
        },
        createElement: (type, props, ...children) => ({ type, props, children })
    }
    const dependencies = { './useResponsiveStyles': { useResponsiveStyles: styles => styles },
        react: { default: hooks, ...hooks },
        'react-native': {
            Text: 'Text', View: 'View', StyleSheet: { create: value => value },
            AppState: { currentState: 'active', addEventListener: (_, callback) => { listener = callback; return { remove() {} } } }
        },
        '../runtime/RothbitWdkProvider': { useWalletConfiguration: () => configuration, useWalletSecurity: () => ({}) },
        '../runtime/walletConfig': {
            EthereumProviderPendingError: class extends Error {},
            resolveWalletConfig: (_network, _config, options) => new Promise((resolve, reject) => requests.push({ resolve, reject, ...options }))
        }
    }
    const module = { exports: {} }
    new Function('require', 'exports', 'setTimeout', 'clearTimeout', outputText)(
        name => dependencies[name], module.exports,
        (callback, delay) => { const timer = { callback, delay }; timers.set(timer, timer); return timer },
        timer => timers.delete(timer)
    )
    const render = () => {
        cursor = 0; effects = []
        tree = module.exports.WalletConnectionNotice()
        effects.forEach(effect => effect())
    }
    render()
    return {
        requests, timers,
        get tree() { return tree },
        settle: async () => { await Promise.resolve(); render() },
        tick: () => { const timer = timers.keys().next().value; timers.delete(timer); timer.callback() },
        background: () => { listener('background'); render() },
        active: () => { listener('active'); render() }
    }
}


test('home notice appears after connection loss and disappears automatically after recovery', async () => {

    const app = notice()
    assert.equal(app.tree, null)
    assert.equal(app.requests[0].verifyConnection, true)
    app.requests[0].resolve({})
    await app.settle()
    assert.equal(app.tree, null)
    assert.equal([...app.timers.values()][0].delay, 15000)
    app.tick()
    app.requests[1].reject(new Error('Offline'))
    await app.settle()
    assert.equal(app.tree.children[0].children[0], 'Nessuna connessione')
    assert.equal([...app.timers.values()][0].delay, 5000)
    app.tick()
    app.requests[2].resolve({})
    await app.settle()
    assert.equal(app.tree, null)
})


test('background cancels the connection check and late failures cannot change the notice', async () => {

    const app = notice()
    app.background()
    assert.equal(app.requests[0].signal.aborted, true)
    app.requests[0].reject(new Error('Cancelled'))
    await app.settle()
    assert.equal(app.tree, null)
    assert.equal(app.timers.size, 0)
    app.active()
    assert.equal(app.requests.length, 2)
})


test('initial configuration warning stays hidden while verification is pending, but connection failure remains visible', async () => {

    const error = new Error('Configurazione pubblica Ethereum da verificare')
    const pending = notice({ pending: true, error })
    assert.equal(pending.tree, null)
    pending.requests[0].reject(new Error('Offline'))
    await pending.settle()
    assert.equal(pending.tree.children[0].children[0], error.message)
    const failed = notice({ pending: false, error })
    assert.equal(failed.tree.children[0].children[0], error.message)
})
