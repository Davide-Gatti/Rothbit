import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { loadTypescript } from './helpers/load-typescript.mjs'


const amounts = await readFile(new URL('../frontend/sellAmount.ts', import.meta.url), 'utf8')
const amountsUrl = 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(amounts, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
}).outputText).toString('base64')
const { validateSwapAmount } = await loadTypescript(new URL('../frontend/swapAmount.ts', import.meta.url), { './sellAmount': amountsUrl })


test('swap enables only for a positive amount within the measured source balance', () => {

    for (const amount of ['', ' ', '0', '-1', 'abc', 'Infinity', '1e-8', '0,000000001']) {
        assert.equal(validateSwapAmount(amount, 123456n, 8).valid, false, amount)
    }
    assert.equal(validateSwapAmount('0,00000001', 123456n, 8).valid, true)
    assert.equal(validateSwapAmount('0.00123456', 123456n, 8).valid, true)
    assert.deepEqual(validateSwapAmount('0,00123457', 123456n, 8), { valid: false, exceedsMaximum: true })
})


test('USDT compares its complete six decimal precision and never rounds the maximum up', () => {

    assert.equal(validateSwapAmount('7,654321', 7654321n, 6).valid, true)
    assert.deepEqual(validateSwapAmount('7,654322', 7654321n, 6), { valid: false, exceedsMaximum: true })
    assert.equal(validateSwapAmount('7,6543211', 7654321n, 6).valid, false)
})


test('missing, failed or zero balances cannot enable swap', () => {

    assert.equal(validateSwapAmount('1', null, 8).valid, false)
    assert.equal(validateSwapAmount('0,00000001', 0n, 8).valid, false)
    assert.equal(validateSwapAmount('0,00000001', 1n, 8).valid, true)
})


test('the button and its handler use the same amount and source balance validation', async () => {

    const screen = await readFile(new URL('../frontend/RothbitWalletScreen.tsx', import.meta.url), 'utf8')
    assert.match(screen, /validateSwapAmount\(swapAmount, swapBalance.maximum, swapBalance.decimals\)/)
    assert.match(screen, /const canSwap = swapAmountValidity.valid && swapSelectionsReady/)
    assert.match(screen, /accessibilityLabel=\{swapButtonLabel\}[\s\S]*?disabled=\{!canSwap\}/)
    assert.match(screen, /swapOperation.quoteExpired \? 'Aggiorna preventivo'/)
    assert.match(screen, /<View style=\{styles.swapFooter\}>\s*<Pressable[\s\S]*?<\/Pressable>\s*<\/View>\}\s*<\/ScrollView>/)
    assert.match(screen, /const handleSwapPress = \(\): void => \{\s*if \(!canSwap\) return/)
    assert.match(screen, /!canSwap && styles.swapSubmitButtonDisabled/)
})
