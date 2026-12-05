import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { observeAutomaticBalance } = await loadTypescript(new URL('../frontend/automaticBalance.ts', import.meta.url))
const { withLiquidityPortfolio } = await loadTypescript(new URL('../runtime/propertyPortfolio.ts', import.meta.url))
const code = ts.transpileModule(await readFile(new URL('../runtime/useLiquidityPortfolio.ts', import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
}).outputText


const emptyPosition = {
    account: '0x1111111111111111111111111111111111111111', pool: '0x2222222222222222222222222222222222222222',
    category: 'ITA03A', tag: '0x4444444444444444444444444444444444444444', usdt: '0x5555555555555555555555555555555555555555',
    block: 1, shares: 0n, totalLiquidity: 0n, minimumLiquidity: 1000n, reserveUSDT: 0n, reserveTAG: 0n,
    balanceUSDT: 0n, balanceTAG: 0n, allowanceUSDT: 0n, allowanceTAG: 0n, tagSupply: 1n, tagValue: 1n
}


function portfolio(initialState = 'active', beforeEffects) {

    const slots = [], effects = [], listeners = new Set(), timers = new Map(), requests = []
    let cursor = 0, dirty = true, tree, phase = initialState
    const wallet = { activeWalletId: 'wallet-one', walletStatus: 'UNLOCKED', ethereumAccount: { address: '0x1111111111111111111111111111111111111111', account: {} },
        ethereum: { getAddress: async () => wallet.ethereumAccount.address } }
    const configuration = { network: 'testnet', walletConfig: { ethereum: { provider: 'https://rpc.example',
        pools: [{ address: '0x2222222222222222222222222222222222222222', category: 'ITA03A' }] } } }
    const hooks = {
        useRef(value) { const index = cursor++; return slots[index] ??= { current: value } },
        useState(initial) {
            const index = cursor++; slots[index] ??= { value: initial }
            return [slots[index].value, update => {
                const value = typeof update === 'function' ? update(slots[index].value) : update
                if (!Object.is(value, slots[index].value)) { slots[index].value = value; dirty = true }
            }]
        },
        useEffect(effect, deps) {
            const index = cursor++, previous = slots[index]
            if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) effects.push(() => {
                previous?.cleanup?.(); slots[index] = { deps, cleanup: effect() }
            })
        }
    }
    const dependencies = {
        react: hooks,
        'react-native': { AppState: { get currentState() { return phase }, addEventListener: (_, listener) => {
            listeners.add(listener); return { remove: () => listeners.delete(listener) }
        } } },
        './useRothbitWallet': { useRothbitWallet: () => wallet },
        './RothbitWdkProvider': { useWalletConfiguration: () => configuration },
        './propertyConversion': { conversionPool: () => ({ pool: configuration.walletConfig.ethereum.pools[0].address }) },
        './liquidity': { readLiquiditySnapshot: (_network, address, _category, _config, signal) => new Promise((resolve, reject) => requests.push({ address, signal, resolve, reject })) },
        '../frontend/automaticBalance': { observeAutomaticBalance: (read, publish, gate) => observeAutomaticBalance(read, publish, gate,
            (fn, delay) => { const timer = { fn, delay }; timers.set(timer, timer); return timer }, timer => timers.delete(timer)) }
    }
    const module = { exports: {} }
    new Function('require', 'exports', code)(name => dependencies[name], module.exports)
    const render = () => {
        cursor = 0; dirty = false
        tree = module.exports.useLiquidityPortfolio()
        if (beforeEffects) { phase = beforeEffects; beforeEffects = undefined }
        effects.splice(0).forEach(run => run())
    }
    const flush = async () => { for (let i = 0; i < 25; i++) { await Promise.resolve(); if (dirty) render() } }
    render()
    return { requests, timers, wallet, flush, get result() { return tree },
        async phase(value) { phase = value; listeners.forEach(listener => listener(value)); await flush() },
        async tick(delay = 15000) { const timer = [...timers.values()].find(timer => timer.delay === delay); assert.ok(timer); timers.delete(timer); timer.fn(); await flush() },
        close() { slots.forEach(slot => slot?.cleanup?.()) }
    }
}


for (const state of [null, 'active']) test('liquidity refresh starts without waiting for an AppState event: ' + state, async () => {
    const app = portfolio(state)
    try {
        await app.flush()
        assert.equal(app.requests.length, 1)
        app.requests[0].resolve(emptyPosition)
        await app.flush()
        assert.equal(app.result.ready, true)
        const property = { status: 'ready', timestamp: Date.now(), snapshots: [], funds: [], valueUsd: { numerator: 100n, denominator: 1n } }
        assert.equal(withLiquidityPortfolio(property, app.result).status, 'ready')
        await app.tick()
        assert.equal(app.requests.length, 2, 'the initial update also installs normal automatic refresh')
        app.requests[1].resolve(emptyPosition); await app.flush()
    } finally { app.close() }
})


test('an active transition before subscription is not lost and explicit background still pauses reads', async () => {
    const app = portfolio('background', 'active')
    try {
        await app.flush(); assert.equal(app.requests.length, 1)
        app.requests[0].resolve(emptyPosition); await app.flush()
        await app.phase('background')
        assert.equal(app.result.ready, false)
        assert.equal(app.timers.size, 0)
        await app.phase('active'); assert.equal(app.requests.length, 2)
        app.requests[1].resolve(emptyPosition); await app.flush()
        assert.equal(app.result.ready, true)
    } finally { app.close() }
})


test('a pending old wallet cannot publish after background or wallet change', async () => {
    const app = portfolio()
    try {
        await app.flush()
        await app.phase('background')
        assert.equal(app.requests[0].signal.aborted, true)
        app.wallet.activeWalletId = 'wallet-two'
        app.wallet.ethereumAccount.address = '0x3333333333333333333333333333333333333333'
        app.requests[0].resolve([{ account: 'old-account' }]); await app.flush()
        await app.phase('active')
        assert.equal(app.requests[1].address, app.wallet.ethereumAccount.address)
        assert.deepEqual(app.result.snapshots, [])
        app.requests[1].resolve(emptyPosition); await app.flush()
        assert.equal(app.result.ready, true)
    } finally { app.close() }
})


for (const state of ['background', 'inactive']) test('explicit ' + state + ' waits for foreground before reading', async () => {
    const app = portfolio(state)
    try {
        await app.flush()
        assert.equal(app.requests.length, 0)
        await app.phase('active')
        assert.equal(app.requests.length, 1)
        app.requests[0].resolve(emptyPosition); await app.flush()
        assert.equal(app.result.ready, true)
    } finally { app.close() }
})


test('failed reads keep the displayed property value stale and only a verified retry restores readiness', async () => {
    const app = portfolio(null)
    const property = { status: 'ready', timestamp: Date.now(), snapshots: [], funds: [], valueUsd: { numerator: 100n, denominator: 1n } }
    try {
        await app.flush(); app.requests[0].reject(new Error('offline')); await app.flush()
        const pending = withLiquidityPortfolio(property, app.result)
        assert.equal(pending.status, 'stale')
        assert.deepEqual(pending.valueUsd, property.valueUsd)
        await app.tick(30000)
        app.requests[1].resolve(emptyPosition); await app.flush()
        assert.equal(withLiquidityPortfolio(property, app.result).status, 'ready')
    } finally { app.close() }
})
