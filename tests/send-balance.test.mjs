import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { loadTypescript } from './helpers/load-typescript.mjs'


const dependencies = {}
for (const name of ['currency', 'walletSummary']) {
    const source = await readFile(new URL(`../frontend/${name}.ts`, import.meta.url), 'utf8')
    dependencies['./' + name] = 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
    }).outputText).toString('base64')
}
const { sendAvailableBalance } = await loadTypescript(new URL('../frontend/sendBalance.ts', import.meta.url), dependencies)
const summary = {
    bitcoin: { quantity: 123456n, balanceStatus: 'ready' }, usdt: { quantity: 7654321n, balanceStatus: 'ready' }
}


test('send displays the real BTC and USDT quantities in their native units', () => {

    assert.deepEqual(sendAvailableBalance('bitcoin', 'blockchain', summary), {
        text: '0,00123456 BTC', maximum: 123456n, decimals: 8
    })
    assert.deepEqual(sendAvailableBalance('usdt', 'ethereum', summary), {
        text: '7,654321 USDT', maximum: 7654321n, decimals: 6
    })
    assert.equal(sendAvailableBalance('bitcoin', 'blockchain', { ...summary,
        bitcoin: { quantity: 0n, balanceStatus: 'ready' } }).text, '0 BTC')
})


test('unavailable send routes display zero regardless of the underlying wallet balances', () => {

    for (const [asset, network, unit] of [['xaut', 'ethereum', 'XAUT'], ['bitcoin', 'lightning', 'BTC'], ['usdt', 'rgb', 'USDT']]) {
        const balance = sendAvailableBalance(asset, network, summary)
        assert.equal(balance.text, '0 ' + unit)
        assert.equal(balance.maximum, 0n)
    }
})


test('Property uses the live EUR value and never falls back to a mock conversion', () => {

    const euro = { numerator: 1000000n, denominator: 11n }
    assert.deepEqual(sendAvailableBalance('real-estate', 'ethereum', summary, { euro, status: 'ready' }), {
        text: '90.909,09 EUR', maximum: 9090909n, decimals: 2
    })
    for (const status of ['stale', 'unavailable']) {
        const balance = sendAvailableBalance('real-estate', 'ethereum', summary, { euro, status })
        assert.equal(balance.text, '90.909,09 EUR · Non aggiornato')
        assert.equal(balance.maximum, null)
    }
    assert.equal(sendAvailableBalance('real-estate', 'ethereum', summary).text, 'Saldo non disponibile')
    assert.equal(sendAvailableBalance('real-estate', 'ethereum', summary).maximum, null)
})


test('missing or stale real balances never authorize sending', () => {

    for (const status of ['stale', 'unavailable']) {
        const balance = sendAvailableBalance('bitcoin', 'blockchain', { ...summary,
            bitcoin: { quantity: 123456n, balanceStatus: status } })
        assert.equal(balance.maximum, null)
        assert.equal(balance.text, '0,00123456 BTC · Non aggiornato')
    }
    const missing = sendAvailableBalance('usdt', 'ethereum', { ...summary, usdt: { balanceStatus: 'unavailable' } })
    assert.equal(missing.maximum, null)
    assert.equal(missing.text, 'Saldo non disponibile')
})
