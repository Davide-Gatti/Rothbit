import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { loadTypescript } from './helpers/load-typescript.mjs'


const model = await loadTypescript(new URL('../runtime/liquidity.ts', import.meta.url))
const { sepoliaITA03A: deployed } = await loadTypescript(new URL('../runtime/ethereumDeployments.ts', import.meta.url))
const account = '0x1111111111111111111111111111111111111111'
const request = { pool: deployed.pool, category: deployed.category, action: 'add', source: 'usdt', amount: '100', percent: '100' }
const code = ts.transpileModule(await readFile(new URL('../frontend/useLiquidity.ts', import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
}).outputText


function harness(propertyMode = false) {
    const slots = [], listeners = new Set(), journal = new Map()
    let cursor = 0, dirty = true, effects = [], result, confirmed = 0, sends = 0, quotes = 0
    let visible = true, phase = 'active', finality = 'pending'
    const snapshot = { ...deployed, account, block: 12000000, reserveUSDT: 0n, reserveTAG: 11741379n, totalLiquidity: 0n,
        minimumLiquidity: 1000n, shares: 0n, balanceUSDT: 1000000000n, balanceTAG: 1000000000n,
        allowanceUSDT: 0n, allowanceTAG: 0n, tagSupply: 1000000000n, tagValue: 1000000000n }
    const props = { ...request }
    if (propertyMode) {
        const property = '0x9C2A46E7eD767C7bb6f7A5fF59a1F044B9f4210f'
        Object.assign(props, { mode: 'single-property', property })
        Object.assign(snapshot, { balanceTAG: 0n, guard: '0x67930be33e3024450A8661e9E38882D2139355Ca',
            deposit: { property, category: deployed.category, pool: deployed.pool, tag: deployed.tag,
                balance: 1000000000n, supply: 1000000000n, value: 1000000000n, tagSupply: snapshot.tagSupply,
                tagValue: snapshot.tagValue, allowance: 0n, deposited: 0n, poolPropertyBalance: 0n } })
    }
    const wallet = { activeWalletId: 'wallet', walletStatus: 'UNLOCKED', ethereumAccount: { account: {}, address: account }, ethereum: {
        getAddress: async () => account, getTokenBalance: async () => snapshot.balanceUSDT,
        quoteSendTransaction: async () => { quotes++; return { fee: 100n } },
        sendTransaction: async (calls, cap, beforeSend) => { beforeSend?.(); sends++; return { hash: '0x' + 'a'.repeat(64), fee: 100n } },
        getTransaction: async hash => ({ hash, finality, success: finality === 'confirmed' ? true : undefined, transactionHash: '0x' + 'b'.repeat(64),
            receipt: { logs: [{ address: deployed.pool, ...model.liquidityAbi.encodeEventLog(model.liquidityAbi.getEvent('LiquidityAdded'),
                [account, 100000000n, 100000000n, 99999000n]) }] } })
    } }
    const config = { network: 'testnet', walletConfig: { ethereum: { provider: 'https://rpc.example', usdtAddress: deployed.usdt,
        pools: [{ address: deployed.pool, category: deployed.category, deploymentBlock: deployed.deploymentBlock }] } } }
    const hooks = {
        useState(initial) {
            const index = cursor++; slots[index] ??= { value: typeof initial === 'function' ? initial() : initial }
            return [slots[index].value, update => {
                const value = typeof update === 'function' ? update(slots[index].value) : update
                if (value !== slots[index].value) { slots[index].value = value; dirty = true }
            }]
        },
        useRef(initial) { const index = cursor++; slots[index] ??= { current: initial }; return slots[index] },
        useMemo(create, deps) { const index = cursor++; if (!slots[index] || deps.some((value, i) => value !== slots[index].deps[i])) slots[index] = { value: create(), deps }; return slots[index].value },
        useEffect(run, deps) {
            const index = cursor++, previous = slots[index]
            if (!previous || deps.some((value, i) => value !== previous.deps[i])) effects.push(() => { previous?.cleanup?.(); slots[index] = { deps, cleanup: run() } })
        }
    }
    const dependencies = { react: hooks,
        'react-native': { AppState: { get currentState() { return phase }, addEventListener: (_, listener) => { listeners.add(listener); return { remove: () => listeners.delete(listener) } } } },
        '../runtime/useRothbitWallet': { useRothbitWallet: () => wallet },
        '../runtime/RothbitWdkProvider': { useWalletConfiguration: () => config },
        '../runtime/walletConfig': { resolveSummaryUsdt: async () => ({ address: deployed.usdt, decimals: 6 }) },
        '../runtime/summaryMarket': { fetchSummaryMarket: async () => ({ usdt: { price: { numerator: 9n, denominator: 10n } } }) },
        '../runtime/sendTransactionJournal': { sendTransactionJournal: journal },
        '../runtime/liquidity': { ...model, createLiquidity: options => model.createLiquidity({ ...options,
            readState: async () => ({ ...snapshot }), confirmation: async () => '0x' + 'c'.repeat(64) }) } }
    const exports = {}
    new Function('require', 'exports', code)(name => dependencies[name], exports)
    const render = () => {
        for (let i = 0; i < 25; i++) {
            cursor = 0; dirty = false; effects = []
            result = exports.useLiquidity(props, visible, () => confirmed++)
            effects.forEach(run => run())
            if (!dirty) return
        }
        assert.fail('Hook failed to settle')
    }
    const flush = async () => { for (let i = 0; i < 40; i++) { await Promise.resolve(); render() } }
    render()
    return { props, wallet, journal, snapshot, flush, get result() { return result }, get sends() { return sends }, get quotes() { return quotes }, get confirmed() { return confirmed },
        async hide() { visible = false; await flush() }, async show() { visible = true; await flush() },
        async background() { phase = 'background'; listeners.forEach(listener => listener(phase)); await flush() },
        async foreground() { phase = 'active'; listeners.forEach(listener => listener(phase)); await flush() },
        async confirm() { finality = 'confirmed'; await this.background(); await this.foreground() },
        close() { slots.forEach(slot => slot.cleanup?.()) }
    }
}


test('review prepares only; confirmation sends once and pending records survive reopening', async () => {
    const app = harness()
    try {
        await app.result.execute(); await app.flush()
        assert.equal(app.sends, 0)
        assert.equal(app.result.quote.amountUSDT, 100000000n)
        await app.result.execute(); await app.flush()
        assert.equal(app.sends, 1)
        assert.equal(app.result.record.status, 'pending')
        await app.hide(); await app.show()
        assert.equal(app.result.record.status, 'pending')
        await app.result.execute(); await app.flush()
        assert.equal(app.sends, 1)
        await app.confirm()
        assert.equal(app.result.record.status, 'confirmed')
        assert.equal(app.confirmed, 1)
        app.result.reset(); await app.flush()
        assert.equal(app.result.record, null)
    } finally { app.close() }
})


test('changed amounts, backgrounding and closed review revoke previously reviewed quotes', async () => {
    const app = harness()
    try {
        await app.result.execute(); await app.flush()
        const previous = app.result
        app.props.amount = '200'; await app.flush()
        assert.equal(app.result.quote, null)
        await previous.execute(); await app.flush()
        assert.equal(app.sends, 0)
        await app.result.execute(); await app.flush()
        await app.background()
        assert.equal(app.result.quote, null)
        await app.foreground()
        await app.result.execute(); await app.flush()
        const approved = app.result
        await app.hide()
        await approved.execute(); await app.flush()
        assert.equal(app.sends, 0)
    } finally { app.close() }
})


test('rapid confirmation clicks serialize and stale account balances reject before sending', async () => {
    const app = harness()
    try {
        await Promise.all([app.result.execute(), app.result.execute()]); await app.flush()
        assert.equal(app.quotes, 1)
        app.snapshot.balanceUSDT = 0n
        await app.result.execute(); await app.flush()
        assert.equal(app.sends, 0)
        assert.match(app.result.error, /USDT insufficiente/)
    } finally { app.close() }
})



test('review accepts a Property with zero free TAG, quotes both inputs and invalidates a changed Property', async () => {
    const app = harness(true)
    try {
        await app.result.execute(); await app.flush()
        assert.equal(app.sends, 0)
        assert.equal(app.result.quote.mode, 'single-property')
        assert.ok(app.result.quote.propertyAmount > 0n)
        assert.ok(app.result.quote.residualTAG > 0n)
        app.props.source = 'rothbit'; await app.flush()
        assert.equal(app.result.quote, null)
        await app.result.execute(); await app.flush()
        assert.ok(app.result.quote.propertyAmount > 0n)
        const previous = app.result
        app.props.property = deployed.tag; await app.flush()
        assert.equal(app.result.quote, null)
        await previous.execute(); await app.flush()
        assert.equal(app.sends, 0)
    } finally { app.close() }
})
