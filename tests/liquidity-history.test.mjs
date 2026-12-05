import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { loadTypescript } from './helpers/load-typescript.mjs'

const history = await loadTypescript(new URL('../runtime/liquidityHistory.ts', import.meta.url))
const model = await loadTypescript(new URL('../runtime/liquidity.ts', import.meta.url))
const { sepoliaITA03A: deployed } = await loadTypescript(new URL('../runtime/ethereumDeployments.ts', import.meta.url))
const { ratio, formatRatio } = await loadTypescript(new URL('../frontend/walletSummary.ts', import.meta.url))
const account = '0x1111111111111111111111111111111111111111'
const blockHash = '0x' + 'a'.repeat(64), transaction = '0x' + 'b'.repeat(64)
const first = deployed.deploymentBlock
const state = { ...deployed, account, block: first + 2, reserveUSDT: 110000000n, reserveTAG: 110000000n,
    shares: 100n, totalLiquidity: 100n, tagSupply: 100000000n, tagValue: 100000000n }
const movement = (action, shares, euro, block = first, index = 0) => ({ action, shares: String(shares), euro: [String(euro), '1'], block, index,
    hash: blockHash, transaction, usdt: '100000000', tag: '100000000', timestamp: 1800000000000 })


test('rendimento EUR usa il costo storico e il cambio attuale soltanto per la posizione attuale', () => {
    const result = history.liquidityReturn(state, [movement('add', 100, 180)], ratio(9n, 10n))
    assert.equal(formatRatio(result.deposited), '180,00')
    assert.equal(formatRatio(result.gain), '18,00')
    assert.equal(formatRatio(result.percent), '10,00')
    const loss = history.liquidityReturn(state, [movement('add', 100, 240)], ratio(1n))
    assert.equal(formatRatio(loss.gain), '-20,00')
    assert.equal(formatRatio(loss.percent), '-8,33')
})

test('ritiri parziali e nuovi versamenti non vengono scambiati per perdite o interessi', () => {
    const movements = [movement('add', 100, 180), movement('remove', 50, 100, first + 1, 1), movement('add', 50, 110, first + 2, 2)]
    const result = history.liquidityReturn(state, movements.reverse(), ratio(1n))
    assert.equal(formatRatio(result.gain), '30,00')
    assert.equal(formatRatio(result.deposited), '290,00')
    assert.equal(formatRatio(result.withdrawn), '100,00')
    assert.equal(formatRatio(result.percent), '10,34')
})

test('ritiro completo e nuova posizione conservano il risultato storico realizzato', () => {
    const result = history.liquidityReturn(state, [movement('add', 100, 180), movement('remove', 100, 200, first + 1, 1), movement('add', 100, 210, first + 2, 2)], ratio(1n))
    assert.equal(formatRatio(result.gain), '30,00')
    assert.throws(() => history.liquidityReturn(state, [], ratio(1n)), /incompleto/)
    assert.throws(() => history.liquidityReturn(state, [movement('remove', 100, 200)], ratio(1n)), /incompleto/)
    assert.throws(() => history.liquidityReturn(state, [movement('add', 100, 180), movement('add', 100, 180)], ratio(1n)), /incoerente/)
    assert.throws(() => history.liquidityReturn(state, [movement('add', 100, 180, state.block + 1)], ratio(1n)), /incoerente/)
})

test('cambio storico sceglie una candela già chiusa, rifiuta prezzi futuri, vecchi o assenti', () => {
    const time = 1800000000000, minute = Math.floor(time / 60000) * 60000
    const result = history.historicalEuro([[minute, 1, 4], [minute - 60000, 1, 2], [minute - 120000, 1, 3]], time)
    assert.deepEqual(result, ratio(1n, 2n))
    for (const data of [[], [[minute, 1, 2]], [[minute - 90000000, 1, 2]], [[minute - 60000, 1, 0]], ['error', 100, 'rate limit']]) {
        assert.throws(() => history.historicalEuro(data, time), /non disponibile/)
    }
})

test('cache rifiuta dati corrotti e conserva rapporti esatti senza Number', () => {
    const saved = { version: 1, block: state.block, hash: blockHash, pageSize: 10, movements: [movement('add', 100, 180)] }
    assert.deepEqual(history.restoreLiquidityHistory(JSON.stringify(saved)), saved)
    for (const mutation of [{ hash: 'bad' }, { block: -1 }, { pageSize: 0 }, { movements: [{ ...saved.movements[0], euro: ['1', '0'] }] }]) {
        assert.deepEqual(history.restoreLiquidityHistory(JSON.stringify({ ...saved, ...mutation })), history.restoreLiquidityHistory())
    }
})

function reader({ removed = false, wrongAccount = false, priceMissing = false, badHash = false, wrongChain = false, wrongSnapshotHash = false, shares = 100n } = {}) {
    let prices = 0, calls = [], checkpoints = []
    const snapshot = { ...state, shares, blockHash: wrongSnapshotHash ? '0x' + 'e'.repeat(64) : blockHash }
    const configuration = { ethereum: { provider: 'https://rpc.example', usdtAddress: deployed.usdt,
        pools: [{ address: deployed.pool, category: deployed.category, deploymentBlock: first }] } }
    const log = { address: deployed.pool, blockNumber: '0x' + first.toString(16), blockHash: badHash ? '0x' + 'c'.repeat(64) : blockHash,
        transactionHash: transaction, logIndex: '0x0', removed,
        ...model.liquidityAbi.encodeEventLog(model.liquidityAbi.getEvent('LiquidityAdded'), [wrongAccount ? deployed.pool : account, 100000000n, 100000000n, 100n]) }
    const fetcher = async (url, options) => {
        if (url.includes('bitfinex')) {
            prices++
            assert.match(url, /trade:1m:tEURUST/)
            const end = Number(new URL(url).searchParams.get('end'))
            return { ok: true, json: async () => priceMissing ? [] : [[end, 1, 2]] }
        }
        const { method, params } = JSON.parse(options.body); calls.push({ method, params })
        let result, error
        if (method === 'eth_chainId') result = wrongChain ? '0x1' : '0xaa36a7'
        else if (method === 'eth_getBlockByNumber') result = { number: params[0], hash: blockHash, timestamp: '0x' + (1800000000).toString(16) }
        else if (method === 'eth_getLogs') {
            const from = Number(BigInt(params[0].fromBlock)), to = Number(BigInt(params[0].toBlock))
            if (to - from + 1 > 2) error = { message: 'up to a 2 block range', code: -32600 }
            else result = from <= first && to >= first ? [log] : []
            assert.equal(params[0].address, deployed.pool)
            assert.equal(params[0].topics[1], '0x' + account.slice(2).padStart(64, '0'))
        } else if (method === 'eth_call') {
            const data = model.liquidityAbi.parseTransaction({ data: params[0].data })
            assert.equal(params[0].to, deployed.tag)
            assert.equal(params[1], log.blockNumber)
            result = model.liquidityAbi.encodeFunctionResult(data.name, [100000000n])
        } else throw new Error(method)
        return { ok: !error, status: error ? 400 : 200, json: async () => ({ result, error }) }
    }
    return { calls, checkpoints, prices: () => prices, snapshot,
        read: (saved = history.restoreLiquidityHistory()) => history.readLiquidityHistory(snapshot, 'testnet', configuration, saved,
            value => checkpoints.push(value), new AbortController().signal, fetcher) }
}

test('lettura storica pagina secondo il provider, usa NAV storico e controlla account, pool e quote', async () => {
    const fixture = reader(), result = await fixture.read()
    assert.equal(result.block, state.block)
    assert.equal(result.pageSize, 2)
    assert.equal(result.movements.length, 1)
    assert.deepEqual(result.movements[0].euro, ['100', '1'])
    assert.equal(fixture.prices(), 1)
    assert.ok(fixture.checkpoints.length)
    const again = await fixture.read(result)
    assert.deepEqual(again.movements, result.movements)
    assert.equal(fixture.prices(), 1, 'stesso blocco canonico riusa il cambio storico')
})

test('dati mancanti o non canonici non producono un rendimento zero', async () => {
    for (const options of [{ removed: true }, { wrongAccount: true }, { priceMissing: true }, { badHash: true }, { wrongChain: true }, { wrongSnapshotHash: true }, { shares: 200n }]) {
        await assert.rejects(reader(options).read())
    }
})

test('riorganizzazione invalida il checkpoint storico e rilegge dal deployment', async () => {
    const fixture = reader()
    const stale = { version: 1, block: state.block, hash: '0x' + 'd'.repeat(64), pageSize: 2, movements: [] }
    const result = await fixture.read(stale)
    assert.equal(result.movements.length, 1)
    assert.equal(fixture.calls.find(item => item.method === 'eth_getLogs').params[0].fromBlock, '0x' + first.toString(16))
})

test('riepilogo mostra rendimento, perdita e stato storico senza importi simulati', async () => {
    const code = ts.transpileModule(await readFile(new URL('../frontend/LiquidityPosition.tsx', import.meta.url), 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React }
    }).outputText
    let movements = [movement('add', 100, 240)], error = false
    const react = { createElement: (type, props, ...children) => ({ type, props, children }), useState: () => [true, () => {}] }
    const exports = {}
    const require = name => ({ './useResponsiveStyles': { useResponsiveStyles: styles => styles }, react, 'react-native': { View: 'View', Text: 'Text', TextInput: 'TextInput', Pressable: 'Pressable', StyleSheet: { create: x => x } },
        'expo-linear-gradient': { LinearGradient: 'Gradient' }, './LiquidityPercentSlider': { LiquidityPercentSlider: 'Slider' }, './walletSummary': { formatRatio, quantityText: n => n?.toString() ?? '—' },
        '../runtime/liquidity': model, '../runtime/liquidityHistory': history,
        '../runtime/useLiquidityHistory': { useLiquidityHistory: () => ({ history: movements ? { movements } : undefined, error }) }
    })[name]
    new Function('require', 'exports', code)(require, exports)
    const render = (snapshots = [state]) => JSON.stringify(exports.LiquidityPosition({ snapshots, selected: state.pool, ready: true, price: ratio(1n), onSelect() {}, removeButton: 'Rimuovi' }))
    let tree = render()
    assert.match(tree, /Rendimento totale/)
    assert.match(tree, /-20,00 EUR/)
    assert.doesNotMatch(tree, /Come viene calcolato|Versamenti: /)
    assert.doesNotMatch(tree, /Slider/)
    assert.match(tree, /Rimuovi/)
    movements = undefined; error = true
    tree = render()
    assert.match(tree, /Storico temporaneamente non disponibile/)
    assert.doesNotMatch(tree, /-20,00 EUR/)
    tree = render([{ ...state, shares: 0n, reserveUSDT: 0n, reserveTAG: 0n, totalLiquidity: 0n }])
    assert.match(tree, /0,00/)
    assert.match(tree, /Rimuovi/)
    assert.doesNotMatch(tree, /Non hai posizioni di liquidità|Storico temporaneamente non disponibile/)
})


test('barra percentuale segue trascinamento, limiti e azioni accessibili', async () => {
    const source = await readFile(new URL('../frontend/LiquidityPercentSlider.tsx', import.meta.url), 'utf8')
    const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText
    let handlers, last
    const sliding = []
    const react = { createElement: (type, props, ...children) => ({ type, props, children }), useRef: value => ({ current: value }), useMemo: fn => fn() }
    const native = { View: 'View', Text: 'Text', StyleSheet: { create: x => x }, PanResponder: { create: value => { handlers = value; return { panHandlers: {} } } } }
    const exports = {}
    new Function('require', 'exports', code)(name => name === './useResponsiveStyles' ? { useResponsiveStyles: styles => styles } : name === 'react' ? react : native, exports)
    const tree = exports.LiquidityPercentSlider({ percent: '50', onPercent: value => { last = value }, onSlidingChange: value => sliding.push(value) })
    const bar = tree.children.find(item => item.props?.accessibilityRole === 'adjustable')
    bar.props.onLayout({ nativeEvent: { layout: { width: 224 } } })
    handlers.onPanResponderGrant({ nativeEvent: { locationX: 112 } })
    assert.equal(last, '50')
    handlers.onPanResponderMove({}, { dx: 50 })
    assert.equal(last, '75')
    handlers.onPanResponderMove({}, { dx: 1000 })
    assert.equal(last, '100')
    handlers.onPanResponderMove({}, { dx: -1000 })
    assert.equal(last, '0')
    handlers.onPanResponderRelease()
    assert.deepEqual(sliding, [true, false])
    handlers.onPanResponderGrant({ nativeEvent: { locationX: 112 } })
    handlers.onPanResponderTerminate()
    assert.deepEqual(sliding, [true, false, true, false])
    bar.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } })
    assert.equal(last, '51')
    bar.props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } })
    assert.equal(last, '49')
})


test('selezione ritiro precede il preventivo e Continua richiede un importo valido e aggiornato', async () => {
    const source = await readFile(new URL('../frontend/LiquidityWithdrawAmount.tsx', import.meta.url), 'utf8')
    const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText
    const react = { createElement: (type, props, ...children) => ({ type, props, children }), useState: () => [false, () => {}], useEffect() {} }
    const native = { Modal: 'Modal', View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView', StyleSheet: { create: x => x } }
    const exports = {}, dependencies = { './useResponsiveStyles': { useResponsiveStyles: styles => styles }, react, 'react-native': native, 'expo-linear-gradient': { LinearGradient: 'Gradient' },
        './LiquidityPercentSlider': { LiquidityPercentSlider: 'Slider' }, './walletSummary': { formatRatio }, '../runtime/liquidity': model }
    new Function('require', 'exports', code)(name => dependencies[name], exports)
    let continued = 0, percent = '50'
    const render = (ready = true) => exports.LiquidityWithdrawAmount({ visible: true, snapshot: state, percent, onPercent() {}, price: ratio(1n), ready,
        onClose() {}, onContinue() { continued++ } })
    const find = (node, predicate) => {
        if (!node || typeof node !== 'object') return
        if (predicate(node)) return node
        for (const child of node.children ?? []) { const found = find(child, predicate); if (found) return found }
    }
    let tree = render()
    assert.match(JSON.stringify(tree), /110,00/)
    assert.ok(find(tree, node => node.type === 'Slider'))
    let button = find(tree, node => node.props?.accessibilityLabel === 'Continua al riepilogo del ritiro')
    assert.equal(button.props.disabled, false)
    button.props.onPress(); assert.equal(continued, 1)
    percent = '0'; tree = render()
    button = find(tree, node => node.props?.accessibilityLabel === 'Continua al riepilogo del ritiro')
    assert.equal(button.props.disabled, true)
    button.props.onPress(); assert.equal(continued, 1)
    percent = '50'; tree = render(false)
    button = find(tree, node => node.props?.accessibilityLabel === 'Continua al riepilogo del ritiro')
    assert.equal(button.props.disabled, true)
    button.props.onPress(); assert.equal(continued, 1)
    assert.doesNotMatch(source, /useLiquidity\(/, 'la selezione non richiede il preventivo e non firma operazioni')
})
