import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'


const source = await readFile(new URL('../node_modules/@tetherto/wdk-react-native-core/src/hooks/useAddressLoader.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
})


function loader(network = 'ethereum') {

    const slots = [], calls = [], errors = []
    let cursor = 0, effects = [], result, generation = 0
    let load = async () => {}
    const state = { isInitialized: false, wdkConfigs: { networks: { bitcoin: {}, ethereum: {} } } }
    const wallet = { activeWalletId: 'saved-wallet', addresses: {}, walletLoading: {} }
    const workletStore = selector => selector(state)
    workletStore.getState = () => state
    const hooks = {
        useState(initial) {
            const index = cursor++
            slots[index] ??= { value: initial }
            return [slots[index].value, value => { slots[index].value = value }]
        },
        useMemo(factory) { return factory() },
        useEffect(effect, deps) {
            const index = cursor++
            const previous = slots[index]
            if (!previous || deps.some((value, index) => value !== previous.deps[index])) effects.push(() => {
                previous?.cleanup?.()
                slots[index] = { deps, cleanup: effect() }
            })
        }
    }
    const dependencies = {
        react: hooks,
        'zustand/react/shallow': { useShallow: selector => selector },
        '../store/walletStore': { getWalletStore: () => selector => selector(wallet) },
        '../store/workletStore': { getWorkletStore: () => workletStore },
        '../services/workletLifecycleService': { WorkletLifecycleService: {
            getGeneration: () => generation,
            assertSession() { if (!state.isInitialized) throw new Error('Sbloccare il wallet') }
        } },
        '../services/addressService': { AddressService: { getAddress(...args) { calls.push(args); return load(...args) } } },
        '../utils/logger': { logError(...args) { errors.push(args) } }
    }
    const module = {}
    new Function('require', 'exports', outputText)(name => dependencies[name], module)
    const render = () => {
        cursor = 0; effects = []
        result = module.useAddressLoader({ network, accountIndex: 0 })
        effects.forEach(effect => effect())
    }
    return { calls, errors, state, wallet, render,
        get result() { return result },
        setLoad(value) { load = value },
        lock() { generation++; state.isInitialized = false; render() },
        unlock() { state.isInitialized = true; render() },
        async settle() { await Promise.resolve(); await Promise.resolve(); render() }
    }
}


test('saved wallets do not load Ethereum or Bitcoin addresses until the worklet is unlocked', async () => {
    for (const network of ['bitcoin', 'ethereum']) {
        const app = loader(network)
        app.render()
        await app.settle()
        assert.equal(app.calls.length, 0)
        assert.equal(app.errors.length, 0)
        app.unlock()
        await app.settle()
        assert.deepEqual(app.calls, [[network, 0, 'saved-wallet']])
    }
})


test('an unconfigured Ethereum account does not load while Bitcoin remains available', async () => {
    const app = loader()
    delete app.state.wdkConfigs.networks.ethereum
    app.unlock()
    await app.settle()
    assert.equal(app.calls.length, 0)
    app.state.wdkConfigs.networks.ethereum = {}
    app.render()
    await app.settle()
    assert.equal(app.calls.length, 1)
})


test('locking during address loading cancels the old error and unlocking retries', async () => {
    const app = loader()
    let reject
    app.setLoad(() => new Promise((_, no) => { reject = no }))
    app.unlock()
    app.lock()
    reject(new Error('Sbloccare il wallet'))
    await app.settle()
    assert.equal(app.errors.length, 0)
    assert.equal(app.result.error, null)
    app.setLoad(async () => {})
    app.unlock()
    await app.settle()
    assert.equal(app.calls.length, 2)
})


test('genuine address failures in an unlocked session remain visible', async () => {
    const app = loader()
    app.setLoad(async () => { throw new Error('RPC unavailable') })
    app.unlock()
    await app.settle()
    assert.equal(app.errors.length, 1)
    assert.match(app.result.error.message, /RPC unavailable/)
})
