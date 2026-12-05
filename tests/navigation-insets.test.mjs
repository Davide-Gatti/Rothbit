import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'


const code = ts.transpileModule(await readFile(new URL('../frontend/useNavigationInsets.ts', import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
}).outputText


function mount(nativeAvailable = true) {

    let value, effect, nativeListener, foregroundListener, resolve, removed = 0, requests = 0
    const dependencies = {
        react: { useState: initial => { value = initial; return [initial, next => { value = next }] }, useEffect: fn => { effect = fn } },
        'react-native': {
            useWindowDimensions: () => ({ width: 360, height: 780 }),
            AppState: { addEventListener: (_, fn) => { foregroundListener = fn; return { remove: () => removed++ } } }
        },
        'expo-modules-core': { requireOptionalNativeModule: () => nativeAvailable ? {
            getNavigationInsets: () => { requests++; return new Promise(done => { resolve = done }) },
            addListener: (_, fn) => { nativeListener = fn; return { remove: () => removed++ } }
        } : null }
    }
    const exports = {}
    new Function('require', 'exports', code)(name => dependencies[name], exports)
    exports.useNavigationInsets()
    const cleanup = effect()
    return {
        value: () => value, cleanup, removed: () => removed, requests: () => requests,
        resolve: next => resolve(next), event: next => nativeListener(next), foreground: state => foregroundListener(state)
    }
}


test('navigation uses actual device insets, updates on navigation mode changes and rechecks on resume', async () => {

    const hook = mount()
    hook.resolve({ left: 0, right: 0, bottom: 48 })
    await Promise.resolve()
    assert.deepEqual(hook.value(), { left: 0, right: 0, bottom: 48 })
    hook.event({ left: 0, right: 0, bottom: 24 })
    assert.equal(hook.value().bottom, 24)
    hook.event({ left: 48, right: 0, bottom: 0 })
    assert.deepEqual(hook.value(), { left: 48, right: 0, bottom: 0 })
    hook.foreground('background')
    assert.equal(hook.requests(), 1)
    hook.foreground('active')
    assert.equal(hook.requests(), 2)
    hook.cleanup()
    hook.resolve({ left: 0, right: 0, bottom: 48 })
    await Promise.resolve()
    assert.equal(hook.removed(), 2)
    assert.equal(hook.value().bottom, 0)
})


test('an environment without the Android module has no synthetic system padding', () => {

    assert.deepEqual(mount(false).value(), { left: 0, right: 0, bottom: 0 })
})
