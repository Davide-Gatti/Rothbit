import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { invitationCode, readWalletInvitation, saveWalletInvitation, tokenizationInvitation } =
    await loadTypescript(new URL('../runtime/walletInvitation.ts', import.meta.url))
const inviter = '0x1111111111111111111111111111111111111111'


test('only complete nonzero Ethereum addresses can be used as invitation codes', () => {
    assert.equal(invitationCode('  ' + inviter + '\n'), inviter)
    for (const code of ['', 'K9XXXP9T', '0x1111...1111', '0x' + '0'.repeat(40), inviter + '\nextra']) {
        assert.throws(() => invitationCode(code))
    }
})


test('invitation records survive reload, distinguish wallets and preserve an explicit choice without an inviter', () => {
    const data = new Map()
    const storage = { getString: key => data.get(key), set: (key, value) => data.set(key, value) }
    saveWalletInvitation(storage, 'invited', inviter)
    saveWalletInvitation(storage, 'independent', null)
    assert.equal(readWalletInvitation(storage, 'invited'), inviter)
    assert.equal(readWalletInvitation(storage, 'independent'), null)
    assert.equal(readWalletInvitation(storage, 'legacy-wallet'), null)
    assert.equal(readWalletInvitation(storage, null), null)
    assert.throws(() => saveWalletInvitation(storage, '', inviter))
    for (const value of ['invalid JSON', '{"version":2,"code":null}', '{"version":1}', '{"version":1,"code":"fake"}']) {
        data.set('wallet-invitation:v1:invited', value)
        assert.throws(() => readWalletInvitation(storage, 'invited'))
    }
})


test('WhatsApp includes the entered invitation in full and never substitutes the sender address', () => {
    const message = 'Richiesta di tokenizzazione immobiliare: tipo di asset = #ITA03A, videochiamata = 20/10/2026 14:30' + tokenizationInvitation(inviter)
    const url = new URL('https://wa.me/3714591198?text=' + encodeURIComponent(message))
    assert.equal(url.searchParams.get('text'), message)
    assert.ok(message.endsWith('codice di invito = ' + inviter))
    assert.equal(tokenizationInvitation(null), ', codice di invito = nessuno')
    assert.throws(() => tokenizationInvitation('0x1111...1111'))
})
