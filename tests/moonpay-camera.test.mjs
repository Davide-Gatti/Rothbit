import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { outputText } = ts.transpileModule(await readFile(new URL('../frontend/EuroBuyFlow.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React }
})


function purchase(sandboxToken) {

    const slots = []
    let cursor = 0
    let dirty = false
    let effects = []
    let tree
    let listener
    let quoted = 0
    let created = 0
    let expireCheckout = false
    const account = {}
    const tokens = []
    const availability = { assets: { btc: {}, ...(sandboxToken ? { xaut: { sandbox: sandboxToken, metadata: { metadata: { contractAddress: 'mainnet-usdc' } } } } : {}) }, euro: {} }
    const quote = { cryptoAmount: '78200', fiatAmount: '6700', fee: '399', decimals: 8, asset: 'btc',
        expiresAt: new Date(Date.now() + 60000).toISOString(), ...(sandboxToken ? { asset: 'xaut', code: 'usdc', decimals: 6, sandbox: sandboxToken } : {}) }
    const url = 'https://buy-sandbox.moonpay.com/?signature=fixture'
    const wallet = {
        activeWalletId: 'wallet-a', walletStatus: 'UNLOCKED', network: 'testnet', moonpayEnvironment: 'sandbox',
        wallets: [{ exists: true }], bitcoinAccount: { account }, ethereumAccount: { account },
        bitcoin: { getBalance: async () => 0n }, ethereum: { getTokenBalance: async token => { tokens.push(token); return 1000000000000000000n } },
        fiat: {
            getAvailability: async () => availability,
            quoteBuy: async () => { quoted++; return quote },
            createBuyUrl: async () => {
                created++
                if (expireCheckout) { expireCheckout = false; throw new Error('Preventivo scaduto: aggiornalo prima di continuare') }
                return { buyUrl: url }
            }
        }
    }
    const props = { asset: sandboxToken ? 'xaut' : 'btc', cents: 6700, onAvailability() {} }
    const hooks = {
        useState(initial) {
            const index = cursor++
            slots[index] ??= { value: initial }
            return [slots[index].value, value => {
                const next = typeof value === 'function' ? value(slots[index].value) : value
                if (next !== slots[index].value) { slots[index].value = next; dirty = true }
            }]
        },
        useRef(initial) { const index = cursor++; slots[index] ??= { current: initial }; return slots[index] },
        useEffect(effect, deps) {
            const index = cursor++
            const previous = slots[index]
            if (!previous || deps.some((value, i) => value !== previous.deps[i])) effects.push(() => {
                previous?.cleanup?.()
                slots[index] = { deps, cleanup: effect() }
            })
        },
        createElement: (type, props, ...children) => ({ type, props: { ...props, children } })
    }
    const dependencies = {
        './useResponsiveStyles': { useResponsiveStyles: styles => styles },
        react: { default: hooks, ...hooks },
        'react-native': { Pressable: 'Pressable', Text: 'Text', View: 'View', AppState: {
            currentState: 'active', addEventListener(_, callback) { listener = callback; return { remove() {} } }
        } },
        'expo-linear-gradient': { LinearGradient: 'Gradient' },
        './BuyQuoteCard': { BuyQuoteCard: 'Quote' },
        './MoonpayCheckout': { MoonpayCheckout: 'Checkout' },
        './moonpayCheckout': { validateCheckoutUrl: value => value },
        './buyQuote': { buyAmountIssue: () => null, buyErrorMessage: cause => cause.message },
        './automaticBalance': { observeAutomaticBalance: (request, publish) => {
            if (sandboxToken) void request().then(value => publish({ status: 'ready', value }))
            return () => {}
        } },
        './WalletOnboarding': { useWalletOnboarding: () => ({ openWalletSetup() {} }) },
        '../runtime/summaryMarket': { fetchSummaryMarket: async () => ({ usdt: { price: { numerator: 9n, denominator: 10n } } }) },
        '../runtime/useRothbitWallet': { useRothbitWallet: () => wallet },
        './buyAvailability': {
            observeBuyAvailability(ready, request, publish) { publish({ status: 'ready', value: availability }); return () => {} },
            buyAssetLabel: () => ''
        }
    }
    const module = { exports: {} }
    new Function('require', 'exports', outputText)(name => dependencies[name], module.exports)
    const render = () => {
        let count = 0
        do {
            assert.ok(count++ < 20, 'render stabilizes')
            dirty = false; cursor = 0; effects = []
            tree = module.exports.EuroBuyFlow(props)
            effects.forEach(effect => effect())
        } while (dirty)
    }
    const nodes = (node = tree) => Array.isArray(node) ? node.flatMap(item => nodes(item ?? null))
        : node && typeof node === 'object' ? [node, ...nodes(node.props.children ?? null)] : []
    const text = node => Array.isArray(node) ? node.map(text).join('')
        : node && typeof node === 'object' ? text(node.props.children) : String(node ?? '')
    const settle = async () => { for (let i = 0; i < 8; i++) { await Promise.resolve(); render() } }
    const press = async label => {
        const button = nodes().find(node => node.type === 'Pressable' && text(node) === label)
        assert.ok(button && !button.props.disabled)
        button.props.onPress()
        await settle()
    }
    render()
    return {
        wallet, props, render, settle, press, url, tokens,
        get content() { return text(tree) },
        background(state) { listener(state); render() },
        expireCheckout() { expireCheckout = true },
        get quote() { return nodes().find(node => node.type === 'Quote') },
        get primaryPosition() { return nodes().findIndex(node => node.type === 'Pressable' &&
            ['Continua su MoonPay', 'Aggiorna preventivo'].includes(text(node))) },
        get checkout() { return nodes().find(node => node.type === 'Checkout') },
        get calls() { return { quoted, created } }
    }
}


test('expired checkout keeps the quote and button position while allowing a fresh quote before continuing', async () => {
    const app = purchase()
    await app.press('Mostra preventivo')
    const quote = app.quote.props.quote
    const position = app.primaryPosition
    app.expireCheckout()
    await app.press('Continua su MoonPay')
    assert.equal(app.quote.props.quote, quote)
    assert.equal(app.primaryPosition, position)
    assert.equal(app.checkout, undefined)
    await app.press('Aggiorna preventivo')
    assert.equal(app.primaryPosition, position)
    assert.deepEqual(app.calls, { quoted: 2, created: 1 })
    await app.press('Continua su MoonPay')
    assert.equal(app.checkout.props.url, app.url)
})


test('camera background and WDK re-authentication preserve the same checkout without a second order', async () => {
    const app = purchase()
    await app.press('Mostra preventivo')
    await app.press('Continua su MoonPay')
    assert.equal(app.checkout.props.url, app.url)
    app.background('background')
    app.wallet.walletStatus = 'LOADING'
    app.wallet.fiat = { ...app.wallet.fiat }
    app.render()
    assert.equal(app.checkout.props.url, app.url)
    app.background('active')
    app.wallet.walletStatus = 'UNLOCKED'
    app.wallet.fiat = { ...app.wallet.fiat }
    app.render()
    assert.equal(app.checkout.props.url, app.url)
    assert.deepEqual(app.calls, { quoted: 1, created: 1 })
    app.checkout.props.onClose()
    app.render()
    assert.equal(app.checkout, undefined)
})


test('changing wallet, network, asset or amount still invalidates the checkout', async () => {
    for (const change of [app => { app.wallet.activeWalletId = 'wallet-b' },
        app => { app.wallet.network = 'mainnet' }, app => { app.props.asset = 'usdt' }, app => { app.props.cents = 6800 }]) {
        const app = purchase()
        await app.press('Mostra preventivo')
        await app.press('Continua su MoonPay')
        change(app)
        app.render()
        assert.equal(app.checkout, undefined)
    }
})


test('sandbox XAUT keeps the Bitcoin purchase layout and reads the actual test token balance', async () => {

    const token = { tokenAddress: '0x699cfe8997d647d03325ef4bfd039d5bb0984a17', decimals: 18,
        chainId: 11155111, label: 'MoonPayToken', quoteAsset: 'USDC' }
    const app = purchase(token)
    await app.settle()
    assert.doesNotMatch(app.content, /USDC|MoonPayToken|Sepolia|Saldo di prova/)
    assert.deepEqual(app.tokens, [token.tokenAddress])
    await app.press('Mostra preventivo')
    assert.equal(app.quote.props.quote.asset, 'xaut')
    assert.equal(app.quote.props.quote.code, 'usdc')
    assert.equal(app.quote.props.quote.sandbox.decimals, 18)
    await app.press('Continua su MoonPay')
    assert.equal(app.checkout.props.url, app.url)
})


test('XAUT quote uses the Bitcoin card layout and shows the amount expected in the sandbox wallet', async () => {
    const source = await readFile(new URL('../frontend/BuyQuoteCard.tsx', import.meta.url), 'utf8')
    const compiled = ts.transpileModule(source, { compilerOptions: {
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React
    } }).outputText
    let showAddress = false
    const react = { useState: () => [showAddress, value => { showAddress = value }],
        createElement: (type, props, ...children) => typeof type === 'function'
            ? type({ ...props, children: children.flat(Infinity) }) : { type, props, children: children.flat(Infinity) } }
    const dependencies = {
        './useResponsiveStyles': { useResponsiveStyles: styles => styles }, react: { default: react, ...react },
        'react-native': { Pressable: 'Pressable', Text: 'Text', View: 'View' },
        'expo-linear-gradient': { LinearGradient: 'Gradient' } }
    const exports = {}
    new Function('require', 'exports', compiled)(name => dependencies[name], exports)
    const quote = { asset: 'btc', decimals: 8, cryptoAmount: '23210000', fiatAmount: '2000', fee: '100', recipient: '0x' + '1'.repeat(40) }
    const bitcoin = exports.BuyQuoteCard({ quote })
    const xaut = exports.BuyQuoteCard({ quote: { ...quote, asset: 'xaut', decimals: 6,
        sandbox: { quoteAsset: 'USDC', label: 'MoonPayToken', decimals: 18 } } })
    const layout = node => typeof node === 'object' && node !== null
        ? { type: node.type, style: node.props.style, children: node.children.filter(child => child && typeof child === 'object').map(layout) } : undefined
    const content = node => typeof node === 'object' && node !== null ? node.children.map(content).join('') : node || ''
    assert.deepEqual(layout(xaut), layout(bitcoin))
    assert.match(content(xaut), /Ricevi circa0,23210000 XAUT/)
    assert.doesNotMatch(content(xaut), /USDC|MoonPayToken|Sepolia|Preventivo di prova/)

    const sell = exports.BuyQuoteCard({ quote, direction: 'sell' })
    assert.match(content(sell), /Ricevi circa20,00 EUR/)
    assert.match(content(sell), /Vendi0,23210000 BTC/)
    assert.match(content(bitcoin), /Totale previsto21,00 EUR/)
    assert.match(content(sell), /Totale previsto20,00 EUR/)

    const detailsSource = await readFile(new URL('../frontend/PropertyConversionDetails.tsx', import.meta.url), 'utf8')
    const detailsCode = ts.transpileModule(detailsSource, { compilerOptions: {
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React
    } }).outputText
    const details = {}
    const summary = await loadTypescript(new URL('../frontend/walletSummary.ts', import.meta.url))
    const sellAmount = await loadTypescript(new URL('../frontend/sellAmount.ts', import.meta.url))
    const detailsDependencies = { ...dependencies, './BuyQuoteCard': exports, './walletSummary': summary, './sellAmount': sellAmount,
        'react-native': { ...dependencies['react-native'], ScrollView: 'ScrollView', StyleSheet: { create: value => value } } }
    new Function('require', 'exports', detailsCode)(name => detailsDependencies[name], details)
    const conversionProps = { quote: { propertyAmount: 4000000000n, amountEuroCents: 9000n, netTAG: 99800000n, category: 'ITA03A',
        feeTAG: 200000n, fee: 10000n, maxFee: 10000n, feeBalance: 20000n, euro: { numerator: 4491n, denominator: 50n } },
        record: null, walletAddress: quote.recipient, error: '', availability: '', busy: false, preparing: false, onReset() {} }
    const find = (node, type) => node?.type === type ? node : node?.children?.map(child => find(child, type)).find(Boolean)
    const conversion = find(details.PropertyConversionDetails(conversionProps), 'Gradient')
    assert.deepEqual(conversion.props, bitcoin.props)
    assert.equal(conversion.children.length, bitcoin.children.length)
    for (const index of [0, 2, 3]) assert.deepEqual(layout(conversion.children[index]), layout(bitcoin.children[index]))
    assert.match(content(conversion), /Ricevi circa99,8 ITA03A/)
    assert.match(content(conversion), /Depositi90,00 EUR/)
    assert.doesNotMatch(content(conversion), /Property/)
    assert.doesNotMatch(content(conversion), /Commissione fondo/)
    assert.match(content(conversion), /Commissione di rete0,01 USDT/)
    assert.doesNotMatch(content(conversion), /USDT di test/)
    assert.doesNotMatch(content(conversion), /Limite massimo|La stima può variare/)
    assert.match(content(conversion), /Totale previsto99,8 ITA03A/)
    const reverseProps = { ...conversionProps, quote: { ...conversionProps.quote, direction: 'tag-to-property',
        tagAmount: 100000000n, propertyAmount: 3992000000n, property: '0x' + '2'.repeat(40) } }
    const reverseTree = details.PropertyConversionDetails(reverseProps)
    const reverse = find(reverseTree, 'Gradient')
    assert.deepEqual(layout(reverse), layout(conversion), 'Both conversion directions share the same quote card layout')
    assert.match(content(reverse), /Ricevi circa89,82 EUR/)
    assert.match(content(reverse), /Converti90,00 EUR/)
    assert.match(content(reverse), /Totale previsto89,82 EUR/)
    assert.doesNotMatch(content(reverse), /Ricevi circa.*ITA03A/)
    assert.doesNotMatch(content(reverseTree), /Limite massimo commissione di rete|Dettagli dello scambio/)
    const findDetailToggle = node => node?.props?.accessibilityLabel === 'Mostra dettagli del preventivo'
        ? node : node?.children?.map(findDetailToggle).find(Boolean)
    assert.equal(findDetailToggle(reverseTree), undefined)
    const forwardTree = details.PropertyConversionDetails(conversionProps)
    assert.doesNotMatch(content(forwardTree), /Limite massimo commissione di rete|Dettagli dello scambio/)
    assert.equal(findDetailToggle(forwardTree), undefined)
    showAddress = false
    const empty = details.PropertyConversionDetails({ ...conversionProps, quote: null })
    const preparing = details.PropertyConversionDetails({ ...conversionProps, quote: null, preparing: true })
    const expired = details.PropertyConversionDetails({ ...conversionProps, quote: null, error: 'Preventivo scaduto: aggiorna il preventivo' })
    for (const state of [empty, preparing, expired]) {
        assert.equal(find(state, 'ScrollView').props.style.height, 40)
        assert.equal(find(state, 'Gradient'), undefined)
    }
    assert.match(content(preparing), /Preparazione del preventivo/)
    assert.match(content(expired), /Preventivo scaduto/)
    const previousQuote = { ...conversionProps.quote }
    delete previousQuote.amountEuroCents
    const refreshed = details.PropertyConversionDetails({ ...conversionProps, quote: previousQuote, amount: '90' })
    assert.match(content(refreshed), /Depositi90,00 EUR/)
    assert.match(content(refreshed), /Totale previsto99,8 ITA03A/)
    const unavailable = details.PropertyConversionDetails({ ...conversionProps, quote: previousQuote })
    assert.match(content(unavailable), /Depositi— EUR/)
    const toggle = find(conversion, 'Pressable')
    assert.equal(toggle.props.accessibilityState.expanded, false)
    toggle.props.onPress()
    const expanded = details.PropertyConversionDetails(conversionProps)
    assert.match(content(expanded), new RegExp(quote.recipient))
    assert.equal(find(expanded, 'Pressable').props.accessibilityState.expanded, true)
    const collapsedAddress = conversion.children[3].children[1]
    const expandedAddress = find(expanded, 'Gradient').children[3].children[1]
    assert.equal(collapsedAddress.props.style.minHeight, 40)
    assert.deepEqual(expandedAddress.props.style, collapsedAddress.props.style)
    assert.equal(expandedAddress.props.numberOfLines, collapsedAddress.props.numberOfLines)
})


test('USDT illustrative quote remains available without a MoonPay catalog asset and never opens checkout', async () => {
    const app = purchase()
    app.props.asset = 'usdt'
    app.wallet.ethereum.getAddress = async () => '0x' + '1'.repeat(40)
    app.wallet.fiat.quoteBuy = async () => { throw new Error('No live quote expected') }
    app.wallet.fiat.createBuyUrl = async () => { throw new Error('No checkout expected') }
    app.render()
    await app.press('Mostra preventivo')
    assert.equal(app.quote.props.quote.illustrative, true)
    assert.equal(app.quote.props.quote.cryptoAmount, '74444444')
    assert.equal(app.quote.props.quote.fiatAmount, '6700')
    assert.equal(app.quote.props.quote.asset, 'usdt')
    const before = app.content
    await app.press('Continua su MoonPay')
    assert.equal(app.checkout, undefined)
    assert.equal(app.content, before)
})
