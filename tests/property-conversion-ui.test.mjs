import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { loadTypescript } from './helpers/load-typescript.mjs'


const model = await loadTypescript(new URL('../runtime/propertyConversion.ts', import.meta.url))
const { sepoliaConversionDeployments } = await loadTypescript(new URL('../runtime/ethereumDeployments.ts', import.meta.url))
const addressValidation = await loadTypescript(new URL('../frontend/ethereumAddress.ts', import.meta.url))
const parsing = await loadTypescript(new URL('../frontend/sellAmount.ts', import.meta.url))
const deployed = { ...sepoliaConversionDeployments[0], usdt: '0xd077A400968890Eacc75cdc901F0356c943e4fDb' }
const property = '0x9C2A46E7eD767C7bb6f7A5fF59a1F044B9f4210f'
const address = '0xF692ff3297BC7f9a9D6b20Df10EE7dE97af5F492'
const hash = '0x' + 'a'.repeat(64)
const source = await readFile(new URL('../frontend/usePropertyConversion.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } })


function harness(journal = new Map()) {

    const slots = [], timers = new Map(), listeners = new Set()
    const original = { setTimeout, clearTimeout, now: Date.now }
    let time = 1000, cursor = 0, dirty = true, effects = [], result
    const settings = { sends: 0, quotes: 0, status: 'pending', success: undefined, defer: undefined, included: false, reads: [], sentCalls: [] }
    const state = { property, pool: deployed.pool, tag: deployed.tag, category: 'ITA03A', balance: 20000000000000n,
        supply: 20000000000000n, value: 500000000000n, tagSupply: 0n, tagValue: 0n, deposited: 0n, allowance: 0n }
    const wallet = { activeWalletId: 'wallet', walletStatus: 'UNLOCKED', configurationError: null,
        ethereumAccount: { address, account: {} }, ethereum: {
            getAddress: async () => wallet.ethereumAccount.address,
            quoteSendTransaction: async () => { settings.quotes++; return { fee: 100n } },
            getTokenBalance: async () => 1000n,
            sendTransaction: async (calls, cap, beforeSend) => { beforeSend?.(); settings.sends++; settings.sentCalls.push(calls); return { hash, fee: 100n } },
            getTransaction: async () => ({ hash, transactionHash: '0x' + 'b'.repeat(64), finality: settings.status, success: settings.success })
        } }
    const configuration = { network: 'testnet', walletConfig: { ethereum: { provider: 'https://rpc.example', usdtAddress: deployed.usdt,
        pools: [{ address: deployed.pool, category: 'ITA03A', deploymentBlock: deployed.deploymentBlock }] } } }
    const props = { visible: true, route: true, property: { address: property, code: 'ITA03A', tokenBalance: state.balance,
        tokenSupply: state.supply, propertyValue: state.value }, category: 'ITA03A', amount: '90', propertyReady: true }
    const hooks = {
        useState(initial) {
            const index = cursor++
            slots[index] ??= { value: typeof initial === 'function' ? initial() : initial }
            return [slots[index].value, update => {
                const value = typeof update === 'function' ? update(slots[index].value) : update
                if (value !== slots[index].value) { slots[index].value = value; dirty = true }
            }]
        },
        useRef(initial) { const index = cursor++; slots[index] ??= { current: initial }; return slots[index] },
        useMemo(create, deps) {
            const index = cursor++, previous = slots[index]
            if (!previous || deps.some((value, i) => value !== previous.deps[i])) slots[index] = { deps, value: create() }
            return slots[index].value
        },
        useEffect(run, deps) {
            const index = cursor++, previous = slots[index]
            if (!previous || deps.some((value, i) => value !== previous.deps[i])) effects.push(() => {
                previous?.cleanup?.()
                slots[index] = { deps, cleanup: run() }
            })
        }
    }
    const dependencies = {
        react: hooks,
        'react-native': { AppState: { currentState: 'active', addEventListener: (_, listener) => {
            listeners.add(listener); return { remove: () => listeners.delete(listener) }
        } } },
        '../runtime/useRothbitWallet': { useRothbitWallet: () => wallet },
        '../runtime/RothbitWdkProvider': { useWalletConfiguration: () => configuration },
        '../runtime/walletConfig': { resolveSummaryUsdt: async () => ({ address: deployed.usdt, decimals: 6 }) },
        '../runtime/summaryMarket': { fetchSummaryMarket: async () => ({ usdt: { price: { numerator: 9n, denominator: 10n } } }) },
        '../runtime/sendTransactionJournal': { sendTransactionJournal: journal },
        '../runtime/propertyConversion': { ...model,
            createPropertyConversion: options => model.createPropertyConversion({ ...options,
                readConfirmation: async () => settings.included ? '0x' + 'c'.repeat(64) : null }),
            readConversionState: async (network, account, selectedProperty) => {
                settings.reads.push(selectedProperty)
                if (settings.defer) return settings.defer(selectedProperty)
                if (selectedProperty.toLowerCase() !== state.property.toLowerCase()) throw new model.PropertyUnavailableError()
                return { ...state }
            } },
        './ethereumAddress': addressValidation,
        './sellAmount': parsing
    }
    const exports = {}
    new Function('require', 'exports', outputText)(name => dependencies[name], exports)
    globalThis.setTimeout = (fn, delay) => { const id = {}; timers.set(id, { fn, due: time + delay }); return id }
    globalThis.clearTimeout = id => timers.delete(id)
    Date.now = () => time
    const render = () => {
        for (let count = 0; count < 30; count++) {
            dirty = false; cursor = 0; effects = []
            result = exports.usePropertyConversion(props)
            effects.forEach(effect => effect())
            if (!dirty) return
        }
        assert.fail('Hook failed to settle')
    }
    const flush = async () => { for (let i = 0; i < 35; i++) { await Promise.resolve(); render() } }
    render()
    return { props, wallet, configuration, settings, state, journal, render, flush,
        async reloadController() {
            const previous = dependencies['../runtime/propertyConversion'].createPropertyConversion
            dependencies['../runtime/propertyConversion'].createPropertyConversion = options => previous(options)
            await flush()
        },
        get result() { return result },
        async advance(delay) {
            const target = time + delay
            for (;;) {
                const next = [...timers].filter(([, timer]) => timer.due <= target).sort((a, b) => a[1].due - b[1].due)[0]
                if (!next) break
                const [id, timer] = next
                timers.delete(id); time = timer.due; timer.fn(); await flush()
            }
            time = target; await flush()
        },
        async background(active) { listeners.forEach(listener => listener(active)); await flush() },
        close() {
            slots.forEach(slot => slot.cleanup?.())
            globalThis.setTimeout = original.setTimeout; globalThis.clearTimeout = original.clearTimeout; Date.now = original.now
        }
    }
}


test('editing never prepares automatically; an explicit request shows the quote before confirmation', async () => {

    const app = harness()
    try {
        await app.advance(60000)
        assert.equal(app.result.quote, null)
        assert.equal(app.result.estimatedTAG, 100000000n)
        assert.equal(app.settings.quotes, 0)
        app.props.amount = '100'
        await app.flush(); await app.advance(1000)
        assert.equal(app.result.quote, null)
        assert.equal(app.result.estimatedTAG, 111111111n)
        assert.equal(app.settings.quotes, 0)
        app.props.amount = '90'
        await app.flush()
        app.result.updateQuote()
        await app.flush()
        assert.equal(app.result.quote.netTAG, 100000000n)
        assert.equal(app.settings.sends, 0)
        const count = app.settings.quotes
        app.props.amount = '100'
        await app.flush(); await app.advance(1000)
        assert.equal(app.result.quote, null)
        assert.equal(app.settings.quotes, count)
        app.props.amount = '90'
        await app.flush()
        assert.equal(app.result.quote, null)
        app.result.updateQuote()
        await app.flush()
        const requests = app.settings.quotes
        await app.advance(60000)
        assert.equal(app.result.quote, null, 'Expiry hides the card without requesting a new quote')
        assert.equal(app.result.quoteExpired, true)
        assert.equal(app.settings.quotes, requests)
        await app.result.submit()
        assert.equal(app.settings.sends, 0)
        app.result.updateQuote()
        await app.flush()
        assert.equal(app.result.quoteExpired, false)
        await app.result.submit(); await app.flush()
        assert.equal(app.settings.sends, 1)
        assert.equal(app.result.record.status, 'pending')
        app.settings.status = 'confirmed'; app.settings.success = true
        await app.advance(15000)
        assert.equal(app.result.record.status, 'pending')
        app.settings.included = true
        await app.advance(15000)
        assert.equal(app.result.record.status, 'confirmed')
    } finally { app.close() }
})


test('mismatched category, mainnet, lock and stale property balances prevent quote preparation', async () => {

    for (const change of [app => { app.props.category = 'ita03a' }, app => { app.configuration.network = 'mainnet' },
        app => { app.wallet.walletStatus = 'LOCKED' }, app => { app.props.propertyReady = false }, app => { app.props.route = false }]) {
        const app = harness()
        try {
            change(app); await app.flush()
            app.result.updateQuote()
            await app.flush(); await app.advance(400)
            assert.equal(app.result.ready, false)
            assert.equal(app.result.quote, null)
            assert.equal(app.result.estimatedTAG, null)
            assert.equal(app.settings.quotes, 0)
            assert.equal(app.settings.sends, 0)
        } finally { app.close() }
    }
})


test('late estimates cannot overwrite a new input and estimating never asks WDK for a fee', async () => {

    const app = harness()
    try {
        await app.advance(250)
        assert.equal(app.result.estimatedTAG, 100000000n)
        let resolve
        app.settings.defer = () => new Promise(done => { resolve = done })
        app.props.amount = '100'
        await app.flush(); await app.advance(250)
        app.props.amount = '180'
        await app.flush()
        resolve({ ...app.state })
        await app.flush()
        assert.equal(app.result.estimatedTAG, null)
        app.settings.defer = undefined
        await app.advance(250)
        assert.equal(app.result.estimatedTAG, 200000000n)
        assert.equal(app.result.quote, null)
        assert.equal(app.settings.quotes, 0)
        assert.equal(app.settings.sends, 0)
        app.props.amount = '500001'
        await app.flush(); await app.advance(250)
        assert.equal(app.result.estimatedTAG, null)
        assert.equal(app.settings.quotes, 0)
    } finally { app.close() }
})


test('changing selections discards late previews and a background session cannot submit an old quote', async () => {

    const app = harness()
    try {
        let resolve
        app.settings.defer = () => new Promise(done => { resolve = done })
        app.result.updateQuote()
        await app.flush()
        app.props.category = 'ITA04A'
        await app.flush()
        resolve({ ...app.state })
        await app.flush()
        assert.equal(app.result.quote, null)
        app.settings.defer = undefined; app.props.category = 'ITA03A'
        await app.flush(); await app.advance(400)
        assert.equal(app.result.quote, null)
        app.result.updateQuote()
        await app.flush()
        const old = app.result
        await app.background('background')
        await old.submit(); await app.flush()
        assert.equal(app.settings.sends, 0)
        assert.equal(app.result.quote, null)
    } finally { app.close() }
})


test('reloading the controller preserves a completed exchange after its first confirmation', async () => {

    const app = harness()
    try {
        app.result.updateQuote(); await app.flush()
        await app.result.submit(); await app.flush()
        app.settings.status = 'confirmed'; app.settings.success = true; app.settings.included = true
        await app.advance(15000)
        assert.equal(app.result.record.status, 'confirmed')
        await app.reloadController()
        assert.equal(app.result.record.status, 'confirmed')
        assert.equal(app.settings.sends, 1)
    } finally { app.close() }
})


test('pending conversion remains visible after reopening with different selections and controller recreation', async () => {

    const journal = new Map()
    const first = harness(journal)
    try {
        first.result.updateQuote()
        await first.flush()
        await first.result.submit(); await first.flush()
        first.props.visible = false; first.props.route = false
        await first.flush()
        first.props.visible = true
        await first.flush()
        assert.equal(first.result.record.hash, hash)
        assert.equal(first.result.quote, null)
        first.result.reset(); await first.flush()
        assert.equal(first.result.record.status, 'pending')
    } finally { first.close() }
    const reopened = harness(journal)
    try {
        await reopened.advance(400)
        assert.equal(reopened.result.record.hash, hash)
        assert.equal(reopened.settings.sends, 0)
        assert.equal(reopened.settings.quotes, 0)
        reopened.settings.success = true; reopened.settings.status = 'confirmed'
        await reopened.advance(15000)
        assert.equal(reopened.result.record.status, 'pending')
        reopened.settings.included = true
        await reopened.advance(15000)
        assert.equal(reopened.result.record.status, 'confirmed')
    } finally { reopened.close() }
})


test('the destination selector stores the exact on-chain category without the display prefix', async () => {

    const screen = await readFile(new URL('../frontend/RothbitWalletScreen.tsx', import.meta.url), 'utf8')
    const handler = screen.match(/const selectSwapRealEstateCategory = [\s\S]*?\n  }/)?.[0]
    const code = ts.transpileModule(handler, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText
    let selected
    const select = new Function('swapRealEstateSelections', 'DEFI_MARKET_PLACES', 'DEFI_MARKET_COUNTRIES', 'updateSwapRealEstateSelection',
        'setOpenSwapSelector', 'setOpenSwapMarketSelector', 'setSwapAmount', 'setSwapValidationMessage', code + '; return selectSwapRealEstateCategory;')(
        { to: { marketCountry: 'italy', marketPlace: 'lombardia' } }, [{ id: 'lombardia', code: '03' }], [{ id: 'italy', code: 'ITA' }],
        (_, selection) => { selected = selection }, () => {}, () => {}, () => {}, () => {})
    select('to', { id: 'residential', code: 'A' })
    assert.equal(selected.marketCode, 'ITA03A')
})



function redeem(app) {

    Object.assign(app.state, { balance: 100000000n, tagSupply: 100000000n, tagValue: 100000000n,
        deposited: 4000000000n, poolPropertyBalance: 4000000000n })
    app.props.direction = 'tag-to-property'
    app.props.fund = { address: deployed.tag, pool: deployed.pool, code: deployed.category, tokenBalance: app.state.balance,
        tokenSupply: app.state.tagSupply, fundValue: app.state.tagValue }
    app.props.property = undefined
    app.props.propertyAddress = property
}


test('the reverse route estimates EUR without preparing fees, then requires the same two explicit actions', async () => {

    const app = harness()
    try {
        redeem(app)
        await app.flush(); await app.advance(250)
        assert.deepEqual(app.result.estimatedEuro, { numerator: 90n, denominator: 1n })
        assert.equal(app.result.quote, null)
        assert.equal(app.settings.quotes, 0)
        app.result.updateQuote(); await app.flush()
        assert.equal(app.result.quote.direction, 'tag-to-property')
        assert.equal(app.result.quote.propertyAmount, 4000000000n)
        assert.equal(app.settings.sends, 0)
        app.props.fund = { ...app.props.fund, tokenBalance: 99999999n }
        await app.flush()
        assert.equal(app.result.quote, null, 'A portfolio refresh invalidates the approved quote')
        app.result.updateQuote(); await app.flush()
        await app.result.submit(); await app.flush()
        assert.equal(app.settings.sends, 1)
        assert.equal(app.result.record.direction, 'tag-to-property')
        app.props.direction = 'property-to-tag'; app.props.route = false
        await app.flush()
        assert.equal(app.result.record.direction, 'tag-to-property')
        assert.equal(app.result.quote, null)
    } finally { app.close() }
})


test('reverse availability requires a possessed verified ITA03A fund, valid destination and current balances', async () => {

    for (const change of [app => { app.props.fund = undefined }, app => { app.props.propertyAddress = 'invalid' },
        app => { app.props.fund = { ...app.props.fund, address: property } },
        app => { app.props.fund = { ...app.props.fund, pool: property } },
        app => { app.props.category = 'ita03a' }, app => { app.props.category = 'ITA04A' },
        app => { app.configuration.network = 'mainnet' }, app => { app.props.propertyReady = false },
        app => { app.wallet.walletStatus = 'LOCKED' }]) {
        const app = harness()
        try {
            redeem(app); change(app)
            await app.flush(); await app.advance(400)
            assert.equal(app.result.ready, false)
            assert.equal(app.result.estimatedEuro, null)
            app.result.updateQuote(); await app.flush()
            assert.equal(app.settings.quotes, 0)
            assert.equal(app.settings.sends, 0)
        } finally { app.close() }
    }
})


test('late reverse estimates and approved quotes disappear when the destination changes or the app backgrounds', async () => {

    const app = harness()
    try {
        redeem(app); await app.flush()
        let resolve
        app.settings.defer = () => new Promise(done => { resolve = done })
        await app.advance(250)
        app.props.propertyAddress = address
        await app.flush()
        resolve({ ...app.state }); await app.flush()
        assert.equal(app.result.estimatedEuro, null)
        app.props.propertyAddress = property; app.settings.defer = undefined
        await app.flush()
        app.result.updateQuote(); await app.flush()
        const approved = app.result
        await app.background('background')
        await approved.submit(); await app.flush()
        assert.equal(app.settings.sends, 0)
        assert.equal(app.result.quote, null)
    } finally { app.close() }
})


test('an unknown destination has no estimate or fee quote, even when another Property is owned', async () => {

    const app = harness()
    try {
        redeem(app)
        app.props.property = { address: property, code: 'ITA03A' }
        app.props.propertyAddress = address
        app.props.amount = ''
        await app.flush(); await app.advance(250)
        assert.equal(app.result.error, 'indirizzo immobile non disponibile')
        assert.equal(app.result.ready, false)
        assert.equal(app.result.quote, null)
        assert.equal(app.result.estimatedEuro, null)
        assert.equal(app.settings.reads.at(-1), address)
        app.result.updateQuote(); await app.flush()
        assert.equal(app.settings.quotes, 0)
        assert.equal(app.settings.sends, 0)
        app.props.propertyAddress = property; app.props.amount = '90'
        await app.flush(); await app.advance(250)
        assert.equal(app.result.error, '')
        app.result.updateQuote(); await app.flush()
        assert.equal(app.result.quote.property, property)
        await app.result.submit(); await app.flush()
        const call = app.settings.sentCalls[0].at(-1)
        assert.equal(model.conversionAbi.parseTransaction(call).args[0], property)
    } finally { app.close() }
})


test('zero deposited collateral hides the quote and editing the address prevents an old confirmation', async () => {

    const app = harness()
    try {
        redeem(app); await app.flush()
        app.result.updateQuote(); await app.flush()
        const approved = app.result
        app.props.propertyAddress = address
        await app.flush()
        assert.equal(app.result.quote, null)
        await approved.submit(); await app.flush()
        assert.equal(app.settings.sends, 0)
        app.props.propertyAddress = property; app.state.deposited = 0n
        await app.flush(); await app.advance(250)
        assert.equal(app.result.error, 'indirizzo immobile non disponibile')
        assert.equal(app.result.estimatedEuro, null)
        const quotes = app.settings.quotes
        app.result.updateQuote(); await app.flush()
        assert.equal(app.settings.quotes, quotes)
        assert.equal(app.result.quote, null)
    } finally { app.close() }
})


test('a deposited destination distinct from the owned Property is used unchanged in the transaction', async () => {

    const app = harness()
    try {
        redeem(app)
        app.props.property = { address: property, code: 'ITA03A' }
        app.state.property = address
        app.props.propertyAddress = address
        await app.flush(); await app.advance(250)
        app.result.updateQuote(); await app.flush()
        assert.equal(app.result.quote.property, address)
        await app.result.submit(); await app.flush()
        const parsed = model.conversionAbi.parseTransaction(app.settings.sentCalls[0].at(-1))
        assert.equal(parsed.name, 'TAGtoProperty')
        assert.equal(parsed.args[0], address)
        assert.ok(app.settings.reads.every(selected => selected === address))
    } finally { app.close() }
})


test('the first canonical confirmation immediately requests a portfolio refresh, without another block', async () => {
    const app = harness()
    let refreshes = 0
    app.props.onConfirmed = () => refreshes++
    try {
        await app.flush()
        app.result.updateQuote(); await app.flush()
        await app.result.submit(); await app.flush()
        assert.equal(refreshes, 0)
        app.settings.status = 'confirmed'; app.settings.success = true
        await app.advance(15000)
        assert.equal(refreshes, 0, 'Bundling alone does not prove successful inclusion')
        app.settings.included = true
        await app.advance(15000)
        assert.equal(app.result.record.status, 'confirmed')
        assert.equal(refreshes, 1)
        await app.advance(30000)
        assert.equal(refreshes, 1, 'A completed operation triggers exactly one refresh')
    } finally { app.close() }
})
