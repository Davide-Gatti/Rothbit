import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const native = Object.fromEntries(['Modal', 'Pressable', 'FlatList', 'Text', 'View'].map(name => [name, name]))
native.StyleSheet = { create: value => value }
const cache = new Map()
function load(name) {
  if (name === 'useResponsiveStyles') return { useResponsiveStyles: styles => styles }
  if (cache.has(name)) return cache.get(name)
  const extension = ['OwnedRealEstatePicker', 'RealEstateHoldings'].includes(name) ? 'tsx' : 'ts'
  const source = readFileSync(new URL(`../frontend/${name}.${extension}`, import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true
  } }).outputText
  const module = { exports: {} }
  vm.runInThisContext(`(function(require, module, exports) { ${js}\n})`)(
    name => name === 'react-native' ? native : name.startsWith('./') ? load(name.slice(2)) : require(name),
    module, module.exports
  )
  cache.set(name, module.exports)
  return module.exports
}
const { OwnedRealEstatePicker } = load('OwnedRealEstatePicker')
const { ownedRealEstateTokens, ownedRealEstateTokenKey } = load('realEstate')
function find(element, type) {
  if (element?.type === type) return element
  for (const child of [element?.props?.children].flat(Infinity)) {
    const result = child && find(child, type)
    if (result) return result
  }
}
const portfolio = {
  'my-properties': [{ id: 'same-id', code: '#PROPERTY', valueUsd: 200, address: 'actual-address', sharePercent: 20 }],
  'real-estate-funds': [{ id: 'same-id', code: '#FUND', valueUsd: 100 }],
  'liquidity-mining': [{ id: 'deposited-position' }]
}

const { FundHoldingCard, PropertyHoldingCard } = load('RealEstateHoldings')
const defaults = {
  visible: true, portfolio, mode: null, modeSelection: 'CHOOSE_CATEGORY',
  onSelect() {}, onClose() {}, onBack() {}, copyAddress: async () => true
}

test('category choice precedes the list and only the selected category is shown', () => {
  assert.equal(find(OwnedRealEstatePicker(defaults), 'FlatList'), undefined)
  for (const mode of ['funds', 'single-property']) {
    let selected
    const tree = OwnedRealEstatePicker({ ...defaults, mode, onSelect: token => { selected = token } })
    const list = find(tree, 'FlatList')
    const holdings = portfolio[mode === 'funds' ? 'real-estate-funds' : 'my-properties']
    assert.equal(list.props.data, holdings)
    const row = list.props.renderItem({ item: holdings[0] })
    // The exact Home components and original data are reused, with no replacement card markup.
    assert.equal(row.props.children.type, mode === 'funds' ? FundHoldingCard : PropertyHoldingCard)
    assert.equal(row.props.children.props.item, holdings[0])
    assert.equal(row.props.style, undefined)
    row.props.onPress()
    assert.equal(selected.mode, mode)
    assert.equal(selected.id, holdings[0].id)
    if (mode === 'single-property') {
      assert.equal(selected.propertyAddress, 'actual-address')
      assert.equal(row.props.children.props.copyAddress, defaults.copyAddress)
    }
  }
})

test('back returns to categories, close cancels, and lists handle empty or growing holdings', () => {
  let backed = 0
  let closed = 0
  const props = { ...defaults, mode: 'single-property', selectedKey: 'single-property:same-id', onBack: () => { backed++ }, onClose: () => { closed++ } }
  const tree = OwnedRealEstatePicker(props)
  tree.props.onRequestClose()
  assert.equal(backed, 1)
  OwnedRealEstatePicker({ ...props, mode: null }).props.onRequestClose()
  assert.equal(closed, 1)
  const list = find(tree, 'FlatList')
  assert.equal(list.props.renderItem({ item: list.props.data[0] }).props.accessibilityState.selected, true)
  const empty = find(OwnedRealEstatePicker({ ...props, portfolio: { ...portfolio, 'my-properties': [] } }), 'FlatList')
  assert.equal(empty.props.data.length, 0)
  assert.ok(empty.props.ListEmptyComponent)
  const updated = { ...portfolio, 'real-estate-funds': Array.from({ length: 100 }, (_, id) => ({ id: String(id), code: `#F${id}`, valueUsd: id })) }
  const growing = find(OwnedRealEstatePicker({ ...props, mode: 'funds', portfolio: updated }), 'FlatList')
  assert.equal(growing.props.data.length, 100)
  assert.equal(growing.props.data[99].code, '#F99')
  assert.equal(new Set(ownedRealEstateTokens(portfolio).map(ownedRealEstateTokenKey)).size, 2)
})

test('source operations use the owned picker while the swap destination retains market selection', () => {
  const screen = readFileSync(new URL('../frontend/RothbitWalletScreen.tsx', import.meta.url), 'utf8')
  for (const target of ['send', 'liquidity']) assert.ok(screen.includes(`{renderOwnedRealEstatePicker('${target}')}`))
  assert.ok(screen.includes("{!swapShowingResult && renderOwnedRealEstatePicker('swap')}"))
  assert.ok(screen.includes("renderSwapRealEstateMarketSelector('to')"))
  assert.ok(!screen.includes("renderSwapRealEstateMarketSelector('from')"))
  assert.ok(!screen.includes('renderSendRealEstateSelector'))
  assert.ok(!screen.includes('selectDefiRealEstateMode'))
  assert.match(screen, /from: swapToAsset.id === 'real-estate' && currentSelections.to.ownedTokenKey == null\s*\? \{ \.\.\.emptySwapRealEstateSelection\(\), mode: currentSelections.to.mode/)
})
