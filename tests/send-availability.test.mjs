import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { loadTypescript } from './helpers/load-typescript.mjs'


const tronSource = await readFile(new URL('../frontend/ethereumAddress.ts', import.meta.url), 'utf8')
const tronJs = ts.transpileModule(tronSource, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
    .replace('ethers', import.meta.resolve('ethers'))
const { isValidBitcoinAddress, canSendAsset, bitcoinAddressNotice } = await loadTypescript(new URL('../frontend/sendAvailability.ts', import.meta.url), {
    'bitcoinjs-lib/src/address': import.meta.resolve('bitcoinjs-lib/src/address'),
    './ethereumAddress': 'data:text/javascript;base64,' + Buffer.from(tronJs).toString('base64')
})

const bitcoin = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa'
const ethereum = '0x9b860574471a8d0911fd88ed63cf94f6dcc8836f'
const amountSource = await readFile(new URL('../frontend/sellAmount.ts', import.meta.url), 'utf8')
const amountJs = ts.transpileModule(amountSource, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
const { validateSwapAmount } = await loadTypescript(new URL('../frontend/swapAmount.ts', import.meta.url), {
    './sellAmount': 'data:text/javascript;base64,' + Buffer.from(amountJs).toString('base64')
})


test('Bitcoin explains a destination on the wrong network while keeping the send disabled', () => {
    const mainnet = 'bc1qttv968rzhpdha9rtj5k6dzp4s3jfzppdqjjuef'
    const testnet = 'mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn'
    assert.equal(canSendAsset('bitcoin', 'blockchain', mainnet, 'testnet'), false)
    assert.match(bitcoinAddressNotice(mainnet, 'testnet'), /Questo indirizzo è Bitcoin Mainnet/)
    assert.equal(bitcoinAddressNotice(mainnet, 'mainnet'), '')
    assert.match(bitcoinAddressNotice(testnet, 'mainnet'), /Questo indirizzo è Bitcoin Testnet/)
    assert.equal(bitcoinAddressNotice(testnet, 'testnet'), '')
    assert.equal(bitcoinAddressNotice(' ', 'testnet'), '')
    assert.equal(bitcoinAddressNotice('invalid', 'testnet'), 'Inserisci un indirizzo Bitcoin valido.')
})


// Vettori ufficiali: https://github.com/bitcoin/bips/blob/master/bip-0350.mediawiki
test('Bitcoin mainnet accepts legacy, SegWit and Bech32m addresses with valid checksums', () => {

    for (const address of [bitcoin, '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy',
        'BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4',
        'bc1pw508d6qejxtdg4y5r3zarvary0c5xw7kw508d6qejxtdg4y5r3zarvary0c5xw7kt5nd6y',
        'BC1SW50QGDZ25J', 'bc1zw508d6qejxtdg4y5r3zarvaryvaxxpcs',
        'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0']) {
        assert.equal(isValidBitcoinAddress(address), true, address)
        assert.equal(isValidBitcoinAddress('  ' + address + '\n'), true)
    }
})


test('Bitcoin rejects foreign networks, damaged checksums, invalid witness versions and encodings', () => {

    for (const address of ['', ' ', ethereum, '0x' + 'a'.repeat(40), bitcoin.slice(0, -1) + 'b',
        'mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn',
        'tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3q0sl5k7',
        'tc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vq5zuyut',
        'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqh2y7hd',
        'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kemeawh',
        'BC130XLXVLHEMJA6C4DQV22UAPC0x772b6fa7cb9de95d962ec1365b003201f50cf3ddR',
        'bc1pw5dgrnzv',
        'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7v8n0nx0muaewav253zgeav',
        'BC1QR508D6QEJXTDG4Y5R3ZARVARYV98GJ9P',
        'bC1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0',
        'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7v07qwwzcrf', 'bc1gmk9yu']) {
        assert.equal(isValidBitcoinAddress(address), false, address)
    }
})


test('send availability follows the asset and network and revalidates each address', () => {

    for (const [asset, network] of [['xaut', 'ethereum'], ['bitcoin', 'lightning'], ['usdt', 'rgb'],
        ['usdt', 'tron'], ['bitcoin', null], [undefined, null]]) {
        for (const address of [bitcoin, ethereum, 'lnbc100example', 'rgb:example']) {
            assert.equal(canSendAsset(asset, network, address), false)
        }
    }
    assert.equal(canSendAsset('bitcoin', 'blockchain', bitcoin), true)
    assert.equal(canSendAsset('bitcoin', 'blockchain', ethereum), false)
    for (const asset of ['usdt', 'real-estate']) {
        assert.equal(canSendAsset(asset, 'ethereum', ethereum), true)
        assert.equal(canSendAsset(asset, 'ethereum', bitcoin), false)
        assert.equal(canSendAsset(asset, 'ethereum', ethereum.slice(0, -1) + 'z'), false)
    }
    for (const [asset, network] of [['bitcoin', 'blockchain'], ['usdt', 'ethereum'], ['real-estate', 'ethereum']]) {
        for (const address of ['', ' ', 'incomplete']) assert.equal(canSendAsset(asset, network, address), false)
    }
})


test('the actual send button exposes its disabled state and only enables for a valid selection', async () => {

    const screen = await readFile(new URL('../frontend/RothbitWalletScreen.tsx', import.meta.url), 'utf8')
    const enabled = screen.match(/  const isSendEnabled =[^\n]+/)[0]
    const propertyReady = screen.match(/  const propertySendReady =[\s\S]*?(?=\n  const isSendEnabled)/)[0]
    const validity = screen.match(/  const sendAmountValidity =[^\n]+/)[0]
    const label = screen.indexOf('accessibilityLabel="Conferma Invia"')
    const start = screen.lastIndexOf('<Pressable', label)
    const end = screen.indexOf('</Pressable>', label) + '</Pressable>'.length
    const source = 'export function button(selectedSendAsset, selectedSendNetwork, sendRecipientAddress, canShowSendDetails, sendAmount = "1", sendBalance = { maximum: 1n, decimals: 0 }, sendTransaction = { ready: true, busy: false, record: null, propertyPreview: { feeBalance: 100n, maxFee: 10n, transfer: { amount: 0n } }, send() {} }, summary = { network: "mainnet" }) {\n' +
        validity + '\n' + propertyReady + '\n' + enabled + '\nreturn (' + screen.slice(start, end) + ')\n}'
    const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText
    const module = {}
    new Function('exports', 'React', 'Pressable', 'LinearGradient', 'Text', 'styles', 'Keyboard', 'canSendAsset', 'validateSwapAmount', js)(
        module, { createElement: (type, props, ...children) => ({ type, props, children }) },
        'Button', 'Gradient', 'Text', { sendSubmitButtonDisabled: 'disabled-style' }, { dismiss() {} }, canSendAsset, validateSwapAmount)
    for (const [asset, network, address, visible, disabled] of [
        ['bitcoin', 'blockchain', bitcoin, true, false], ['bitcoin', 'blockchain', '', true, true],
        ['bitcoin', 'blockchain', bitcoin, false, true], ['bitcoin', 'lightning', bitcoin, true, true],
        ['xaut', 'ethereum', ethereum, true, true], ['usdt', 'rgb', ethereum, true, true],
        ['usdt', 'ethereum', ethereum, true, false], ['real-estate', 'ethereum', ethereum, true, false],
        ['real-estate', 'ethereum', ethereum, false, true]
    ]) {
        const button = module.button({ id: asset }, network, address, visible)
        assert.equal(button.props.disabled, disabled)
        assert.equal(button.props.accessibilityState.disabled, disabled)
        assert.equal(button.props.style({ pressed: false }).includes('disabled-style'), disabled)
    }
    for (const [asset, network, address, decimals, maximum, exact, excess] of [
        ['bitcoin', 'blockchain', bitcoin, 8, 123456n, '0,00123456', '0,00123457'],
        ['usdt', 'ethereum', ethereum, 6, 7654321n, '7,654321', '7,654322'],
        ['real-estate', 'ethereum', ethereum, 2, 12919897n, '129198,97', '129198,98']
    ]) {
        for (const [amount, disabled] of [[exact, false], [excess, true], ['', true], ['0', true], ['-1', true]]) {
            const button = module.button({ id: asset }, network, address, true, amount, { decimals, maximum })
            assert.equal(button.props.disabled, disabled, asset + ' ' + amount)
        }
        for (const maximum of [0n, null]) {
            assert.equal(module.button({ id: asset }, network, address, true, exact, { decimals, maximum }).props.disabled, true)
        }
    }
    for (const transfer of [{ ready: false }, { ready: true, busy: true }, { ready: true, record: { status: 'pending' } }]) {
        assert.equal(module.button({ id: 'bitcoin' }, 'blockchain', bitcoin, true, '1', { maximum: 1n, decimals: 0 }, transfer).props.disabled, true)
    }
    let sent
    const transfer = { ready: true, busy: false, record: null, send: input => { sent = input } }
    module.button({ id: 'bitcoin' }, 'blockchain', bitcoin, true, '1', { maximum: 1n, decimals: 0 }, transfer).props.onPress()
    assert.deepEqual(sent, { recipient: bitcoin, amount: '1' })
})
