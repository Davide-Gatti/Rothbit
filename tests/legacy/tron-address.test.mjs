import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { loadTypescript } from '../helpers/load-typescript.mjs'


const { isValidTronAddress } = await loadTypescript(new URL('../../frontend/tronAddress.ts', import.meta.url), {
    '@noble/hashes/sha2.js': import.meta.resolve('@noble/hashes/sha2.js')
})
const valid = 'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL'
const screen = await readFile(new URL('../../frontend/RothbitWalletScreen.tsx', import.meta.url), 'utf8')


test('official TRON Base58Check addresses and surrounding paste whitespace are accepted', () => {

    for (const address of [valid, 'TJRabPrwbZy45sbavfcjinPJC18kjpRTv8', 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb']) {
        assert.equal(isValidTronAddress(address), true, address)
        assert.equal(isValidTronAddress('  ' + address + '\n'), true)
    }
})


test('empty, incomplete, foreign and invalid alphabet addresses are rejected', () => {

    for (const address of ['', ' ', valid.slice(1), valid + 'a', valid.slice(0, -1), '0x' + 'a'.repeat(40),
        '41' + 'a'.repeat(40), 'tb1qbitcoin', '1' + valid.slice(1), 'T' + 'a'.repeat(33),
        'T0' + valid.slice(2), 'TO' + valid.slice(2), 'TI' + valid.slice(2), 'Tl' + valid.slice(2),
        valid.slice(0, 10) + ' ' + valid.slice(11)]) assert.equal(isValidTronAddress(address), false, address)
})


test('changing any character of a valid address invalidates its checksum', () => {

    for (let index = 1; index < valid.length; index++) {
        const replacement = valid[index] === '1' ? '2' : '1'
        assert.equal(isValidTronAddress(valid.slice(0, index) + replacement + valid.slice(index + 1)), false)
    }
})


// Esegue il campo JSX effettivo senza avviare il resto della schermata React Native.
function addressField(address) {

    const start = screen.lastIndexOf("    if (selection.mode === 'single-property') {")
    const end = screen.indexOf('\n    return (', start)
    assert.ok(start > 0 && end > start)
    const { outputText } = ts.transpileModule('export function field(selection, selector) {\n' + screen.slice(start, end) + '\n}', {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React }
    })
    const module = {}, updates = [], closed = []
    new Function('exports', 'React', 'View', 'Text', 'TextInput', 'Pressable', 'styles', 'Keyboard',
        'isValidTronAddress', 'updateSwapRealEstateSelection', 'setSwapValidationMessage', 'setOpenSwapSelector',
        'setOpenSwapMarketSelector', outputText)(module,
        { createElement: (type, props, ...children) => ({ type, props, children }) },
        'View', 'Text', 'Input', 'Button', {}, { dismiss() {} }, isValidTronAddress,
        (selector, value) => updates.push({ selector, ...value }), () => {},
        value => closed.push(value), value => closed.push(value))
    const tree = module.field({ mode: 'single-property', propertyAddress: address }, 'to')
    return { button: tree.children.find(node => node.type === 'Button'), updates, closed }
}


test('Confirm is disabled for invalid addresses and enables only for a checksum-valid TRON address', () => {

    for (const address of ['', 'T' + 'a'.repeat(33), valid.slice(0, -1) + '1']) {
        const app = addressField(address)
        assert.equal(app.button.props.disabled, true)
        assert.equal(app.button.props.accessibilityState.disabled, true)
        app.button.props.onPress()
        assert.equal(app.closed.length, 0)
    }
    const app = addressField(' ' + valid + ' ')
    assert.equal(app.button.props.disabled, false)
    app.button.props.onPress()
    assert.deepEqual(app.updates, [{ selector: 'to', propertyAddress: valid }])
    assert.deepEqual(app.closed, [null, null])
})


test('final swap validation also rejects invalid property addresses', () => {

    assert.match(screen, /selection.mode === 'single-property' &&\s*!isValidTronAddress\(selection.propertyAddress\)/)
    assert.match(screen, /setSwapValidationMessage\('Inserisci un indirizzo TRON valido'\)/)
})
