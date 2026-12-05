import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { sendResultPresentation } = await loadTypescript(new URL('../frontend/sendResult.ts', import.meta.url))
const summary = await loadTypescript(new URL('../frontend/walletSummary.ts', import.meta.url))
const amounts = await loadTypescript(new URL('../frontend/sellAmount.ts', import.meta.url))
const source = await readFile(new URL('../frontend/SendTransactionResult.tsx', import.meta.url), 'utf8')
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText
const record = { status: 'confirmed', amount: '123456', fee: '100', recipient: '0x9b860574471a8d0911fd88ed63cf94f6dcc8836f', hash: 'private-transfer-reference' }


test('confirmed, failed and unknown outcomes have distinct messages and safe restart actions', () => {

    assert.equal(sendResultPresentation(record, false, '').title, 'Invio completato')
    assert.equal(sendResultPresentation({ ...record, status: 'failed' }, false, '').title, 'Invio non completato')
    for (const status of ['submitting', 'pending', 'uncertain']) {
        assert.equal(sendResultPresentation({ ...record, status }, false, '').canRestart, false)
    }
    assert.equal(sendResultPresentation(record, true, '').canRestart, false)
    assert.equal(sendResultPresentation({ ...record, status: 'pending' }, false, 'RPC failed').title, 'In attesa di conferma')
    assert.equal(sendResultPresentation(null, false, 'Saldo insufficiente: considera anche le commissioni').description,
        'Il saldo non basta per l’importo e le commissioni. Riduci l’importo e riprova.')
    assert.ok(!sendResultPresentation(null, false, 'UNKNOWN error: secret-provider-response').description.includes('secret-provider-response'))
})


function fixture(overrides = {}) {

    const slots = []
    let cursor = 0, copiedValue, restarts = 0, tree
    const hooks = {
        createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
        useState(initial) {
            const index = cursor++
            if (!(index in slots)) slots[index] = initial
            return [slots[index], value => { slots[index] = value }]
        },
        useRef(initial) { const index = cursor++; slots[index] ??= { current: initial }; return slots[index] },
        useEffect() {}
    }
    const native = Object.fromEntries(['ActivityIndicator', 'Pressable', 'Text', 'View'].map(name => [name, name]))
    native.StyleSheet = { create: value => value }
    const dependencies = { './useResponsiveStyles': { useResponsiveStyles: styles => styles }, react: hooks, 'react-native': native, 'expo-linear-gradient': { LinearGradient: 'Gradient' },
        './walletSummary': summary, './sellAmount': amounts, './sendResult': { sendResultPresentation } }
    const module = {}
    new Function('require', 'exports', js)(name => dependencies[name], module)
    const props = { record, busy: false, error: '', amount: '', recipient: '', unit: 'BTC', decimals: 8, network: 'Bitcoin Mainnet',
        copyText: async value => { copiedValue = value; return true }, onNewSend: () => { restarts++ }, ...overrides }
    const render = () => { cursor = 0; tree = module.SendTransactionResult(props) }
    render()
    return { render, get tree() { return tree }, get copiedValue() { return copiedValue }, get restarts() { return restarts } }
}
function nodes(tree) {
    if (!tree || typeof tree !== 'object') return []
    return [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)]
}
function texts(tree) {
    return nodes(tree).filter(node => node.type === 'Text').map(node => node.props.children.flat(Infinity).filter(value => typeof value === 'string').join('')).join('\n')
}


test('the result card displays a readable amount and keeps full addresses and references behind details', async () => {

    const app = fixture()
    assert.ok(texts(app.tree).includes('0,00123456'))
    assert.ok(texts(app.tree).includes('Invio completato'))
    assert.ok(!texts(app.tree).includes(record.hash))
    assert.ok(!texts(app.tree).includes(record.recipient))
    const details = nodes(app.tree).find(node => node.props.accessibilityLabel === 'Mostra dettagli dell’invio')
    details.props.onPress(); app.render()
    assert.ok(texts(app.tree).includes(record.hash))
    assert.ok(texts(app.tree).includes(record.recipient))
    const copy = nodes(app.tree).find(node => node.props.accessibilityLabel === 'Copia ID della transazione')
    copy.props.onPress()
    await Promise.resolve(); await Promise.resolve(); app.render()
    assert.equal(app.copiedValue, record.hash)
    assert.ok(texts(app.tree).includes('✓'))
    nodes(app.tree).find(node => node.props.accessibilityLabel === 'Copia indirizzo del destinatario').props.onPress()
    await Promise.resolve(); await Promise.resolve(); app.render()
    assert.equal(app.copiedValue, record.recipient)
    assert.equal(nodes(app.tree).find(node => node.props.accessibilityLabel === 'Copia ID della transazione').props.accessibilityHint,
        'Copia il valore completo negli appunti')
    nodes(app.tree).find(node => node.props.accessibilityLabel === 'Prepara un nuovo invio').props.onPress()
    assert.equal(app.restarts, 1)
})


test('pending and uncertain cards cannot offer another transfer, and failed clipboard writes show no success', async () => {

    for (const status of ['pending', 'uncertain']) {
        const app = fixture({ record: { ...record, status } })
        assert.ok(!nodes(app.tree).some(node => node.props.accessibilityLabel === 'Prepara un nuovo invio'))
    }
    const app = fixture({ copyText: async () => false })
    nodes(app.tree).find(node => node.props.accessibilityLabel === 'Mostra dettagli dell’invio').props.onPress(); app.render()
    nodes(app.tree).find(node => node.props.accessibilityLabel === 'Copia ID della transazione').props.onPress()
    await Promise.resolve(); await Promise.resolve(); app.render()
    assert.equal(nodes(app.tree).find(node => node.props.accessibilityLabel === 'Copia ID della transazione').props.accessibilityHint,
        'Copia il valore completo negli appunti')
})


test('swap results share the send card, adapt the labels and expose actual received fund tokens only after confirmation', async () => {

    const operationHash = '0x' + 'a'.repeat(64), transactionHash = '0x' + 'b'.repeat(64)
    const pool = '0xb0a5F23C7C748A973203578bF56543751279dd15'
    const swap = { status: 'pending', amount: '9000', fee: '10000', feeUnit: 'USDT', recipient: pool,
        hash: operationHash, userOperationHash: operationHash, transactionHash }
    const options = { operation: 'swap', record: swap, unit: 'EUR', decimals: 2, network: 'Ethereum Sepolia',
        fund: { code: 'ITA03A', receivedTAG: '99800000' } }
    const waiting = fixture(options)
    const send = fixture({ record: { ...record, status: 'pending' } })
    assert.deepEqual(waiting.tree.props.style, send.tree.props.style)
    assert.match(texts(waiting.tree), /In attesa di conferma/)
    assert.doesNotMatch(texts(waiting.tree), /definitiva|diversi minuti/)
    assert.match(texts(waiting.tree), /Pool del fondo/)
    assert.match(texts(waiting.tree), /0,01 USDT/)
    assert.doesNotMatch(texts(waiting.tree), /Quote ricevute|Nuovo scambio|0,01 EUR/)
    assert.ok(!texts(waiting.tree).includes(operationHash))
    nodes(waiting.tree).find(node => node.props.accessibilityLabel === 'Mostra dettagli dello scambio').props.onPress()
    waiting.render()
    assert.ok(texts(waiting.tree).includes(operationHash))
    assert.ok(texts(waiting.tree).includes(transactionHash))
    nodes(waiting.tree).find(node => node.props.accessibilityLabel === 'Copia indirizzo della pool').props.onPress()
    await Promise.resolve(); await Promise.resolve(); waiting.render()
    assert.equal(waiting.copiedValue, pool)
    nodes(waiting.tree).find(node => node.props.accessibilityLabel === 'Copia hash della transazione Ethereum').props.onPress()
    await Promise.resolve(); await Promise.resolve(); waiting.render()
    assert.equal(waiting.copiedValue, transactionHash)

    const confirmed = fixture({ ...options, record: { ...swap, status: 'confirmed' } })
    assert.match(texts(confirmed.tree), /Scambio completato/)
    assert.match(texts(confirmed.tree), /ha confermato il tuo scambio/)
    assert.match(texts(confirmed.tree), /Hai convertito/)
    assert.match(texts(confirmed.tree), /Quote ricevute/)
    assert.match(texts(confirmed.tree), /99,8 ITA03A/)
    nodes(confirmed.tree).find(node => node.props.accessibilityLabel === 'Prepara un nuovo scambio').props.onPress()
    assert.equal(confirmed.restarts, 1)
    for (const status of ['submitting', 'pending', 'uncertain']) {
        const app = fixture({ ...options, record: { ...swap, status } })
        assert.ok(!nodes(app.tree).some(node => node.props.accessibilityLabel === 'Prepara un nuovo scambio'))
    }
    assert.equal(sendResultPresentation({ ...swap, status: 'failed' }, false, '', 'swap').title, 'Scambio non completato')
})


test('conversion records use the result card without changing their persisted units, status or hashes', async () => {

    const source = await readFile(new URL('../frontend/PropertyConversionDetails.tsx', import.meta.url), 'utf8')
    const compiled = ts.transpileModule(source, { compilerOptions: {
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React
    } }).outputText
    const react = { useState: initial => [initial, () => {}], createElement: (type, props, ...children) => ({ type, props: { ...props, children } }) }
    const dependencies = { './useResponsiveStyles': { useResponsiveStyles: styles => styles }, react, 'react-native': { StyleSheet: { create: value => value } },
        './walletSummary': summary, './sellAmount': amounts, './BuyQuoteCard': {},
        './SendTransactionResult': { SendTransactionResult: 'Result' } }
    const exports = {}
    new Function('require', 'exports', compiled)(name => dependencies[name], exports)
    const conversion = { status: 'pending', pool: 'pool', category: 'ITA03A', amount: '9000', fee: '10000',
        maxFee: '10000', hash: 'operation-hash', transactionHash: 'ethereum-hash', receivedTAG: '99800000' }
    const copyText = async () => true, onReset = () => {}
    for (const status of ['pending', 'confirmed', 'failed', 'uncertain']) {
        const result = exports.PropertyConversionDetails({ record: { ...conversion, status }, quote: null, busy: false,
            error: '', availability: '', walletAddress: 'wallet', copyText, onReset })
        assert.equal(result.type, 'Result')
        assert.equal(result.props.operation, 'swap')
        assert.equal(result.props.record.status, status)
        assert.equal(result.props.record.amount, '9000')
        assert.equal(result.props.record.feeUnit, 'USDT')
        assert.equal(result.props.record.userOperationHash, conversion.hash)
        assert.equal(result.props.record.transactionHash, conversion.transactionHash)
        assert.equal(result.props.decimals, 2)
        assert.equal(result.props.unit, 'EUR')
        assert.equal(result.props.fund.receivedTAG, conversion.receivedTAG)
        assert.equal(result.props.copyText, copyText)
        assert.equal(result.props.onNewSend, onReset)
    }
})



test('reverse results show the actual received Property valuation in EUR and copy its address in the same detail layout', async () => {

    const propertyAddress = '0x' + '2'.repeat(40)
    const options = { operation: 'swap', unit: 'EUR', decimals: 2, network: 'Ethereum Sepolia', fund: { code: 'ITA03A' },
        property: { code: 'ITA03A', address: propertyAddress, receivedProperty: '3992000000', receivedEuro: '89,82' },
        record: { ...record, amount: '9000', feeUnit: 'USDT', fee: '10000', userOperationHash: '0x' + 'a'.repeat(64) } }
    const app = fixture(options)
    assert.match(texts(app.tree), /Hai convertito/)
    assert.match(texts(app.tree), /90\s+EUR/)
    assert.match(texts(app.tree), /Valore quota immobile ricevuta\s+89,82 EUR/)
    assert.doesNotMatch(texts(app.tree), /Quote ricevute|Quote immobile ricevute/)
    nodes(app.tree).find(node => node.props.accessibilityLabel === 'Mostra dettagli dello scambio').props.onPress()
    app.render()
    assert.match(texts(app.tree), /Quote immobile ricevute\s+3.992 Property/)
    assert.ok(texts(app.tree).includes(propertyAddress))
    nodes(app.tree).find(node => node.props.accessibilityLabel === 'Copia indirizzo dell’immobile').props.onPress()
    await Promise.resolve(); await Promise.resolve(); app.render()
    assert.equal(app.copiedValue, propertyAddress)
    const pending = fixture({ ...options, record: { ...options.record, status: 'pending' } })
    assert.doesNotMatch(texts(pending.tree), /89,82 EUR/)
    assert.deepEqual(pending.tree.props.style, fixture({ ...options, property: undefined, record: { ...options.record, status: 'pending' } }).tree.props.style)
})
