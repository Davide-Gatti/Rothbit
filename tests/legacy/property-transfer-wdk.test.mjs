import assert from 'node:assert/strict'
import test from 'node:test'
import propertyOperations from '../../modules/rothbit-wdk-tron-gasfree/property.cjs'

const signer = 'TKG45Zu66JdFe55VmT72g2wDepJ4j3hjfT'
const gasfree = 'TXyANctgR92QW4RAGpHSYkPJ39GPcyo63U'
const property = 'TSTR86GV9aKUyTw5GSNQoZYqeYkRfdUcd1'

function fixture() {
    const calls = [], state = { fee: 3500000n, trx: 100000000n, simulation: { result: true }, balance: 21000000000000n }
    const owner = { _config: {}, _tronWeb: { transactionBuilder: { triggerConstantContract: async (...args) => {
        calls.push(['simulate', ...args]); return { result: state.simulation }
    } } }, getAddress: async () => signer, getBalance: async () => state.trx, getTokenBalance: async () => state.balance,
        quoteSendTransaction: async tx => { calls.push(['quote', tx]); return { fee: state.fee } },
        sendTransaction: async tx => { calls.push(['signed', tx, owner._config.transactionMaxFee]); return { hash: 'a'.repeat(64), fee: state.fee } },
        getTransaction: async hash => ({ hash, finality: 'final', success: false }) }
    const account = { _ownerAccount: owner, getAddress: async () => gasfree, getTokenBalance: async () => state.balance }
    propertyOperations(account)
    return { account, owner, state, calls, transfer: { token: property, recipient: signer, amount: state.balance, recover: true } }
}

test('GasFree recovery calls retrieve on the holding account and WDK signs with its native account', async () => {
    const app = fixture()
    assert.deepEqual(await app.account.getPropertyFeeAccount(), { address: signer, balance: 100000000n })
    await app.account.transferProperty(app.transfer, 4000000n)
    const signed = app.calls.find(c => c[0] === 'signed')
    assert.deepEqual(signed[1], { contractAddress: gasfree, functionSelector: 'retrieve(address)',
        parameters: [{ type: 'address', value: property }], options: { feeLimit: 4000000 } })
    assert.equal(signed[2], 4000000n)
    assert.equal(app.owner._config.transactionMaxFee, undefined)
})

test('ordinary Property send builds a standard TRC20 transfer and uses a native receipt', async () => {
    const app = fixture()
    await app.account.transferProperty({ ...app.transfer, recipient: gasfree, amount: 7000000000n, recover: false }, 4000000n)
    const tx = app.calls.find(c => c[0] === 'signed')[1]
    assert.equal(tx.contractAddress, property)
    assert.equal(tx.functionSelector, 'transfer(address,uint256)')
    assert.deepEqual(tx.parameters, [{ type: 'address', value: gasfree }, { type: 'uint256', value: '7000000000' }])
    assert.equal((await app.account.getPropertyTransaction('hash')).success, false)
})

test('recovery rejects wrong owner destinations, changing balance, reverted simulations and excess fees before signing', async () => {
    for (const change of [app => app.transfer.recipient = gasfree, app => app.state.balance--,
        app => app.state.simulation = { result: true, message: 'REVERT' }, app => app.state.fee = 5000000n,
        app => app.state.trx = 0n]) {
        const app = fixture(); change(app)
        await assert.rejects(app.account.transferProperty(app.transfer, 4000000n))
        assert.equal(app.calls.some(c => c[0] === 'signed'), false)
    }
})
