import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { swapAmountEuro, swapFundEuroPrice, swapEuroText } = await loadTypescript(new URL('../frontend/swapEuro.ts', import.meta.url))
const euro = { numerator: 1n, denominator: 1n }, usd = { numerator: 9n, denominator: 10n }

test('both bars value exact amounts in EUR for crypto, TAG and EUR-denominated property conversions', () => {
    assert.equal(swapEuroText(swapAmountEuro('0,01', { numerator: 80000n, denominator: 1n })), '≈ 800,00 EUR')
    assert.equal(swapEuroText(swapAmountEuro('10.123456', usd)), '≈ 9,11 EUR')
    assert.equal(swapEuroText(swapAmountEuro('0.5', { numerator: 3000n, denominator: 1n })), '≈ 1.500,00 EUR')
    const tagPrice = swapFundEuroPrice(100000000n, 250000000n, usd)
    assert.deepEqual(tagPrice, { numerator: 9n, denominator: 4n })
    assert.equal(swapEuroText(swapAmountEuro('12,345678', tagPrice)), '≈ 27,78 EUR')
    assert.equal(swapEuroText(swapAmountEuro('1200,50', euro)), '≈ 1.200,50 EUR')
})
test('formatted output uses Italian grouping, while input uses a decimal point or comma', () => {
    assert.equal(swapEuroText(swapAmountEuro('1.234,56789', usd, true)), '≈ 1.111,11 EUR')
    assert.equal(swapEuroText(swapAmountEuro('1.234', euro, true)), '≈ 1.234,00 EUR')
    assert.equal(swapEuroText(swapAmountEuro('1.234', euro)), '≈ 1,23 EUR')
    assert.deepEqual(swapAmountEuro('0,00000001', { numerator: 100000n, denominator: 1n }), { numerator: 1n, denominator: 1000n })
})
test('zero stays zero without a quote; missing valuation and invalid text never invent a countervalue', () => {
    for (const value of ['', '0', '0.00', '0,00']) assert.equal(swapEuroText(swapAmountEuro(value, null)), '≈ 0,00 EUR')
    for (const value of ['1', '-1', 'abc', '1e2', '1,2,3']) assert.equal(swapEuroText(swapAmountEuro(value, null)), '— EUR')
    for (const [supply, value, price] of [[0n, 1n, usd], [1n, 0n, usd], [1n, 1n, null], [undefined, undefined, usd]]) {
        assert.equal(swapFundEuroPrice(supply, value, price), null)
    }
})
test('all pairs render one stable euro row under each amount, using existing market and fund data', async () => {
    const screen = await readFile(new URL('../frontend/RothbitWalletScreen.tsx', import.meta.url), 'utf8')
    assert.match(screen, /Controvalore in euro da:[\s\S]*?swapEuroText\(swapFromEuro\)/)
    assert.match(screen, /Controvalore in euro a:[\s\S]*?swapEuroText\(swapToEuro\)/)
    assert.equal((screen.match(/style=\{styles.swapEuroValue\}/g) ?? []).length, 2)
    assert.match(screen, /swapEuroValue: \{\s*minHeight: 20/)
    assert.match(screen, /summary.bitcoin.quote\?\.price/)
    assert.match(screen, /summary.xaut.quote\?\.price/)
    assert.match(screen, /externalMarketPair \|\| swapNeedsRealEstateType \? null/)
    assert.match(screen, /propertyConversionRoute \? swapEstimatedEuro \?\? null/)
})
