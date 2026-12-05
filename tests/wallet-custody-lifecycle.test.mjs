import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'


async function load(path, dependencies) {
    const { outputText } = ts.transpileModule(await readFile(new URL(path, import.meta.url), 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
    })
    const result = {}
    new Function('require', 'exports', outputText)(name => {
        if (!(name in dependencies)) throw Error('Missing dependency ' + name)
        return dependencies[name]
    }, result)
    return result
}

const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes }); return { promise, resolve } }
function store(initial) {
    let state = initial
    const selector = callback => callback(state)
    selector.getState = () => state
    selector.setState = value => { state = { ...state, ...(typeof value === 'function' ? value(state) : value) } }
    return selector
}

async function lifecycle() {

    let valid = true, disposed = 0
    const initialization = deferred()
    const worklets = []
    const workletStore = store({ isWorkletStarted: false, isInitialized: false, isLoading: false, isWorkletStartedPromise: { ...deferred(), reject() {} }, isWorkletInitializedPromise: { ...deferred(), reject() {} } })
    const walletStore = store({ activeWalletId: 'persisted-id', addresses: { public: 'address' } })
    class Worklet {
        constructor() { this.IPC = {}; this.terminated = false; this.suspended = false; worklets.push(this) }
        start() {}
        terminate() { this.terminated = true }
    }
    class HRPC {
        async workletStart() { return { status: 'started' } }
        initializeWDK() { return initialization.promise }
        async dispose() { disposed++ }
    }
    const { WorkletLifecycleService: service } = await load('../node_modules/@tetherto/wdk-react-native-core/src/services/workletLifecycleService.ts', {
        'react-native-bare-kit': { Worklet },
        '../store/walletStore': { getWalletStore: () => walletStore },
        '../store/workletStore': { getWorkletStore: () => workletStore },
        '../utils/constants': { DEFAULT_MNEMONIC_WORD_COUNT: 24 },
        '../utils/errorHandling': { handleServiceError() {} },
        '../utils/errorUtils': { normalizeError: error => error },
        '../utils/logger': { log() {}, logWarn() {} },
        '@tetherto/pear-wrk-wdk/hrpc': HRPC,
        '../utils/promise': { createResolvablePromise: () => ({ ...deferred(), reject() {} }) }
    })
    service.setSessionPolicy({ assertSession() { if (!valid) throw Error('locked') }, canResume: () => valid, onLock: () => { valid = false } })
    await service.startWorklet({ networks: {} }, { bundle: 'test-bundle' })
    return { service, initialization, worklets, workletStore, walletStore,
        get disposed() { return disposed }, unlock: () => { valid = true } }
}


test('lock immediately revokes access, disposes WDK and really terminates the worklet', async () => {

    const app = await lifecycle()
    app.initialization.resolve({ status: 'initialized' })
    await app.service.initializeWDK({ encryptionKey: 'key', encryptedSeed: 'ciphertext' })
    const stopped = app.service.reset()
    assert.equal(app.workletStore.getState().isInitialized, false)
    assert.equal(app.workletStore.getState().hrpc, null)
    assert.throws(() => app.service.assertSession(), /locked/)
    await stopped
    assert.equal(app.disposed, 1)
    assert.equal(app.worklets[0].terminated, true)
    assert.equal(app.walletStore.getState().activeWalletId, 'persisted-id')
    assert.equal(app.walletStore.getState().addresses.public, 'address')
})


test('a late WDK initialization cannot publish READY after lock', async () => {

    const app = await lifecycle()
    const opening = app.service.initializeWDK({ encryptionKey: 'key', encryptedSeed: 'ciphertext' })
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    await app.service.reset()
    app.initialization.resolve({ status: 'initialized' })
    await assert.rejects(opening, /locked/)
    assert.equal(app.workletStore.getState().isInitialized, false)
    assert.equal(app.worklets[0].terminated, true)
})


test('a suspended worklet terminates without waiting for a suspended dispose RPC', async () => {

    const app = await lifecycle()
    app.worklets[0].suspended = true
    await app.service.reset()
    assert.equal(app.disposed, 0)
    assert.equal(app.worklets[0].terminated, true)
})


test('a retained account proxy stays unusable after lock and a new session', async () => {

    const app = await lifecycle()
    const { useAccount } = await load('../node_modules/@tetherto/wdk-react-native-core/src/hooks/useAccount.ts', {
        react: { useMemo: factory => factory(), useCallback: callback => callback },
        '../services/workletLifecycleService': { WorkletLifecycleService: app.service },
        '../store/workletStore': { getWorkletStore: () => app.workletStore },
        '../store/walletStore': { getWalletStore: () => app.walletStore },
        '../services/accountService': { AccountService: { callAccountMethod: async () => 'public-address' } },
        '../services/balanceService': { fetchBalances: async () => [] },
        './useAddressLoader': { useAddressLoader: () => ({ address: 'public-address', isLoading: false, error: null }) },
        '../utils/storeHelpers': { requireInitialized: async () => app.service.assertSession() }
    })
    const previous = useAccount({ network: 'bitcoin', accountIndex: 0 })
    const account = previous.extension()
    assert.equal(await account.getAddress(), 'public-address')
    await app.service.reset(); app.unlock()
    await assert.rejects(account.getAddress(), /expired/)
    await assert.rejects(previous.sign('message'), /expired/)
    const current = useAccount({ network: 'bitcoin', accountIndex: 0 }).extension()
    assert.equal(await current.getAddress(), 'public-address')
})
