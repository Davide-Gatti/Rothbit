import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { loadTypescript } from './helpers/load-typescript.mjs'


const source = await readFile(new URL('../frontend/RothbitWalletScreen.tsx', import.meta.url), 'utf8')
const screen = ts.createSourceFile('RothbitWalletScreen.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
const nodes = []
const visit = node => { nodes.push(node); ts.forEachChild(node, visit) }
visit(screen)
const { layoutScale, scaleLayoutStyle } = await loadTypescript(new URL('../frontend/responsiveLayout.ts', import.meta.url))
const style = name => {
    const node = nodes.find(node => ts.isPropertyAssignment(node) && node.name.getText(screen) === name)
    return Object.fromEntries(node.initializer.properties.map(property => [property.name.getText(screen),
        ts.isNumericLiteral(property.initializer) ? Number(property.initializer.text)
            : property.initializer.kind === ts.SyntaxKind.FalseKeyword ? false : property.initializer.text]))
}


test('swap output and both EUR values fit one line with a readable floor and full accessible amounts', () => {

    const texts = nodes.filter(node => ts.isJsxOpeningElement(node) && node.tagName.getText(screen) === 'SwapValueText' &&
        node.attributes.properties.some(property => property.name?.getText(screen) === 'style' &&
            /styles\.(swapResult|swapEuroValue)\b/.test(property.initializer?.getText(screen) ?? '')))
    assert.equal(texts.length, 3)
    for (const text of texts) {
        const attributes = Object.fromEntries(text.attributes.properties.map(property =>
            [property.name.getText(screen), property.initializer?.getText(screen) ?? true]))
        assert.equal(attributes.adjustsFontSizeToFit, true)
        assert.equal(attributes.numberOfLines, '{1}')
        assert.equal(attributes.minimumFontScale, '{0.75}')
        assert.equal(attributes.ellipsizeMode, '"tail"')
        assert.match(attributes.accessibilityLabel, /swapEuroText\(swap(?:From|To)Euro\)|swapEstimatedAmount/)
        assert.doesNotMatch(attributes.accessibilityLabel, /slice|substring/)
    }
})


test('swap typography can grow vertically at compact widths and with enlarged system fonts', () => {

    for (const [name, fontSize, minHeight] of [['swapResult', 28, 48], ['swapEuroValue', 16, 20]]) {
        const original = style(name)
        assert.equal(original.fontSize, fontSize)
        assert.equal(original.minHeight, minHeight)
        assert.equal(original.includeFontPadding, false)
        assert.equal(original.height, undefined)
        assert.equal(original.lineHeight, undefined)
        if (name === 'swapResult') assert.equal(original.textAlignVertical, 'center')
        for (const width of [320, 360, 1080 / (420 / 160)]) {
            const scaled = scaleLayoutStyle(original, layoutScale(width))
            assert.equal(scaled.fontSize, fontSize * layoutScale(width))
            // Senza altezza massima il testo può seguire il carattere di sistema.
            assert.equal(scaled.height, undefined)
            assert.equal(scaled.maxHeight, undefined)
        }
    }
})


test('an amount wider than the minimum font enables tail truncation, then recovers when shortened', async () => {

    const module = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
    const replacements = {
        react: module(`let state
            export const useState = initial => [state ??= initial, value => { state = value }]
            export default { createElement: (type, props, ...children) => ({ type, props: { ...props, children } }) }`),
        'react-native': module(`export const Text = 'Text', View = 'View'
            export const StyleSheet = { flatten: style => Array.isArray(style) ? Object.assign({}, ...style.filter(Boolean)) : style }`)
    }
    const source = await readFile(new URL('../frontend/SwapValueText.tsx', import.meta.url), 'utf8')
    const { outputText } = ts.transpileModule(source, { fileName: 'SwapValueText.tsx', compilerOptions: {
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.React
    } })
    const linked = outputText.replace(/from (['"])(react|react-native)\1/g, (_, quote, name) => 'from ' + JSON.stringify(replacements[name]))
    const { SwapValueText } = await import(module(linked))
    const amount = '12345678901234567890123456789012345678 EUR'
    const props = { children: amount, accessibilityLabel: amount, style: { fontSize: 28, paddingHorizontal: 12, minHeight: 48 },
        minimumFontScale: 0.75, numberOfLines: 1, ellipsizeMode: 'tail' }
    assert.equal(SwapValueText(props).props.style.paddingHorizontal, 12)
    assert.equal(SwapValueText(props).props.style.minHeight, 48)
    const render = () => SwapValueText(props).props.children[0].props.children
    let [measurement, visible] = render()
    assert.equal(measurement.props.accessible, false)
    assert.equal(measurement.props.importantForAccessibility, 'no-hide-descendants')
    assert.equal(visible.props.adjustsFontSizeToFit, true)
    assert.equal(visible.props.style[0].paddingHorizontal, undefined)
    measurement.props.onTextLayout({ nativeEvent: { lines: [{}, {}] } })
    ;[measurement, visible] = render()
    assert.equal(visible.props.adjustsFontSizeToFit, false)
    assert.equal(visible.props.style[1].fontSize, 21)
    assert.equal(visible.props.ellipsizeMode, 'tail')
    assert.equal(visible.props.numberOfLines, 1)
    assert.equal(visible.props.accessibilityLabel, amount)
    assert.deepEqual(visible.props.children, [amount])
    props.children = props.accessibilityLabel = '1 EUR'
    measurement.props.onTextLayout({ nativeEvent: { lines: [{}] } })
    ;[, visible] = render()
    assert.equal(visible.props.adjustsFontSizeToFit, true)
    assert.equal(visible.props.style[1], false)
    assert.equal(visible.props.accessibilityLabel, '1 EUR')
})
