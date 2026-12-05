import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { typescriptUrl, loadTypescript } from './helpers/load-typescript.mjs'


const summaryPath = new URL('../frontend/walletSummary.ts', import.meta.url)
const source = await readFile(summaryPath, 'utf8')
const summaryUrl = 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
}).outputText).toString('base64')
const model = await import(summaryUrl)
const market = await loadTypescript(new URL('../runtime/summaryMarket.ts', import.meta.url), {
    '../frontend/walletSummary': summaryUrl
})
const { resolveSummaryUsdt } = await loadTypescript(new URL('../runtime/walletConfig.ts', import.meta.url))
const address = '0x1111111111111111111111111111111111111111'
const ethereumConfig = { proxyUrl: 'https://proxy.example', proxyAccessToken: 't'.repeat(32), provider: 'https://rpc.example', chainId: 11155111, usdtAddress: address, paymasterAddress: '0x' + '2'.repeat(40) }
const publicEthereum = { ...ethereumConfig, verified: true, decimals: 6, entryPoint: '0x0000000071727De22E5E9d8BAf0edAc6f37da032' }
const quote = price => ({ price: model.decimalRatio(price), change: model.ratio(0n), delta: model.ratio(0n) })
const now = Date.now()
function complete() {

    return {
        bitcoin: { address: 'tb1-example', quantity: 123456789n, balanceAt: now, quoteAt: now,
            balanceStatus: 'ready', quoteStatus: 'ready', quote: quote('60000.123456') },
        usdt: { address, token: address, quantity: 987654321n, balanceAt: now, quoteAt: now,
            balanceStatus: 'ready', quoteStatus: 'ready', quote: quote('0.923456789') },
        totalStatus: 'unavailable'
    }
}


test('integer formatting preserves satoshis, micro-USDT and values above Number precision', () => {
    assert.equal(model.quantityText(123456789n, 8), '1,23456789')
    assert.equal(model.quantityText(1000001n, 6), '1,000001')
    assert.equal(model.quantityText(900719925474099312345678n, 8), '9.007.199.254.740.993,12345678')
    assert.equal(model.quantityText(undefined, 6), '—')
    assert.equal(model.quantityText(0n, 8), '0')
    assert.equal(model.formatRatio(model.decimalRatio('1.005')), '1,01')
    assert.equal(model.formatRatio(model.decimalRatio('-1.005')), '-1,01')
    assert.deepEqual(model.decimalRatio(1e-7), model.ratio(1n, 10000000n))
})


test('inverting EUR/USDT also inverts its relative and absolute 24h movement', () => {
    const quotes = market.parseSummaryTickers([
        ['tBTCEUR', 0, 0, 0, 0, 10, 0.1, 110],
        ['tEURUST', 0, 0, 0, 0, 0.1, 0.1, 1.1]
    ])
    assert.deepEqual(quotes.bitcoin.delta, model.ratio(10n))
    assert.deepEqual(quotes.usdt.price, model.ratio(10n, 11n))
    assert.deepEqual(quotes.usdt.change, model.ratio(-1n, 11n))
    assert.deepEqual(quotes.usdt.delta, model.ratio(-1n, 11n))
    assert.equal(model.marketText(quotes.usdt), 'Mercato 24h: -9,09% -0,09 EUR')
    for (const invalid of [[], [['tBTCEUR', 0, 0, 0, 0, 0, -1, 100]], [['tBTCEUR', 0, 0, 0, 0, 0, 0, NaN]]]) {
        assert.throws(() => market.parseSummaryTickers(invalid))
    }
})


test('total adds exact unrounded contributions, including unchanged real estate and fixed zero networks', () => {
    const state = complete()
    const result = model.calculateSummary(state, model.ratio(200000n))
    const bitcoin = model.ratio(state.bitcoin.quantity * state.bitcoin.quote.price.numerator,
        100000000n * state.bitcoin.quote.price.denominator)
    const usdt = model.ratio(state.usdt.quantity * state.usdt.quote.price.numerator,
        1000000n * state.usdt.quote.price.denominator)
    assert.deepEqual(result.total, model.add(model.add(bitcoin, usdt), model.ratio(200000n)))
    assert.equal(result.totalStatus, 'ready')
    const pennies = complete()
    pennies.bitcoin.quantity = 1n
    pennies.bitcoin.quote = quote(490000)
    pennies.usdt.quantity = 1n
    pennies.usdt.quote = quote(4900)
    const small = model.calculateSummary(pennies, model.ratio(0n))
    assert.equal(model.formatRatio(small.bitcoin.euro), '0,00')
    assert.equal(model.formatRatio(small.usdt.euro), '0,00')
    assert.equal(model.formatRatio(small.total), '0,01')
    for (const fixed of Object.values(model.FIXED_BALANCES)) {
        assert.equal(fixed.quantity, 0n)
        assert.equal(fixed.euroText, '0,00 EUR')
        assert.equal(fixed.status, 'ready')
    }
})


test('independent errors retain quantities and the last complete total', () => {
    const good = model.calculateSummary(complete(), model.ratio(20n))
    const noPrice = model.calculateSummary({ ...good, bitcoin: { ...good.bitcoin, quoteStatus: 'stale', quantity: 2n } }, model.ratio(20n))
    assert.equal(noPrice.bitcoin.quantity, 2n)
    assert.equal(noPrice.bitcoin.balanceStatus, 'ready')
    assert.deepEqual(noPrice.total, good.total)
    assert.equal(noPrice.totalStatus, 'stale')
    const noTron = model.calculateSummary({ ...good, usdt: { ...good.usdt, balanceStatus: 'stale' },
        bitcoin: { ...good.bitcoin, quantity: 3n } }, model.ratio(20n))
    assert.equal(noTron.bitcoin.quantity, 3n)
    assert.deepEqual(noTron.total, good.total)
    const first = model.calculateSummary(model.emptySummary(), model.ratio(20n))
    assert.equal(first.total, undefined)
    assert.equal(first.bitcoin.quantity, undefined)
})


test('cache restores bigint quantities, prices, changes, values and total offline as stale', () => {
    const good = model.calculateSummary(complete(), model.ratio(20n))
    const restored = model.restoreSummary(model.encodeSummary(good))
    assert.equal(restored.bitcoin.quantity, good.bitcoin.quantity)
    assert.deepEqual(restored.bitcoin.quote, good.bitcoin.quote)
    assert.deepEqual(restored.bitcoin.euro, good.bitcoin.euro)
    assert.deepEqual(restored.total, good.total)
    assert.equal(restored.totalAt, good.totalAt)
    assert.equal(restored.totalStatus, 'stale')
    assert.equal(restored.bitcoin.balanceStatus, 'stale')
    assert.equal(restored.usdt.quoteStatus, 'stale')
    for (const bad of [undefined, '{', '{}', model.encodeSummary({ ...good, bitcoin: { ...good.bitcoin, quantity: -1n } }),
        model.encodeSummary({ ...good, total: { numerator: 1n, denominator: 0n } })]) {
        assert.deepEqual(model.restoreSummary(bad), model.emptySummary())
    }
})


test('address changes invalidate the contribution and complete total before displaying another account', () => {
    const good = model.calculateSummary(complete(), model.ratio(20n))
    assert.equal(model.verifySummaryAddress(good, 'bitcoin', 'tb1-example'), good)
    assert.equal(model.verifySummaryAddress(good, 'bitcoin', undefined), good)
    const changed = model.verifySummaryAddress(good, 'bitcoin', 'tb1-other')
    assert.equal(changed.bitcoin.quantity, undefined)
    assert.equal(changed.bitcoin.euro, undefined)
    assert.equal(changed.total, undefined)
    assert.deepEqual(changed.usdt, good.usdt)
})


test('metadata abort rejects without substituting a zero balance', async () => {
    const controller = new AbortController()
    const pending = resolveSummaryUsdt('testnet', { ethereum: ethereumConfig }, { signal: controller.signal,
        fetcher: (_, options) => new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(new Error('aborted')))) })
    controller.abort()
    await assert.rejects(pending, /aborted/)
})


function clock() {
    const timers = new Map()
    let id = 0
    return { timers, schedule(fn, delay) { timers.set(++id, { fn, delay }); return id }, cancel(id) { timers.delete(id) },
        async next() { const [id, timer] = timers.entries().next().value; timers.delete(id); timer.fn();
            for (let i = 0; i < 10; i++) await Promise.resolve() } }
}


test('quotes use a single public combined request', async () => {
    let request
    await market.fetchSummaryMarket(undefined, async (url, options) => {
        request = { url, options }
        return { ok: true, json: async () => [['tBTCEUR', 0, 0, 0, 0, 0, 0, 100], ['tEURUST', 0, 0, 0, 0, 0, 0, 1]] }
    })
    assert.match(request.url, /symbols=tBTCEUR,tEURUST,tXAUT:UST$/)
    assert.equal(request.options.headers, undefined)
})


test('prices time out after 15 seconds, discard late results and recover quickly without overlapping reads', async () => {
    const time = clock()
    const gate = { busy: false }
    const updates = []
    let resolve
    let calls = 0
    const read = () => { calls++; return new Promise(done => { resolve = done }) }
    const stop = market.observeSummaryMarket(read, value => updates.push(value), gate, time.schedule, time.cancel)
    assert.equal(calls, 1)
    assert.equal([...time.timers.values()][0].delay, 15000)
    await time.next()
    assert.deepEqual(updates, [undefined])
    assert.equal(gate.busy, true)
    resolve({ bitcoin: quote(100), usdt: quote(1) })
    for (let i = 0; i < 10; i++) await Promise.resolve()
    assert.deepEqual(updates, [undefined])
    assert.equal([...time.timers.values()][0].delay, 5000)
    await time.next()
    assert.equal(calls, 2)
    stop()
    const resume = market.observeSummaryMarket(read, value => updates.push(value), gate, time.schedule, time.cancel)
    assert.equal(calls, 2)
    assert.equal([...time.timers.values()].at(-1).delay, 250)
    resolve({ bitcoin: quote(200), usdt: quote(1) })
    for (let i = 0; i < 10; i++) await Promise.resolve()
    assert.deepEqual(updates, [undefined])
    await time.next()
    assert.equal(calls, 3)
    resume()
    resolve({ bitcoin: quote(200), usdt: quote(1) })
    for (let i = 0; i < 10; i++) await Promise.resolve()
    assert.equal(time.timers.size, 0)
})


let harnessId = 0
async function summaryHarness(saved = new Map(), withProperty = false) {

    const host = {
        accountIndex: 0, slots: [], cursor: 0, effects: [], dirty: true, result: undefined, appState: 'active', listeners: new Set(),
        saved, xautChange: 0.21, calls: { bitcoin: 0, usdt: 0, market: 0, metadata: 0, xaut: 0, xautMetadata: 0 }, quantity: { bitcoin: 123456789n, usdt: 7654321n, xaut: 0n },
        fail: {}, deferBitcoin: undefined, propertyReads: 0, propertySnapshot: { address: '0xccf2f08b92dad8319ac6780e66fb6dfbd2b6fcca', tag: 'ITA03A', balance: 21000000000000n, supply: 21000000000000n, value: 100000000000n, decimals: 6, block: 1 },
        configuration: { network: 'testnet', walletConfig: { ethereum: ethereumConfig } }
    }
    host.wallet = { activeWalletId: 'wallet-one', walletStatus: 'UNLOCKED', configurationError: null,
        bitcoinAccount: { account: {}, address: 'tb1-one' }, ethereumAccount: { account: {}, address },
        bitcoin: { getAddress: async () => host.wallet.bitcoinAccount.address, getBalance: async () => {
            host.calls.bitcoin++
            if (host.deferBitcoin) return host.deferBitcoin()
            if (host.fail.bitcoin) throw new Error('bitcoin offline')
            return host.quantity.bitcoin
        } },
        ethereum: { getPropertyFeeAccount: async () => ({ address: host.wallet.ethereumAccount.address, balance: 0n }), getAddress: async () => host.wallet.ethereumAccount.address, getTokenBalance: async token => {
            if (token.toLowerCase() !== address.toLowerCase()) {
                assert.equal(token.toLowerCase(), host.configuration.network === 'testnet' ? '0x699cfe8997d647d03325ef4bfd039d5bb0984a17' : '0x68749665ff8d2d112fa859aa293f07a622782f38')
                host.calls.xaut++
                if (host.deferXaut) return host.deferXaut()
                if (host.fail.xaut) throw new Error('XAUT offline')
                return host.quantity.xaut ?? 0n
            }
            assert.equal(token, address)
            host.calls.usdt++
            if (host.fail.usdt) throw new Error('ethereum offline')
            return host.quantity.usdt
        } }
    }
    const same = (a, b) => a && b && a.length === b.length && a.every((item, i) => Object.is(item, b[i]))
    host.useRef = initial => {
        const index = host.cursor++
        return host.slots[index] ??= { current: initial }
    }
    host.useState = initial => {
        const index = host.cursor++
        const state = host.slots[index] ??= { value: typeof initial === 'function' ? initial() : initial }
        return [state.value, update => { state.value = typeof update === 'function' ? update(state.value) : update; host.dirty = true }]
    }
    host.useMemo = (read, deps) => {
        const index = host.cursor++
        if (!same(host.slots[index]?.deps, deps)) host.slots[index] = { value: read(), deps }
        return host.slots[index].value
    }
    host.useEffect = (run, deps) => {
        const index = host.cursor++
        if (same(host.slots[index]?.deps, deps)) return
        host.effects.push(() => {
            host.slots[index]?.cleanup?.()
            host.slots[index] = { deps, cleanup: run() }
        })
    }
    const key = '__rothbitSummaryTest' + ++harnessId
    globalThis[key] = host
    const url = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
    const mockUrl = url(`const host = globalThis[${JSON.stringify(key)}];
        export const useRef = (...args) => host.useRef(...args);
        export const useState = (...args) => host.useState(...args);
        export const useMemo = (...args) => host.useMemo(...args);
        export const useEffect = (...args) => host.useEffect(...args);
        export const useRothbitWallet = () => host.wallet;
        export const useWalletConfiguration = () => host.configuration;
        export const createMMKV = () => ({ getString: key => host.saved.get(key), set: (key, value) => host.saved.set(key, value) });
        export const AppState = { get currentState() { return host.appState }, addEventListener: (_, listener) => {
            host.listeners.add(listener); return { remove: () => host.listeners.delete(listener) }
        } };`)
    const moduleUrl = async (path, replacements = {}) => {
        const source = await readFile(new URL(path, import.meta.url), 'utf8')
        let compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
        compiled = compiled.replace(/(['"])([^'"]+)\1/g, (match, _, name) => name in replacements ? JSON.stringify(replacements[name]) : match)
        return url(compiled)
    }
    const automaticUrl = await moduleUrl('../frontend/automaticBalance.ts')
    const tronUrl = await moduleUrl('../frontend/ethereumAddress.ts', { ethers: import.meta.resolve('ethers') })
    const configUrl = await moduleUrl('../runtime/walletConfig.ts', { '../frontend/ethereumAddress': tronUrl })
    const propertyUrl = await moduleUrl('../runtime/propertyPortfolio.ts', { ethers: import.meta.resolve('ethers'), '../frontend/ethereumAddress': tronUrl, '../frontend/walletSummary': summaryUrl, './liquidity': await typescriptUrl(new URL('../runtime/liquidity.ts', import.meta.url)) })
    const marketUrl = await moduleUrl('../runtime/summaryMarket.ts', { '../frontend/walletSummary': summaryUrl })
    const propertyReaderUrl = url(`export { mergePropertySnapshots, propertiesValueUsd, realEstateValueUsd, restorePropertyDiscovery, propertyDiscoveryKey } from ${JSON.stringify(propertyUrl)};
        import { ratio } from ${JSON.stringify(summaryUrl)};
        const host = globalThis[${JSON.stringify(key)}];
        export async function readRealEstateSnapshots(network, address, endpoint, signal, fetcher, pools, discovery) {
            host.propertyReads++;
            if(host.deferProperty) return { snapshots: await host.deferProperty(), funds: host.fundSnapshots ?? [] };
            if(host.fail.property) throw new Error('Property offline');
            discovery.pending = host.propertyPending === true;
            return { snapshots: network === 'mainnet' ? [] : [{...host.propertySnapshot}], funds: host.fundSnapshots ?? [] };
        }`)
    const { usePropertyPortfolio } = await import(await moduleUrl('../runtime/usePropertyPortfolio.ts', {
        react: mockUrl, 'react-native': mockUrl, 'react-native-mmkv': mockUrl, './useRothbitWallet': mockUrl, './RothbitWdkProvider': mockUrl,
        './propertyPortfolio': propertyReaderUrl, '../frontend/automaticBalance': automaticUrl, '../frontend/walletSummary': summaryUrl
    }))
    const { useWalletSummary } = await import(await moduleUrl('../runtime/useWalletSummary.ts', {
        react: mockUrl, 'react-native': mockUrl, 'react-native-mmkv': mockUrl,
        './useRothbitWallet': mockUrl, './RothbitWdkProvider': mockUrl, './walletConfig': configUrl,
        './propertyPortfolio': propertyUrl, './summaryMarket': marketUrl, '../frontend/automaticBalance': automaticUrl, '../frontend/walletSummary': summaryUrl
    }))
    const original = { setTimeout, clearTimeout, fetch }
    let timerId = 0
    let elapsed = 0
    const timers = new Map()
    globalThis.setTimeout = (fn, delay) => { timers.set(++timerId, { fn, due: elapsed + delay }); return timerId }
    globalThis.clearTimeout = id => timers.delete(id)
    globalThis.fetch = async url => {
        if (url.endsWith('/moonpay-token') || url.endsWith('/xaut')) {
            host.calls.xautMetadata++
            if (host.fail.xautMetadata) throw new Error('XAUT metadata offline')
            return { ok: true, json: async () => url.endsWith('/moonpay-token')
                ? { verified: true, chainId: 11155111, tokenAddress: '0x699cfe8997d647d03325ef4bfd039d5bb0984a17', decimals: 18 }
                : { verified: true, chainId: 1, xautAddress: '0x68749665ff8d2d112fa859aa293f07a622782f38', decimals: 6 } }
        }
        const metadata = url.endsWith('/config')
        host.calls[metadata ? 'metadata' : 'market']++
        if (host.fail[metadata ? 'metadata' : 'market']) throw new Error('offline')
        return { ok: true, json: async () => metadata ? { ...publicEthereum, chainId: host.configuration.network === 'mainnet' ? 1 : 11155111 }
            : [['tBTCEUR', 0, 0, 0, 0, 0, 0.1, 60000], ['tEURUST', 0, 0, 0, 0, 0, 0.1, 1.1], ['tXAUT:UST', 0, 0, 0, 0, 0, host.xautChange, 2420]] }
    }
    host.flush = async () => {
        for (let i = 0; i < 35; i++) {
            await Promise.resolve()
            if (host.dirty) {
                host.dirty = false
                host.cursor = 0
                const property = withProperty ? usePropertyPortfolio(host.accountIndex) : host.property
                host.result = useWalletSummary(property ?? { valueUsd: model.ratio(100000n), status: 'ready', timestamp: Date.now() }, host.accountIndex)
                const effects = host.effects.splice(0)
                effects.forEach(run => run())
            }
        }
        return host.result
    }
    host.advance = async ms => {
        const until = elapsed + ms
        while (true) {
            const entries = [...timers].filter(([, item]) => item.due <= until).sort((a, b) => a[1].due - b[1].due)
            if (!entries.length) break
            const [id, item] = entries[0]
            elapsed = item.due
            timers.delete(id)
            item.fn()
            await host.flush()
        }
        elapsed = until
        await host.flush()
    }
    host.change = async action => { action(); host.dirty = true; return host.flush() }
    host.background = async state => { host.appState = state; host.listeners.forEach(listener => listener(state)); return host.flush() }
    host.close = () => {
        host.slots.forEach(slot => slot?.cleanup?.())
        Object.assign(globalThis, original)
        delete globalThis[key]
    }
    return host
}


test('shared hook discovers credits, keeps independent failed contributions and pauses while locked or backgrounded', async () => {
    const host = await summaryHarness()
    try {
        await host.flush()
        assert.equal(host.result.bitcoin.quantityText, '1,23456789 BTC')
        assert.equal(host.result.usdt.quantityText, '7,654321 USDT')
        assert.equal(host.result.total.status, 'ready')
        assert.deepEqual(host.calls, { bitcoin: 1, usdt: 1, market: 1, metadata: 1, xaut: 1, xautMetadata: 1 })
        const total = host.result.total.euroText
        host.quantity.bitcoin += 1n
        host.fail.usdt = true
        await host.advance(15000)
        assert.equal(host.result.bitcoin.quantityText, '1,2345679 BTC')
        assert.equal(host.result.usdt.quantityText, '7,654321 USDT')
        assert.equal(host.result.usdt.notice, 'Non aggiornato')
        assert.equal(host.result.total.euroText, total)
        assert.equal(host.result.total.status, 'stale')
        host.fail.usdt = false
        await host.advance(30000)
        assert.equal(host.result.total.status, 'ready')
        await host.background('background')
        const paused = { ...host.calls }
        await host.advance(120000)
        assert.deepEqual(host.calls, paused)
        assert.equal(host.result.bitcoin.status, 'stale')
        await host.background('active')
        assert.equal(host.result.bitcoin.status, 'ready')
        assert.equal(host.calls.bitcoin, paused.bitcoin + 1)
        await host.change(() => { host.wallet.walletStatus = 'LOCKED' })
        const locked = { ...host.calls }
        await host.advance(120000)
        assert.equal(host.calls.bitcoin, locked.bitcoin)
        assert.equal(host.calls.usdt, locked.usdt)
        assert.equal(host.calls.metadata, locked.metadata)
        assert.equal(host.calls.market, locked.market + 2)
        assert.equal(host.result.total.status, 'stale')
        await host.change(() => { host.wallet.walletStatus = 'UNLOCKED' })
        assert.equal(host.result.total.status, 'ready')
        host.fail.market = true
        await host.advance(60000)
        assert.equal(host.result.bitcoin.balanceStatus, 'ready')
        assert.equal(host.result.bitcoin.quoteStatus, 'stale')
        assert.equal(host.result.total.status, 'stale')
    } finally { host.close() }
})


test('hook persists across restart offline and isolates wallet, network, account address and old sessions', async () => {
    const saved = new Map()
    const first = await summaryHarness(saved)
    let original
    try { await first.flush(); original = first.result } finally { first.close() }
    const host = await summaryHarness(saved)
    try {
        host.fail = { bitcoin: true, usdt: true, xaut: true, market: true }
        await host.flush()
        assert.equal(host.result.bitcoin.quantityText, original.bitcoin.quantityText)
        assert.equal(host.result.total.euroText, original.total.euroText)
        assert.equal(host.result.total.status, 'stale')
        await host.change(() => { host.wallet.activeWalletId = 'wallet-two' })
        assert.equal(host.result.bitcoin.quantityText, '— BTC')
        assert.equal(host.result.usdt.quantityText, '— USDT')
        assert.equal(host.result.total.euroText, '—')
        await host.change(() => { host.wallet.activeWalletId = 'wallet-one'; host.configuration.network = 'mainnet' })
        assert.equal(host.result.bitcoin.quantityText, '— BTC')
        await host.change(() => { host.configuration.network = 'testnet' })
        assert.equal(host.result.bitcoin.quantityText, original.bitcoin.quantityText)
        await host.change(() => { host.accountIndex = 1 })
        assert.equal(host.result.bitcoin.quantityText, '— BTC')
        await host.change(() => { host.accountIndex = 0 })
        assert.equal(host.result.bitcoin.quantityText, original.bitcoin.quantityText)
        await host.change(() => { host.wallet.bitcoinAccount.address = 'tb1-changed' })
        assert.equal(host.result.bitcoin.quantityText, '— BTC')
        assert.equal(host.result.total.euroText, host.result.usdt.euroText)
        assert.equal(host.result.total.partial, true)
        host.fail = {}
        let resolve
        host.deferBitcoin = () => new Promise(done => { resolve = done })
        await host.advance(30000)
        assert.equal(host.result.bitcoin.quantity, undefined)
        await host.change(() => { host.wallet.activeWalletId = 'wallet-three' })
        const calls = host.calls.bitcoin
        resolve(999999999n)
        await host.flush()
        assert.equal(host.result.bitcoin.quantity, undefined)
        assert.equal(host.calls.bitcoin, calls)
        host.deferBitcoin = undefined
        await host.advance(15000)
        assert.equal(host.result.bitcoin.quantity, host.quantity.bitcoin)
        assert.equal(host.result.total.status, 'ready')
        assert.ok(saved.size >= 4)
    } finally { host.close() }
})


test('metadata failure does not block Bitcoin or prices and metadata timeout aborts at 15 seconds', async () => {
    const host = await summaryHarness()
    try {
        host.fail.metadata = true
        await host.flush()
        assert.equal(host.result.bitcoin.quantityText, '1,23456789 BTC')
        assert.equal(host.result.bitcoin.quoteStatus, 'ready')
        assert.equal(host.result.usdt.quantityText, '— USDT')
        assert.equal(host.result.usdt.quoteStatus, 'ready')
        assert.equal(host.calls.usdt, 0)
        assert.equal(host.result.total.euroText, host.result.bitcoin.euroText)
        assert.equal(host.result.total.partial, true)
        host.fail.metadata = false
        await host.advance(30000)
        assert.equal(host.result.usdt.quantityText, '7,654321 USDT')
        assert.equal(host.result.total.status, 'ready')
        let aborted = false
        globalThis.fetch = (_, options) => new Promise((_, reject) => options.signal.addEventListener('abort', () => {
            aborted = true
            reject(new Error('metadata timeout'))
        }))
        const pending = resolveSummaryUsdt('testnet', { ethereum: ethereumConfig }).catch(error => error)
        await host.advance(15000)
        assert.equal(aborted, true)
        assert.match((await pending).message, /timeout/)
    } finally { host.close() }
})


test('XAUT uses the real euro market change while its displayed euro amount stays zero', () => {
    const rows = change => [
        ['tBTCEUR', 0, 0, 0, 0, 0, 0.1, 60000],
        ['tEURUST', 0, 0, 0, 0, 0, 0.1, 1.1],
        ['tXAUT:UST', 0, 0, 0, 0, 0, change, 2420]
    ]
    const positive = market.parseSummaryTickers(rows(0.21)).xaut
    assert.deepEqual(positive.price, model.ratio(2200n))
    assert.deepEqual(positive.change, model.ratio(1n, 10n))
    assert.equal(model.marketText(positive, true), 'Mercato 24h: +10,00% 0,00 EUR')
    const negative = market.parseSummaryTickers(rows(-0.12)).xaut
    assert.deepEqual(negative.change, model.ratio(-1n, 5n))
    assert.equal(model.marketText(negative, true), 'Mercato 24h: -20,00% 0,00 EUR')
    assert.equal(model.marketText(undefined, true), 'Mercato 24h: — 0,00 EUR')
    const missing = market.parseSummaryTickers(rows(0.21).slice(0, 2))
    assert.equal(missing.xaut, undefined)
    assert.ok(missing.bitcoin.price)
    assert.ok(missing.usdt.price)
    const invalid = rows(0.21)
    invalid[2][7] = 0
    assert.equal(market.parseSummaryTickers(invalid).xaut, undefined)
    const duplicated = rows(0.21)
    duplicated.push(duplicated[2])
    assert.equal(market.parseSummaryTickers(duplicated).xaut, undefined)
})


test('XAUT market color follows positive and negative changes and restores offline without affecting the total', async () => {
    const saved = new Map()
    const host = await summaryHarness(saved)
    let last
    try {
        await host.flush()
        assert.equal(host.result.xaut.variation, 'Mercato 24h: +10,00% 0,00 EUR')
        assert.equal(host.result.xaut.trend, 'positive')
        assert.equal(host.result.xaut.quantity, 0n)
        assert.equal(host.result.xaut.euroText, '0,00')
        const total = host.result.total.euroText
        host.xautChange = -0.12
        await host.advance(60000)
        assert.equal(host.result.xaut.variation, 'Mercato 24h: -20,00% 0,00 EUR')
        assert.equal(host.result.xaut.trend, 'negative')
        assert.equal(host.result.total.euroText, total)
        last = host.result.xaut
    } finally { host.close() }
    const restored = await summaryHarness(saved)
    try {
        restored.fail = { market: true, bitcoin: true, usdt: true }
        await restored.flush()
        assert.equal(restored.result.xaut.variation, last.variation)
        assert.equal(restored.result.xaut.trend, 'negative')
        assert.equal(restored.result.xaut.quoteStatus, 'stale')
        assert.equal(restored.result.xaut.quantity, 0n)
        assert.equal(restored.result.xaut.euroText, '0,00')
    } finally { restored.close() }
})



test('market percentages load with a locked wallet and without a configured wallet', async () => {
    for (const walletId of ['wallet-one', undefined]) {
        const host = await summaryHarness()
        try {
            host.wallet.activeWalletId = walletId
            host.wallet.walletStatus = 'LOCKED'
            await host.flush()
            assert.deepEqual(host.calls, { bitcoin: 0, usdt: 0, metadata: 0, market: 1, xaut: 0, xautMetadata: 0 })
            assert.equal(host.result.xaut.variation, 'Mercato 24h: +10,00% — EUR')
            assert.equal(host.result.xaut.trend, 'positive')
            assert.equal(host.result.xaut.quoteStatus, 'ready')
            assert.equal(host.result.bitcoin.quantityText, '— BTC')
            host.xautChange = -0.12
            await host.advance(60000)
            assert.equal(host.result.xaut.variation, 'Mercato 24h: -20,00% — EUR')
            assert.equal(host.result.xaut.trend, 'negative')
            assert.equal(host.calls.bitcoin, 0)
            assert.equal(host.calls.usdt, 0)
            assert.equal(host.calls.market, 2)
            await host.background('background')
            await host.advance(60000)
            assert.equal(host.calls.market, 2)
        } finally { host.close() }
    }
})


test('absolute 24h movement uses the owned BTC and USDT quantities and preserves market percentages', () => {
    const bitcoin = { price: model.ratio(66000n), change: model.ratio(1n, 10n), delta: model.ratio(6000n) }
    assert.equal(model.holdingMarketText(bitcoin, 250000n, 8), 'Mercato 24h: +10,00% +15,00 EUR')
    const falling = { ...bitcoin, change: model.ratio(-1n, 10n), delta: model.ratio(-1866n) }
    assert.equal(model.holdingMarketText(falling, 21235n, 8), 'Mercato 24h: -10,00% -0,40 EUR')
    const usdt = { price: model.ratio(10n, 11n), change: model.ratio(-1n, 11n), delta: model.ratio(-1n, 11n) }
    assert.equal(model.holdingMarketText(usdt, 25000000n, 6), 'Mercato 24h: -9,09% -2,27 EUR')
    assert.equal(model.holdingMarketText(bitcoin, 0n, 8), 'Mercato 24h: +10,00% 0,00 EUR')
    assert.equal(model.holdingMarketText(usdt, 0n, 6), 'Mercato 24h: -9,09% 0,00 EUR')
    assert.equal(model.holdingMarketText(bitcoin, undefined, 8), 'Mercato 24h: +10,00% — EUR')
    assert.equal(model.holdingMarketText(undefined, 1n, 8), 'Mercato 24h: —')
    const penny = { ...bitcoin, delta: model.ratio(1n, 2n) }
    assert.equal(model.holdingMarketText(penny, 1000000n, 8), 'Mercato 24h: +10,00% +0,01 EUR')
    const tiny = { ...bitcoin, delta: model.ratio(1n, 100000000n) }
    assert.equal(model.holdingMarketText(tiny, 9007199254740993n, 8), 'Mercato 24h: +10,00% +0,90 EUR')
})


test('holding movement refreshes on credits, retains cached quantity offline and keeps XAUT at zero', async () => {
    const saved = new Map()
    const host = await summaryHarness(saved)
    let last
    try {
        await host.flush()
        assert.equal(host.result.bitcoin.variation, 'Mercato 24h: +10,00% +6.734,01 EUR')
        assert.equal(host.result.usdt.variation, 'Mercato 24h: -9,09% -0,70 EUR')
        host.quantity.bitcoin = 250000n
        host.quantity.usdt = 0n
        await host.advance(15000)
        assert.equal(host.result.bitcoin.variation, 'Mercato 24h: +10,00% +13,64 EUR')
        assert.equal(host.result.usdt.variation, 'Mercato 24h: -9,09% 0,00 EUR')
        assert.equal(host.result.xaut.variation, 'Mercato 24h: +10,00% 0,00 EUR')
        last = host.result.bitcoin.variation
    } finally { host.close() }
    const restored = await summaryHarness(saved)
    try {
        restored.fail = { bitcoin: true, usdt: true, market: true }
        await restored.flush()
        assert.equal(restored.result.bitcoin.variation, last)
        assert.equal(restored.result.usdt.variation, 'Mercato 24h: -9,09% 0,00 EUR')
    } finally { restored.close() }
})


function movingPortfolio(falling = false) {
    const state = complete()
    state.bitcoin.quantity = 200000000n
    state.usdt.quantity = 10000000n
    state.bitcoin.quote = { price: model.ratio(falling ? 90n : 110n), change: model.ratio(falling ? -1n : 1n, 10n),
        delta: model.ratio(falling ? -10n : 10n) }
    state.usdt.quote = { price: model.ratio(falling ? 4n : 6n, 5n), change: model.ratio(falling ? -1n : 1n, 5n),
        delta: model.ratio(falling ? -1n : 1n, 5n) }
    return model.calculateSummary(state, model.ratio(968n))
}


test('total movement sums owned quantities and divides by the previous full portfolio value', () => {
    const positive = movingPortfolio()
    assert.deepEqual(positive.total, model.ratio(1200n))
    assert.deepEqual(positive.totalMovement.amount, model.ratio(22n))
    assert.deepEqual(positive.totalMovement.change, model.ratio(22n, 1178n))
    assert.equal(model.totalMarketText(positive.totalMovement), '+1,87% +22,00 EUR')
    const negative = movingPortfolio(true)
    assert.deepEqual(negative.total, model.ratio(1156n))
    assert.deepEqual(negative.totalMovement.amount, model.ratio(-22n))
    assert.deepEqual(negative.totalMovement.change, model.ratio(-22n, 1178n))
    assert.equal(model.totalMarketText(negative.totalMovement), '-1,87% -22,00 EUR')
    const zero = complete()
    zero.bitcoin.quantity = 0n
    zero.usdt.quantity = 0n
    assert.equal(model.totalMarketText(model.calculateSummary(zero, model.ratio(0n)).totalMovement), '0,00% 0,00 EUR')
    assert.equal(model.totalMarketText(), '—% — EUR')
    const pennies = complete()
    pennies.bitcoin.quantity = 1n
    pennies.bitcoin.quote = { price: model.ratio(980000n), change: model.ratio(1n), delta: model.ratio(490000n) }
    pennies.usdt.quantity = 1n
    pennies.usdt.quote = { price: model.ratio(9800n), change: model.ratio(1n), delta: model.ratio(4900n) }
    assert.equal(model.totalMarketText(model.calculateSummary(pennies, model.ratio(0n)).totalMovement), '+100,00% +0,01 EUR')
})


test('total movement restores offline with the same total and invalidates on address changes', () => {
    const good = movingPortfolio()
    const restored = model.restoreSummary(model.encodeSummary(good))
    assert.deepEqual(restored.totalMovement, good.totalMovement)
    const failed = model.calculateSummary({ ...restored, bitcoin: { ...restored.bitcoin, quantity: 1n } }, model.ratio(968n))
    assert.deepEqual(failed.total, good.total)
    assert.deepEqual(failed.totalMovement, good.totalMovement)
    const changed = model.verifySummaryAddress(restored, 'bitcoin', 'tb1-other')
    assert.equal(changed.totalMovement, undefined)
    const legacy = { ...good, totalMovement: undefined }
    const migrated = model.calculateSummary(model.restoreSummary(model.encodeSummary(legacy)), model.ratio(968n))
    assert.deepEqual(migrated.totalMovement, good.totalMovement)
    const mismatch = model.calculateSummary(model.restoreSummary(model.encodeSummary({ ...legacy, total: model.ratio(123n) })), model.ratio(968n))
    assert.equal(mismatch.totalMovement, undefined)
})


test('hook exposes the real total variation and preserves it through failures and restart', async () => {
    const saved = new Map()
    const host = await summaryHarness(saved)
    let variation
    try {
        host.quantity = { bitcoin: 100000000n, usdt: 11000000n }
        await host.flush()
        assert.equal(host.result.total.variation, '+3,75% +5.453,55 EUR')
        assert.equal(host.result.total.trend, 'positive')
        variation = host.result.total.variation
        host.fail.usdt = true
        await host.advance(15000)
        host.quantity.bitcoin = 0n
        await host.advance(15000)
        assert.equal(host.result.total.variation, variation)
        assert.equal(host.result.total.status, 'stale')
    } finally { host.close() }
    const restored = await summaryHarness(saved)
    try {
        restored.wallet.walletStatus = 'LOCKED'
        restored.fail.market = true
        await restored.flush()
        assert.equal(restored.result.total.variation, variation)
        assert.equal(restored.result.total.trend, 'positive')
    } finally { restored.close() }
})


test('pending Property discovery shows a notice and never certifies an updated total', async () => {
    const host = await summaryHarness(new Map(), true)
    try {
        host.configuration.walletConfig.ethereum = { ...ethereumConfig,
            pools: [{ address: '0x3333333333333333333333333333333333333333', category: 'ITA03A', deploymentBlock: 1 }] }
        host.propertyPending = true
        host.propertySnapshot.balance = 0n
        await host.flush()
        assert.equal(host.result.realEstate.status, 'stale')
        assert.equal(host.result.realEstate.notice, 'Non aggiornato')
        assert.equal(host.result.realEstate.portfolio['my-properties'].length, 0)
        assert.equal(host.result.total.status, 'stale')
        assert.equal(host.result.total.notice, 'saldo non aggiornato, attendi qualche minuto')
        const confirmedTotal = host.result.total.value
        host.propertyPending = false
        host.propertySnapshot.balance = host.propertySnapshot.supply
        await host.advance(15000)
        assert.equal(host.result.realEstate.status, 'ready')
        assert.equal(host.result.realEstate.notice, '')
        assert.equal(host.result.total.status, 'ready')
        assert.equal(host.result.total.notice, '')
        assert.ok(host.result.total.value.numerator * confirmedTotal.denominator >
            confirmedTotal.numerator * host.result.total.value.denominator)
    } finally { host.close() }
})


test('Property refresh changes the real portfolio total, handles failures and pauses with the wallet', async () => {
    const host = await summaryHarness(new Map(), true)
    try {
        await host.flush()
        assert.equal(host.propertyReads, 1)
        assert.equal(host.result.realEstate.portfolio['my-properties'][0].sharePercent, 100)
        assert.equal(host.result.realEstate.portfolio['my-properties'][0].valueUsd, 100000)
        assert.equal(host.result.realEstate.euroText, '90.909,09')
        const total = host.result.total.value
        host.propertySnapshot.balance /= 2n
        await host.advance(15000)
        assert.equal(host.result.realEstate.portfolio['my-properties'][0].sharePercent, 50)
        assert.equal(host.result.realEstate.euroText, '45.454,55')
        assert.ok(host.result.total.value.numerator * total.denominator < total.numerator * host.result.total.value.denominator)
        host.propertySnapshot.value *= 2n
        await host.advance(15000)
        assert.equal(host.result.realEstate.euroText, '90.909,09')
        host.fail.property = true
        await host.advance(15000)
        assert.equal(host.result.realEstate.status, 'stale')
        assert.equal(host.result.total.status, 'stale')
        const reads = host.propertyReads
        await host.background('background')
        await host.advance(120000)
        assert.equal(host.propertyReads, reads)
        host.fail.property = false
        await host.background('active')
        assert.equal(host.result.realEstate.status, 'ready')
        await host.change(() => { host.wallet.walletStatus = 'LOCKED' })
        const locked = host.propertyReads
        await host.advance(60000)
        assert.equal(host.propertyReads, locked)
        assert.equal(host.result.realEstate.status, 'stale')
    } finally { host.close() }
})


test('Property reads start on reopen when the initial app state is unknown, and still pause in background', async () => {
    const saved = new Map()
    for (let opening = 0; opening < 2; opening++) {
        const host = await summaryHarness(saved, true)
        try {
            host.appState = null
            await host.flush()
            assert.equal(host.propertyReads, 1)
            assert.equal(host.result.realEstate.status, 'ready')
            assert.equal(host.result.realEstate.euroText, '90.909,09')
            assert.equal(host.result.total.partial, false)
            assert.equal(host.result.total.status, 'ready')
            await host.background('background')
            await host.advance(60000)
            assert.equal(host.propertyReads, 1)
            await host.background('active')
            assert.equal(host.propertyReads, 2)
            assert.equal(host.result.realEstate.status, 'ready')
        } finally { host.close() }
    }
})


test('Property balances never leak across wallet addresses or networks and late responses are discarded', async () => {
    const host = await summaryHarness(new Map(), true)
    try {
        await host.flush()
        host.fail.property = true
        await host.change(() => { host.wallet.ethereumAccount.address = 'T-other-wallet' })
        assert.equal(host.result.realEstate.euroText, '—')
        assert.deepEqual(host.result.realEstate.portfolio['my-properties'], [])
        host.fail.property = false
        await host.change(() => { host.configuration.network = 'mainnet' })
        assert.equal(host.result.realEstate.euroText, '0,00')
        assert.deepEqual(host.result.realEstate.portfolio['my-properties'], [])
        let resolve
        host.deferProperty = () => new Promise(done => { resolve = done })
        await host.change(() => { host.configuration.network = 'testnet' })
        await host.change(() => { host.wallet.activeWalletId = 'another-wallet' })
        resolve([host.propertySnapshot])
        await host.flush()
        assert.equal(host.result.realEstate.euroText, '—')
        assert.deepEqual(host.result.realEstate.portfolio['my-properties'], [])
        host.deferProperty = undefined
        host.propertySnapshot.balance = 0n
        await host.advance(15000)
        assert.equal(host.result.realEstate.euroText, '0,00')
        assert.deepEqual(host.result.realEstate.portfolio['my-properties'], [])
    } finally { host.close() }
})


test('last estate valuation survives reopening offline and contributes to refreshed crypto totals', async () => {
    const saved = new Map()
    const first = await summaryHarness(saved, true)
    let estate, total
    try {
        await first.flush()
        estate = first.result.realEstate.euroText
        total = first.result.total.euroText
    } finally { first.close() }
    const reopened = await summaryHarness(saved, true)
    try {
        reopened.fail = { property: true, bitcoin: true, usdt: true, xaut: true, market: true }
        await reopened.flush()
        assert.equal(reopened.result.realEstate.euroText, estate)
        assert.equal(reopened.result.realEstate.status, 'stale')
        assert.equal(reopened.result.total.euroText, total)
        assert.equal(reopened.result.total.notice, 'saldo non aggiornato, attendi qualche minuto')
        assert.equal(reopened.result.total.partial, false)
        reopened.fail = { property: true }
        reopened.quantity.bitcoin += 100000000n
        await reopened.advance(60000)
        assert.equal(reopened.result.realEstate.euroText, estate)
        assert.deepEqual(reopened.result.total.value, model.add(model.add(model.add(reopened.result.realEstate.value,
            reopened.result.bitcoin.euro), reopened.result.usdt.euro), reopened.result.xaut.euro))
        assert.equal(reopened.result.total.status, 'stale')
        reopened.fail.property = false
        reopened.propertySnapshot.balance = 0n
        await reopened.advance(60000)
        assert.equal(reopened.result.realEstate.euroText, '0,00')
        assert.equal(reopened.result.total.notice, '')
    } finally { reopened.close() }
    const zero = await summaryHarness(saved, true)
    try {
        zero.fail.property = true
        await zero.flush()
        assert.equal(zero.result.realEstate.euroText, '0,00')
        assert.equal(zero.result.total.notice, 'saldo non aggiornato, attendi qualche minuto')
    } finally { zero.close() }
})


test('missing Ethereum Property deployment keeps the BTC and USDT subtotal visible without certifying an estate zero', async () => {
    const host = await summaryHarness()
    try {
        host.property = { status: 'unavailable' }
        host.quantity.usdt = 0n
        await host.flush()
        assert.equal(host.result.realEstate.value, undefined)
        assert.equal(host.result.realEstate.euroText, '—')
        assert.equal(host.result.total.euroText, host.result.bitcoin.euroText)
        assert.equal(host.result.total.partial, true)
        assert.equal(host.result.total.notice, 'saldo non aggiornato, attendi qualche minuto')
        assert.equal(host.result.total.status, 'stale')
        const cached = model.restoreSummary([...host.saved.values()].at(-1))
        assert.equal(cached.total, undefined)
        host.property = { valueUsd: model.ratio(0n), status: 'ready', timestamp: Date.now() }
        await host.change(() => {})
        assert.equal(host.result.total.partial, false)
        assert.equal(host.result.total.euroText, host.result.bitcoin.euroText)
    } finally { host.close() }
})


test('crypto subtotal uses integer quantities and movements, retains stale data and never converts unknown assets to zero', () => {
    assert.equal(model.availableCryptoTotal(model.emptySummary()), undefined)
    const state = complete()
    state.usdt = { balanceStatus: 'unavailable', quoteStatus: 'unavailable' }
    state.bitcoin.quote.delta = model.ratio(10n)
    const result = model.availableCryptoTotal(state)
    assert.equal(model.formatRatio(result.value), model.formatRatio(model.calculateSummary({ ...state, usdt: { ...complete().usdt, quantity: 0n } }, model.ratio(0n)).bitcoin.euro))
    assert.deepEqual(result.movement.amount, model.ratio(state.bitcoin.quantity * 10n, 100000000n))
    assert.equal(result.status, 'ready')
    assert.equal(model.availableCryptoTotal(model.staleSummary(state)).status, 'stale')
})


test('Sepolia credits increase the XAUT display, euro value and portfolio total using 18-decimal balances', async () => {

    const host = await summaryHarness()
    try {
        await host.flush()
        const previous = host.result.total.value
        host.quantity.xaut = 1500000000000000000n
        await host.advance(15000)
        assert.equal(host.result.xaut.quantityText, '1,5 XAUT')
        assert.equal(host.result.xaut.decimals, 18)
        assert.equal(host.result.xaut.token, '0x699cfe8997d647d03325ef4bfd039d5bb0984a17')
        assert.equal(host.result.xaut.euroText, '3.300,00')
        assert.equal(host.result.xaut.status, 'ready')
        assert.deepEqual(host.result.total.value, model.add(previous, model.ratio(3300n)))
        assert.equal(host.result.xaut.variation, 'Mercato 24h: +10,00% +300,00 EUR')
        const quantity = host.result.xaut.quantityText
        const value = host.result.xaut.euroText
        host.fail.xaut = true
        await host.advance(15000)
        assert.equal(host.result.xaut.quantityText, quantity)
        assert.equal(host.result.xaut.euroText, value)
        assert.equal(host.result.xaut.balanceStatus, 'stale')
        await host.change(() => { host.wallet.activeWalletId = 'another-wallet' })
        assert.equal(host.result.xaut.quantityText, '— XAUT')
        assert.equal(host.result.xaut.euroText, '—')
        host.fail.xaut = false
        host.quantity.xaut = 0n
        await host.advance(30000)
        assert.equal(host.result.xaut.quantityText, '0 XAUT')
        assert.equal(host.result.xaut.euroText, '0,00')
    } finally { host.close() }
})


test('XAUT restores offline and mainnet reads the actual six-decimal contract', async () => {

    const saved = new Map()
    const host = await summaryHarness(saved)
    try {
        host.quantity.xaut = 2000000000000000000n
        await host.flush()
        assert.equal(host.result.xaut.euroText, '4.400,00')
    } finally { host.close() }
    const offline = await summaryHarness(saved)
    try {
        offline.fail = { bitcoin: true, usdt: true, xaut: true, market: true }
        await offline.flush()
        assert.equal(offline.result.xaut.quantityText, '2 XAUT')
        assert.equal(offline.result.xaut.euroText, '4.400,00')
        assert.equal(offline.result.xaut.status, 'stale')
        offline.quantity.xaut = 3000000n
        offline.fail.xaut = false
        await offline.change(() => { offline.configuration.network = 'mainnet' })
        assert.equal(offline.result.xaut.token.toLowerCase(), '0x68749665ff8d2d112fa859aa293f07a622782f38')
        assert.equal(offline.result.xaut.decimals, 6)
        assert.equal(offline.result.xaut.quantityText, '3 XAUT')
        assert.equal(offline.result.xaut.euroText, '—')
        offline.fail.market = false
        await offline.advance(60000)
        assert.equal(offline.result.xaut.euroText, '6.600,00')
    } finally { offline.close() }
})


test('XAUT valuation and cached total movement use its own decimals and invalidate on address changes', () => {

    const xaut = { address, token: 'xaut', decimals: 18, quantity: 1234567890123456789n, balanceAt: now, quoteAt: now,
        balanceStatus: 'ready', quoteStatus: 'ready', quote: { price: model.ratio(2200n), change: model.ratio(1n, 10n), delta: model.ratio(200n) } }
    const summary = model.calculateSummary({ ...complete(), xaut }, model.ratio(20n))
    assert.deepEqual(summary.xaut.euro, model.ratio(xaut.quantity * 2200n, 10n ** 18n))
    assert.deepEqual(summary.total, model.add(model.calculateSummary(complete(), model.ratio(20n)).total, summary.xaut.euro))
    assert.equal(summary.totalStatus, 'ready')
    const restored = model.restoreSummary(model.encodeSummary(summary))
    assert.equal(restored.xaut.quantity, xaut.quantity)
    assert.equal(restored.xaut.decimals, 18)
    assert.equal(restored.xaut.balanceStatus, 'stale')
    assert.deepEqual(restored.totalMovement, summary.totalMovement)
    const changed = model.verifySummaryAddress(restored, 'xaut', 'another-account')
    assert.equal(changed.xaut.quantity, undefined)
    assert.equal(changed.total, undefined)
    assert.equal(changed.totalMovement, undefined)
})


test('converting a direct Property holding to TAG preserves its value in the complete wallet total', async () => {

    const host = await summaryHarness(new Map(), true)
    try {
        await host.flush()
        const before = host.result.total.value
        const value = host.propertySnapshot.value
        host.propertySnapshot.balance /= 2n
        host.fundSnapshots = [{ address: '0x' + '4'.repeat(40), pool: '0x' + '3'.repeat(40), tag: 'ITA03A',
            balance: value / 2n, supply: value / 2n, value: value / 2n, decimals: 6, block: 1 }]
        await host.advance(15000)
        assert.deepEqual(host.result.total.value, before)
        assert.equal(host.result.total.status, 'ready')
        assert.equal(host.result.realEstate.portfolio['real-estate-funds'].length, 1)
        assert.equal(host.result.realEstate.portfolio['real-estate-funds'][0].tokenBalance, value / 2n)
        host.propertyPending = true
        await host.advance(15000)
        assert.equal(host.result.total.status, 'stale')
        assert.equal(host.result.total.notice, 'saldo non aggiornato, attendi qualche minuto')
        assert.deepEqual(host.result.total.value, before)
    } finally { host.close() }
})


test('free USDT and the LP valuation use the same liquidity snapshot rather than different polling blocks', async () => {
    const host = await summaryHarness()
    try {
        await host.flush()
        const liquidity = { pool: '0x' + '3'.repeat(40), tag: '0x' + '4'.repeat(40), usdt: address,
            account: host.wallet.ethereumAccount.address, category: 'ITA03A', block: 100,
            shares: 100n, totalLiquidity: 100n, reserveUSDT: 100000000n, reserveTAG: 100000000n,
            tagSupply: 1000000000n, tagValue: 1000000000n, balanceUSDT: 900000000n }
        await host.change(() => { host.property = { valueUsd: model.ratio(200n), status: 'ready', timestamp: Date.now(),
            liquidities: [liquidity], liquidityReady: true, liquidityAt: Date.now(), snapshots: [], funds: [] } })
        assert.equal(host.result.usdt.quantity, 900000000n)
        await host.advance(15000)
        assert.equal(host.result.usdt.quantity, 900000000n, 'An independent WDK balance poll cannot mix another block into the LP total')
        assert.equal(host.result.realEstate.portfolio['liquidity-mining'].length, 1)
        await host.change(() => { host.property.liquidityReady = false; host.property.status = 'stale' })
        assert.equal(host.result.usdt.balanceStatus, 'stale')
        assert.equal(host.result.total.status, 'stale')
    } finally { host.close() }
})


test('failed EUR quotes identify the cause of the stale real estate value and recover after five seconds', async () => {
    const host = await summaryHarness(new Map(), true)
    host.configuration.walletConfig.ethereum.pools = [{ address: '0x' + '3'.repeat(40), category: 'ITA03A', deploymentBlock: 1 }]
    try {
        await host.flush()
        assert.equal(host.result.realEstate.status, 'ready')
        const value = host.result.realEstate.euroText
        host.fail.market = true
        await host.advance(60000)
        assert.equal(host.result.realEstate.notice, 'Cambio EUR non aggiornato')
        assert.equal(host.result.realEstate.status, 'stale')
        assert.equal(host.result.realEstate.euroText, value)
        host.fail.market = false
        await host.advance(5000)
        assert.equal(host.result.realEstate.status, 'ready')
        assert.equal(host.result.realEstate.notice, '')
    } finally { host.close() }
})


test('market failures back off to thirty seconds and return to the normal interval after recovery', async () => {
    const time = clock(), gate = { busy: false }, updates = []
    let failing = true
    const read = async () => {
        if (failing) throw new Error('Temporarily offline')
        return { bitcoin: quote(100), usdt: quote(1) }
    }
    const stop = market.observeSummaryMarket(read, value => updates.push(value), gate, time.schedule, time.cancel)
    try {
        for (let i = 0; i < 10; i++) await Promise.resolve()
        for (const delay of [5000, 10000, 20000, 30000]) {
            assert.equal([...time.timers.values()][0].delay, delay)
            await time.next()
        }
        failing = false
        await time.next()
        assert.ok(updates.at(-1)?.usdt)
        assert.equal([...time.timers.values()][0].delay, 60000)
    } finally { stop() }
})
