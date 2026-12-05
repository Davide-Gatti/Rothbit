import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../frontend/euroTrade.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText
const { parseEuroTradeCents, MIN_EURO_TRADE_CENTS } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)

test('Compra and Vendi enforce the exact 20 EUR boundary', () => {
  for (const [input, cents] of [['0', 0], ['19,99', 1999], ['20', 2000], ['20,00', 2000], ['20.01', 2001], [' 25,5 ', 2550]]) {
    assert.equal(parseEuroTradeCents(input), cents)
    assert.equal(parseEuroTradeCents(input) >= MIN_EURO_TRADE_CENTS, cents >= 2000)
  }
  for (const input of ['', ' ', '-20', 'abc', '20,001', '1.000,00', '1e3', '20,', 'Infinity', '9'.repeat(30)]) {
    assert.equal(parseEuroTradeCents(input), null)
  }
})

test('euro screen connects purchases and crypto sales with independent availability', async () => {
  const screen = await readFile(new URL('../frontend/RothbitWalletScreen.tsx', import.meta.url), 'utf8')
  assert.match(screen, /EURO_TRADE_ASSETS = WALLET_ASSETS.filter\(\(asset\) => asset.id !== 'real-estate'\)/)
  assert.match(screen, /euroTradeCents >= MIN_EURO_TRADE_CENTS/)
  assert.match(screen, /setEuroTradeAsset\(null\)[\s\S]*?setEuroTradeAmount\(''\)[\s\S]*?setSelectedEuroAction\(action\)/)
  assert.match(screen, /EURO_TRADE_ASSETS.map[\s\S]*?accessibilityRole="radio"[\s\S]*?onPress=\{\(\) => setEuroTradeAsset\(asset\)\}/)
  assert.match(screen, /selectedEuroAction === 'buy' \? <EuroBuyFlow/)
  assert.match(screen, /onAvailability=\{setBuyAvailability\}/)
  assert.match(screen, /<EuroSellFlow/)
  assert.match(screen, /onAvailability=\{setSellAvailability\}/)
  assert.doesNotMatch(screen, /Vendita per euro non disponibile/)
})
