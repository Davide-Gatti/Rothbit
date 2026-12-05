import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../frontend/currency.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText
const { usdToEur, eurToUsd, formatEur, usdAsEur, estimateSwap, liquidityValues } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)

test('fixed EUR rate and Italian formatting preserve economic value', () => {
  assert.equal(usdAsEur(1161), '1.000,00 EUR')
  assert.equal(formatEur(usdToEur(1)), '0,86')
  for (const value of [0, 1, 22, 1298, 250854, 99999999]) {
    assert.ok(Math.abs(eurToUsd(usdToEur(value)) - value) < 1e-7)
  }
  assert.equal(formatEur([35000, 8854, 7000, 200000].map(usdToEur).reduce((a, b) => a + b)), formatEur(usdToEur(250854)))
})

test('swap prices convert Immobiliare at one EUR per unit in both directions', () => {
  assert.equal(estimateSwap('100', 'real-estate', 'usdt'), '116,1')
  assert.equal(estimateSwap('116,1', 'usdt', 'real-estate'), '100,00')
  assert.equal(estimateSwap('116.1', 'usdt', 'real-estate'), '100,00')
  assert.equal(estimateSwap('1', 'bitcoin', 'usdt'), '90.000')
  assert.equal(estimateSwap('1', 'xaut', 'bitcoin'), '0,03333333')
  assert.equal(estimateSwap('1', 'usdt', 'usdt'), '1')
  for (const value of ['', ' ', 'abc', '-1', '0', '1,2,3', 'Infinity', '9'.repeat(400)]) {
    assert.equal(estimateSwap(value, 'usdt', 'real-estate'), null)
  }
})

test('liquidity derives equal value legs and totals before rounding', () => {
  assert.deepEqual(liquidityValues('1.161', 'usdt'), { usdt: '1.161', realEstate: '1.000,00', total: '2.000,00' })
  assert.deepEqual(liquidityValues('1.000', 'rothbit'), { usdt: '1.161', realEstate: '1.000', total: '2.000,00' })
  assert.deepEqual(liquidityValues('100', 'rothbit'), { usdt: '116,1', realEstate: '100', total: '200,00' })
  assert.equal(liquidityValues('3', 'usdt').total, '5,17')
  for (const value of ['', 'abc', '-2', '1,2', '1.2']) {
    assert.deepEqual(liquidityValues(value, 'usdt'), { usdt: '', realEstate: '', total: '0,00' })
  }
})

test('Android integer inputs never receive derived decimals', async () => {
  const screen = await readFile(new URL('../frontend/RothbitWalletScreen.tsx', import.meta.url), 'utf8')
  for (const source of ['usdt', 'rothbit']) {
    assert.ok(screen.includes(`value={liquiditySource === '${source}' ? liquidityAmount : ''}`))
  }
  assert.match(screen, /<Text pointerEvents="none"[\s\S]*?\{liquidity\.usdt\}/)
  assert.match(screen, /<Text pointerEvents="none"[\s\S]*?\{liquidity\.realEstate\}/)
  assert.doesNotMatch(screen, /value=\{liquidity\.(?:usdt|realEstate)\}/)
})
