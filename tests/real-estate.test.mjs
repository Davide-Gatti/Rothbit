import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../frontend/realEstate.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText
const { abbreviatePropertyAddress, liquidityYieldPercent } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)

test('property display abbreviates the actual address without changing short addresses', () => {
  assert.equal(abbreviatePropertyAddress('short-id'), 'short-id')
  assert.equal(abbreviatePropertyAddress(''), '')
  assert.equal(abbreviatePropertyAddress('0x123456789abcdef'), '0x123...def')
  assert.equal(abbreviatePropertyAddress('rgb:another-property-xyz'), 'rgb:a...xyz')
})

test('liquidity return follows the position values, including losses and undefined bases', () => {
  assert.ok(Math.abs(liquidityYieldPercent(80000, 83736) - 4.67) < 1e-10)
  assert.equal(liquidityYieldPercent(100, 75), -25)
  assert.equal(liquidityYieldPercent(100, 0), -100)
  assert.equal(liquidityYieldPercent(100, 100), 0)
  assert.equal(liquidityYieldPercent(0, 100), null)
  assert.equal(liquidityYieldPercent(0, 0), null)
  assert.equal(liquidityYieldPercent(Infinity, 100), null)
  assert.equal(liquidityYieldPercent(100, NaN), null)
})
