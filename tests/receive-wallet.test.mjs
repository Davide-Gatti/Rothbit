import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'


const source = await readFile(new URL('../frontend/ReceiveWalletContent.tsx', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React }
})


function receive({ saved = true, unlocked = true, copy = async () => true } = {}) {

    const wallet = {
        wallets: saved ? [{ exists: true, identifier: 'wallet' }] : [],
        activeWalletId: 'wallet', walletStatus: unlocked ? 'UNLOCKED' : 'NO_WALLET', network: 'testnet',
        bitcoinAccount: { account: {}, address: 'tb1-real-wallet-address', error: null },
        ethereumAccount: { account: {}, address: '0x1111111111111111111111111111111111111111', error: null },
        configurationError: null, retryWalletConfiguration() {}
    }
    let cursor = 0
    const slots = []
    const copied = []
    let setupCalls = 0
    let tree
    const hooks = {
        createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
        useState: initial => {
            const index = cursor++
            slots[index] ??= { value: initial }
            return [slots[index].value, value => { slots[index].value = value }]
        },
        useRef: initial => { const index = cursor++; slots[index] ??= { current: initial }; return slots[index] }
    }
    const dependencies = {
        './useResponsiveStyles': { useResponsiveStyles: styles => styles },
        react: { default: hooks, ...hooks },
        'react-native': { Image: 'Image', Pressable: 'Pressable', Text: 'Text', View: 'View', StyleSheet: { create: styles => styles } },
        'expo-linear-gradient': { LinearGradient: 'Gradient' },
        'expo-modules-core': { requireOptionalNativeModule: () => ({ setStringAsync: async value => { copied.push(value); return copy(value) } }) },
        '../runtime/useRothbitWallet': { useRothbitWallet: () => wallet }
    }
    const module = { exports: {} }
    new Function('require', 'exports', outputText)(name => dependencies[name] ?? name, module.exports)
    const render = () => { cursor = 0; tree = module.exports.ReceiveWalletContent({ onConfigureWallet: () => setupCalls++ }) }
    const nodes = (node = tree) => Array.isArray(node) ? node.flatMap(nodes) : node && typeof node === 'object'
        ? [node, ...nodes(node.props.children)] : []
    const text = node => typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(text).join('') : node && typeof node === 'object' ? text(node.props.children) : String(node ?? '')
    const press = label => {
        const button = nodes().find(node => node.type === 'Pressable' && text(node) === label)
        assert.ok(button, label)
        button.props.onPress()
    }
    const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); render() }
    render()
    return { wallet, copied, render, press, settle, nodes, get text() { return text(tree) }, get setupCalls() { return setupCalls } }
}


test('without a saved wallet receive hides even stale addresses and opens creation', () => {

    const app = receive({ saved: false })
    assert.match(app.text, /Crea il tuo wallet/)
    assert.doesNotMatch(app.text, /tb1-real|T-real|Il tuo indirizzo|Copia indirizzo/)
    app.press('Crea o recupera wallet')
    assert.equal(app.setupCalls, 1)
})


test('a saved but locked wallet offers unlock without displaying addresses', () => {

    const app = receive({ unlocked: false })
    assert.match(app.text, /Sblocca il tuo wallet/)
    assert.doesNotMatch(app.text, /tb1-real|T-real/)
    app.press('Sblocca wallet')
    assert.equal(app.setupCalls, 1)
})


test('unlocked receive shows only real Bitcoin and Ethereum addresses', async () => {

    const app = receive()
    assert.match(app.text, /tb1-real-wallet-address/)
    assert.match(app.text, /0x1111111111111111111111111111111111111111/)
    assert.match(app.text, /Bitcoin testnet/)
    assert.match(app.text, /Ethereum Sepolia/)
    assert.doesNotMatch(app.text, /TRON|Codice di pagamento|Non disponibile/)
    assert.equal(app.nodes().filter(node => node.type === 'Pressable').length, 2)
    app.press('Copia indirizzo Bitcoin')
    await app.settle()
    assert.deepEqual(app.copied, ['tb1-real-wallet-address'])
    app.press('Copia indirizzo Ethereum')
    await app.settle()
    assert.deepEqual(app.copied, ['tb1-real-wallet-address', '0x1111111111111111111111111111111111111111'])
})


test('Ethereum failure never replaces its address with a fixture or hides Bitcoin', () => {

    const app = receive()
    app.wallet.ethereumAccount = { account: null, address: null, error: new Error('Unavailable') }
    app.render()
    assert.match(app.text, /Indirizzo Ethereum temporaneamente non disponibile/)
    assert.match(app.text, /ripristinata automaticamente/)
    assert.doesNotMatch(app.text, /Riprova connessione|Controlla la connessione/)
    assert.match(app.text, /tb1-real-wallet-address/)
    assert.doesNotMatch(app.text, /0x1111111111111111111111111111111111111111|Copia indirizzo Ethereum/)
})


test('addresses are loaded independently and stale copy feedback is ignored after switching wallet', async () => {

    let finish
    const app = receive({ copy: () => new Promise(resolve => { finish = resolve }) })
    app.wallet.ethereumAccount = { account: null, address: null, error: null }
    app.render()
    assert.match(app.text, /Caricamento indirizzo Ethereum/)
    assert.match(app.text, /tb1-real-wallet-address/)
    app.press('Copia indirizzo Bitcoin')
    app.wallet.activeWalletId = 'second'
    app.wallet.wallets = [{ identifier: 'second', exists: true }]
    app.wallet.bitcoinAccount.address = 'tb1-second-wallet-address'
    app.render()
    finish(true)
    await app.settle()
    assert.doesNotMatch(app.text, /Copiato|tb1-real-wallet-address/)
    assert.match(app.text, /tb1-second-wallet-address/)
})
