import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { createEthereumSubmission } = await loadTypescript(new URL('../runtime/ethereumSubmission.ts', import.meta.url))


test('all flows share the persistent account reservation through concurrency, timeout and restart', () => {
    const journal = new Map()
    let identity = '11155111:smart-account'
    const first = createEthereumSubmission(journal, () => identity)
    const second = createEthereumSubmission(journal, () => identity)
    const reservation = first.reserve()
    assert.throws(() => second.reserve(), /in verifica/)
    const restarted = createEthereumSubmission(journal, () => identity)
    assert.throws(() => restarted.reserve(), /in verifica/)
    first.submitted(reservation, 'user-operation')
    restarted.confirmed('transaction-hash', true, 'confirmed')
    assert.throws(() => second.reserve())
    restarted.confirmed('user-operation', undefined, 'confirmed')
    assert.throws(() => second.reserve())
    restarted.confirmed('user-operation', false, 'confirmed')
    second.reserve()
    identity = '1:other-smart-account'
    first.reserve()
})


test('only a proven WDK fee rejection releases a reservation without a hash', () => {
    const journal = new Map()
    const submission = createEthereumSubmission(journal, () => 'account')
    const reservation = submission.reserve()
    submission.rejected(reservation, new Error('timeout'))
    assert.throws(() => submission.reserve())
    submission.rejected(reservation, new Error('Exceeded maximum fee cost for transfer operation.'))
    const next = submission.reserve()
    submission.submitted(next, 'hash')
    submission.rejected(next, new Error('Exceeded maximum fee cost for transaction operation.'))
    assert.throws(() => submission.reserve())
})
