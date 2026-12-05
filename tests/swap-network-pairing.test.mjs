import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const screenPath = new URL('../frontend/RothbitWalletScreen.tsx', import.meta.url)

test('USDT and Bitcoin can be swapped across their paired networks', async () => {
  const screen = await readFile(screenPath, 'utf8')

  assert.match(
    screen,
    /function oppositeSwapNetworkForAsset[\s\S]*?networkId === 'rgb' \? 'ethereum' : 'rgb'[\s\S]*?networkId === 'lightning' \? 'blockchain' : 'lightning'/
  )
  assert.match(
    screen,
    /const supportsSameAssetSwap = asset\.id === 'usdt' \|\| asset\.id === 'bitcoin'[\s\S]*?asset\.id === otherAsset\.id && supportsSameAssetSwap[\s\S]*?oppositeSwapNetworkForAsset\(asset, currentSelections\[otherSelector\]\)/
  )
  assert.match(
    screen,
    /selectedAsset\.id === otherAsset\.id &&[\s\S]*?nextSelections\[otherSelector\] = oppositeSwapNetworkForAsset\([\s\S]*?selectedAsset,[\s\S]*?networkId/
  )
  assert.match(
    screen,
    /function availableSwapAssetsForCounterpart[\s\S]*?otherAsset\.id === 'real-estate'[\s\S]*?SWAP_ASSETS\.filter\(\(asset\) => asset\.id === 'usdt' \|\| asset\.id === 'real-estate'\)/
  )
})

test('Immobiliare pairs with the opposite real estate type', async () => {
  const screen = await readFile(screenPath, 'utf8')

  assert.match(
    screen,
    /const mustMoveOtherSideToUsdtEthereum = asset\.id === 'real-estate' && otherAsset\.id !== 'real-estate'/
  )
  assert.match(
    screen,
    /mustMoveOtherSideToUsdtEthereum[\s\S]*?setSwapToAsset\(SWAP_ASSETS\[1\]\)[\s\S]*?setSwapFromAsset\(SWAP_ASSETS\[1\]\)[\s\S]*?nextSelections\[otherSelector\] = 'ethereum'/
  )
  assert.equal(
    (screen.match(/availableSwapAssetsForCounterpart\(swap(?:To|From)Asset\)\.map/g) ?? []).length,
    2
  )
  assert.match(screen, /swapRealEstateSelections.to.mode === oppositeSwapRealEstateMode\(swapRealEstateSelections.from.mode\)/)
  assert.doesNotMatch(screen, /Cambia tipo|swapRealEstateModeTabs|mustMoveOtherSideToRealEstate/)
  assert.doesNotMatch(screen, /isSameRealEstateSelection|isDuplicateAddress/)
})


test('selecting a real estate mode sets the other side to its opposite and discards incompatible selection data', async () => {
  const source = await readFile(screenPath, 'utf8')
  const file = ts.createSourceFile('screen.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const definitions = new Map()
  const visit = node => {
    if (ts.isFunctionDeclaration(node) && node.name) definitions.set(node.name.text, node.getText(file))
    if (ts.isVariableStatement(node)) for (const declaration of node.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name)) definitions.set(declaration.name.text, node.getText(file))
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  const code = ['emptySwapRealEstateSelection', 'oppositeSwapRealEstateMode', 'selectSwapRealEstateMode']
    .map(name => { assert.ok(definitions.has(name)); return definitions.get(name) }).join('\n')
  const { outputText } = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } })
  for (const selector of ['from', 'to']) for (const mode of ['funds', 'single-property']) {
    const other = selector === 'from' ? 'to' : 'from'
    const selections = { from: { mode, propertyAddress: 'old', marketCode: 'old' }, to: { mode, propertyAddress: 'old', marketCode: 'old' } }
    let amount = '100'
    const select = new Function('swapFromAsset', 'swapToAsset', 'swapRealEstateSelections', 'updateSwapRealEstateSelection', 'setSwapAmount', 'setSwapValidationMessage',
      outputText + '\nreturn selectSwapRealEstateMode')({ id: 'real-estate' }, { id: 'real-estate' }, selections,
      (side, update) => { selections[side] = { ...selections[side], ...update } }, value => { amount = value }, () => {})
    select(selector, mode)
    assert.equal(selections[selector].mode, mode)
    assert.equal(selections[other].mode, mode === 'funds' ? 'single-property' : 'funds')
    assert.equal(selections[other].propertyAddress, '')
    assert.equal(selections[other].marketCode, '')
    assert.equal(amount, '')
  }
})


test('asset selection preserves USDT on Ethereum alongside Immobiliare in both directions', async () => {
  const source = await readFile(screenPath, 'utf8')
  const file = ts.createSourceFile('screen.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const definitions = new Map()
  const visit = node => {
    if (ts.isFunctionDeclaration(node) && node.name) definitions.set(node.name.text, node.getText(file))
    if (ts.isVariableStatement(node)) for (const declaration of node.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name)) definitions.set(declaration.name.text, node.getText(file))
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  const code = ['emptySwapRealEstateSelection', 'oppositeSwapRealEstateMode', 'defaultSwapNetworkForAsset',
    'oppositeSwapNetworkForAsset', 'availableSwapAssetsForCounterpart', 'selectSwapAsset'].map(name => definitions.get(name)).join('\n')
  const { outputText } = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } })
  const assets = ['bitcoin', 'usdt', 'xaut', 'real-estate'].map(id => ({ id }))
  const run = (selector, from, to, networks, asset) => {
    const state = { from: assets.find(item => item.id === from), to: assets.find(item => item.id === to), networks,
      selections: { from: { mode: null }, to: { mode: null } } }
    const create = new Function('state', 'SWAP_ASSETS', `
      const swapFromAsset = state.from, swapToAsset = state.to, swapNetworkSelections = state.networks,
        swapRealEstateSelections = state.selections
      const setSwapFromAsset = value => { state.from = value }, setSwapToAsset = value => { state.to = value }
      const setSwapNetworkSelections = update => { state.networks = update(state.networks) }
      const updateSwapRealEstateSelection = (side, update) => { state.selections[side] = { ...state.selections[side], ...update } }
      const setOpenSwapNetworkSelector = () => {}, setOpenSwapMarketSelector = () => {}, setOpenSwapSelector = () => {},
        setSwapAmount = () => {}, setSwapValidationMessage = () => {}, setOwnedPickerMode = () => {}
      ${outputText}
      return { selectSwapAsset, availableSwapAssetsForCounterpart }
    `)(state, assets)
    create.selectSwapAsset(selector, assets.find(item => item.id === asset))
    assert.deepEqual(create.availableSwapAssetsForCounterpart(assets[3]).map(item => item.id), ['usdt', 'real-estate'])
    return state
  }
  const buy = run('to', 'usdt', 'bitcoin', { from: 'ethereum', to: 'blockchain' }, 'real-estate')
  assert.equal(buy.from.id, 'usdt')
  assert.equal(buy.to.id, 'real-estate')
  assert.equal(buy.networks.from, 'ethereum')
  const sell = run('from', 'bitcoin', 'usdt', { from: 'blockchain', to: 'ethereum' }, 'real-estate')
  assert.equal(sell.from.id, 'real-estate')
  assert.equal(sell.to.id, 'usdt')
  assert.equal(sell.networks.to, 'ethereum')
  const switchToUsdt = run('to', 'real-estate', 'real-estate', { from: null, to: null }, 'usdt')
  assert.equal(switchToUsdt.to.id, 'usdt')
  assert.equal(switchToUsdt.networks.to, 'ethereum')
  const switchToRealEstate = run('from', 'usdt', 'real-estate', { from: 'ethereum', to: null }, 'real-estate')
  assert.equal(switchToRealEstate.from.id, 'real-estate')
  assert.equal(switchToRealEstate.to.id, 'real-estate')
})
