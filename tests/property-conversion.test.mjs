import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { Interface } from 'ethers'
import { loadTypescript } from './helpers/load-typescript.mjs'


const model = await loadTypescript(new URL('../runtime/propertyConversion.ts', import.meta.url))
const { sepoliaITA03A: deployed } = await loadTypescript(new URL('../runtime/ethereumDeployments.ts', import.meta.url))
const property = '0x9C2A46E7eD767C7bb6f7A5fF59a1F044B9f4210f'
const account = '0xF692ff3297BC7f9a9D6b20Df10EE7dE97af5F492'
const hash = '0x' + 'a'.repeat(64), transactionHash = '0x' + 'b'.repeat(64)
const configuration = { ethereum: { provider: 'https://rpc.example', usdtAddress: deployed.usdt,
    pools: [{ address: deployed.pool, deploymentBlock: deployed.deploymentBlock, category: deployed.category }] } }
const initialState = { property, pool: deployed.pool, tag: deployed.tag, category: deployed.category,
    balance: 20000000000000n, supply: 20000000000000n, value: 500000000000n,
    tagSupply: 0n, tagValue: 0n, deposited: 0n, allowance: 0n }


function fixture(journal = new Map(), direction) {

    const calls = []
    const settings = { state: { ...initialState }, price: { numerator: 9n, denominator: 10n }, fee: 10000n,
        feeBalance: 1000000n, now: 1000, status: 'pending', success: undefined, timeout: false, duringRead: undefined,
        direction, sourceTag: deployed.tag, sourcePool: deployed.pool, event: {},
        ready: true, amount: '90', identity: 'wallet:sepolia:account', category: 'ITA03A', beforeSend: undefined, included: false }
    if (direction === 'tag-to-property') settings.state = { ...initialState, balance: 100000000n, tagSupply: 100000000n,
        tagValue: 100000000n, deposited: 4000000000n, poolPropertyBalance: 4000000000n }
    const session = () => ({ direction: settings.direction, sourceTag: settings.sourceTag, sourcePool: settings.sourcePool, identity: settings.identity, selection: JSON.stringify([settings.amount, settings.category]), ready: settings.ready,
        supported: true, network: 'testnet', address: account, property, category: settings.category, amount: settings.amount, configuration,
        ethereum: {
            quoteSendTransaction: async transactions => { calls.push(['quote', transactions]); return { fee: settings.fee } },
            getTokenBalance: async token => { assert.equal(token, deployed.usdt); return settings.feeBalance },
            sendTransaction: async (transactions, cap, beforeSend) => {
                settings.beforeSend?.()
                beforeSend?.()
                calls.push(['send', transactions, cap])
                assert.ok(journal.get('property-to-tag:v1:' + settings.identity).includes('submitting'))
                if (settings.timeout) throw new Error('timeout')
                return { hash, fee: settings.fee }
            },
            getTransaction: async () => {
                const event = model.conversionAbi.encodeEventLog(model.conversionAbi.getEvent(direction === 'tag-to-property'
                    ? 'TAGConvertedToProperty' : 'PropertyConvertedToTAG'), direction === 'tag-to-property'
                    ? [settings.event.user ?? account, settings.event.property ?? property, settings.event.tagAmount ?? 100000000n,
                        settings.event.propertyAmount ?? 3992000000n, settings.event.feeTAG ?? 200000n]
                    : [account, property, 4000000000n, 100000000n, 0n])
                return { hash, transactionHash, finality: settings.status, success: settings.success,
                    receipt: { logs: [{ ...event, address: settings.event.pool ?? deployed.pool }] } }
            }
        } })
    const create = () => model.createPropertyConversion({ session, journal, now: () => settings.now,
        readConfirmation: async (initial, transaction) => {
            assert.equal(transaction, transactionHash)
            return settings.included ? '0x' + 'c'.repeat(64) : null
        },
        readState: async () => { const state = { ...settings.state }; settings.duringRead?.(); return state },
        readMarket: async () => ({ ...settings.price }), resolveToken: async () => ({ address: deployed.usdt, decimals: 6 }) })
    return { settings, calls, journal, create, controller: create() }
}


test('ABI calldata matches the deployed artifacts and the batch authorizes only the requested amount', async () => {

    const artifact = JSON.parse(await readFile(new URL('../contracts/deployments/ethereum/sepolia/ITA03A/artifacts/LiquidityPool.json', import.meta.url)))
    const abi = new Interface(artifact.abi)
    const calls = model.conversionCalls(initialState, 4000000000n)
    assert.equal(calls.length, 2)
    assert.deepEqual(calls.map(call => call.to), [property, deployed.pool])
    assert.ok(calls.every(call => call.value === 0n))
    assert.equal(model.conversionAbi.parseTransaction(calls[0]).name, 'approve')
    assert.equal(model.conversionAbi.parseTransaction(calls[0]).args[1], 4000000000n)
    const converted = abi.parseTransaction(calls[1])
    assert.equal(converted.name, 'propertyToTAG')
    assert.deepEqual([...converted.args], [property, 4000000000n])
    assert.equal(model.conversionCalls({ ...initialState, allowance: 4000000000n }, 4000000000n).length, 1)
})


test('EUR conversion, bootstrap and subsequent deposits use exact integers and contract fee rules', () => {

    const price = { numerator: 9n, denominator: 10n }
    const first = model.estimatePropertyConversion(initialState, '90', price)
    assert.equal(first.propertyAmount, 4000000000n)
    assert.equal(first.netTAG, 100000000n)
    assert.equal(first.feeTAG, 0n)
    assert.deepEqual(first.euro, { numerator: 90n, denominator: 1n })
    assert.equal(first.maximum, 45000000n)
    const later = model.estimatePropertyConversion({ ...initialState, tagSupply: 100000000n, tagValue: 100000000n, deposited: 4000000000n }, '90', price)
    assert.equal(later.netTAG, 99800000n)
    assert.equal(later.feeTAG, 200000n)
    assert.deepEqual(later.euro, { numerator: 4491n, denominator: 50n })
    const huge = 900719925474099312345n
    const exact = model.estimatePropertyConversion({ ...initialState, supply: huge, balance: huge, value: huge }, '0,01', { numerator: 1n, denominator: 1n })
    assert.equal(exact.propertyAmount, 10000n)
    for (const amount of ['0', '-1', 'abc', '450000.01', '0.001']) assert.throws(() => model.estimatePropertyConversion(initialState, amount, price))
    assert.throws(() => model.estimatePropertyConversion({ ...initialState, tagValue: 1n }, '90', price), /TAG non valida/)
    assert.throws(() => model.estimatePropertyConversion({ ...initialState, value: 1n }, '0.01', price))
})


test('the deployment resolver excludes mainnet, other categories and unverified pool mappings', () => {

    assert.equal(model.conversionPool('testnet', 'ITA03A', configuration).pool, deployed.pool)
    for (const [network, category, config] of [['mainnet', 'ITA03A', configuration], ['testnet', 'ita03a', configuration],
        ['testnet', 'ITA04A', configuration], ['testnet', 'ITA03A', {}],
        ['testnet', 'ITA03A', { ethereum: { pools: [{ ...configuration.ethereum.pools[0], address: account }] } }]]) {
        assert.throws(() => model.conversionPool(network, category, config), /non disponibile/)
    }
})


test('preparation never sends; confirmation caps the fee and reports actual received TAG only after execution', async () => {

    const app = fixture()
    const quote = await app.controller.prepare()
    assert.equal(quote.fee, 10000n)
    assert.equal(quote.maxFee, quote.fee)
    assert.equal(app.calls.filter(call => call[0] === 'send').length, 0)
    assert.equal((await app.controller.submit(quote)).status, 'pending')
    assert.equal(app.calls.find(call => call[0] === 'send')[2], 10000n)
    assert.equal((await app.controller.refresh()).status, 'pending')
    app.settings.status = 'confirmed'
    assert.equal((await app.controller.refresh()).status, 'pending', 'Bundling alone does not prove UserOperation success')
    app.settings.success = true
    assert.equal((await app.controller.refresh()).status, 'pending', 'A receipt must also be visible on the balance provider')
    assert.equal(app.controller.saved().receivedTAG, undefined)
    assert.throws(() => app.controller.reset(), /ancora in verifica/)
    app.settings.included = true
    const result = await app.controller.refresh()
    assert.equal(result.status, 'confirmed')
    assert.match(result.confirmedBlockHash, /^0x[0-9a-f]{64}$/)
    assert.equal(result.receivedTAG, '100000000')
    assert.equal(result.transactionHash, transactionHash)
    await assert.rejects(app.controller.submit(quote), /già registrata/)
    app.controller.reset()
    assert.equal(app.controller.saved(), null)
})


test('confirmed records remain completed after restart without waiting for finalization', async () => {

    const app = fixture()
    await app.controller.submit(await app.controller.prepare())
    app.settings.status = 'confirmed'; app.settings.success = true; app.settings.included = true
    assert.equal((await app.controller.refresh()).status, 'confirmed')
    assert.equal(app.create().saved().status, 'confirmed')
    assert.equal((await app.create().refresh()).status, 'confirmed')
    assert.equal(app.calls.filter(call => call[0] === 'send').length, 1)
})


test('expired or changed quotes, valuation, authorization, fees, balance and session never broadcast', async () => {

    for (const change of [app => { app.settings.now += 60000 }, app => { app.settings.amount = '100' },
        app => { app.settings.state.value += 1n }, app => { app.settings.state.tagSupply = 1n },
        app => { app.settings.price.numerator = 8n }, app => { app.settings.state.allowance = 4000000000n },
        app => { app.settings.fee++ }, app => { app.settings.feeBalance = 0n },
        app => { app.settings.ready = false }, app => { app.settings.identity = 'another-wallet' },
        app => { app.settings.category = 'ita03a' }]) {
        const app = fixture()
        const quote = await app.controller.prepare()
        change(app)
        await assert.rejects(app.controller.submit(quote))
        assert.equal(app.calls.filter(call => call[0] === 'send').length, 0)
        assert.equal(app.controller.saved(), null)
    }
    const app = fixture()
    app.settings.duringRead = () => { app.settings.ready = false }
    await assert.rejects(app.controller.prepare(), /annullata/)
    assert.equal(app.calls.length, 0)
})


test('a timeout survives restart and changing selections cannot repeat an uncertain conversion', async () => {

    const app = fixture()
    const quote = await app.controller.prepare()
    app.settings.timeout = true
    await assert.rejects(app.controller.submit(quote), /timeout/)
    const restarted = app.create()
    assert.equal(restarted.saved().status, 'uncertain')
    app.settings.amount = '200'
    await assert.rejects(restarted.prepare(), /già registrata/)
    assert.throws(() => restarted.reset(), /ancora in verifica/)
    assert.equal(app.calls.filter(call => call[0] === 'send').length, 1)
})


test('pending conversions resume after restart, serialize submits and retain failed execution', async () => {

    const app = fixture()
    const quote = await app.controller.prepare()
    const first = app.controller.submit(quote)
    await assert.rejects(app.controller.submit(quote), /già in corso/)
    await first
    const restarted = app.create()
    assert.equal(restarted.saved().hash, hash)
    app.settings.success = false
    app.settings.status = 'confirmed'
    assert.equal((await restarted.refresh()).status, 'failed')
    assert.equal(restarted.saved().receivedTAG, undefined)
    assert.equal(app.calls.filter(call => call[0] === 'send').length, 1)
})


test('a wallet change or expiry during the final WDK balance check is a proven pre-broadcast failure', async () => {

    for (const change of [app => { app.settings.ready = false }, app => { app.settings.now += 60000 }]) {
        const app = fixture()
        const quote = await app.controller.prepare()
        app.settings.beforeSend = () => change(app)
        await assert.rejects(app.controller.submit(quote))
        assert.equal(app.calls.filter(call => call[0] === 'send').length, 0)
        assert.equal(app.controller.saved().status, 'failed')
    }
})


function rpcNode(update = {}) {

    const calls = []
    const fetcher = async (url, options) => {
        const body = JSON.parse(options.body)
        calls.push(body)
        let result
        if (body.method === 'eth_chainId') result = update.chain ?? '0xaa36a7'
        else if (body.method === 'eth_getBlockByNumber') result = { number: '0xffffff' }
        else {
            assert.equal(body.method, 'eth_call')
            assert.equal(body.params[1], '0xffffff')
            const transaction = model.conversionAbi.parseTransaction(body.params[0])
            const tag = body.params[0].to.toLowerCase() === deployed.tag.toLowerCase()
            const snapshot = update.state ?? initialState
            const values = { poolTAG: update.category ?? deployed.category, TAG: update.tag ?? deployed.tag, USDT: deployed.usdt,
                getTAG: update.category ?? deployed.category, pool: update.pool ?? deployed.pool, allowedProperties: update.allowed ?? true,
                balanceOf: transaction.name === 'balanceOf' && transaction.args[0].toLowerCase() === deployed.pool.toLowerCase()
                    ? snapshot.poolPropertyBalance ?? 0n : snapshot.balance, totalSupply: tag ? snapshot.tagSupply : snapshot.supply,
                getValue: tag ? snapshot.tagValue : snapshot.value, decimals: update.decimals ?? 6,
                depositedProperties: snapshot.deposited, allowance: snapshot.allowance }
            result = model.conversionAbi.encodeFunctionResult(transaction.name, [values[transaction.name]])
        }
        return Response.json({ jsonrpc: '2.0', id: body.id, result })
    }
    return { calls, fetcher }
}


test('RPC validates the network, whitelist and permanent links at a pinned block', async () => {

    const rpc = rpcNode()
    assert.deepEqual(await model.readConversionState('testnet', account, property, 'ITA03A', configuration, undefined, rpc.fetcher), initialState)
    for (const update of [{ chain: '0x1' }, { category: 'ita03a' }, { allowed: false }, { pool: account }, { tag: property }, { decimals: 18 }]) {
        await assert.rejects(model.readConversionState('testnet', account, property, 'ITA03A', configuration, undefined, rpcNode(update).fetcher))
    }
    assert.equal(rpc.calls.some(call => call.method === 'eth_getLogs'), false)
})


test('one confirmation requires a canonical receipt on the balance provider, without finalized reads', async () => {

    const blockHash = '0x' + 'c'.repeat(64)
    const initial = { network: 'testnet', configuration }
    const check = async (update = {}) => {
        const calls = []
        const fetcher = async (url, options) => {
            assert.equal(url, configuration.ethereum.provider + '/')
            const body = JSON.parse(options.body)
            calls.push(body)
            if (update.error && body.method === 'eth_getBlockByNumber') return Response.json({ error: { message: 'unavailable' } })
            const result = body.method === 'eth_chainId' ? update.chain ?? '0xaa36a7'
                : body.method === 'eth_getTransactionReceipt' ? update.receipt === null ? null : {
                    transactionHash: update.transaction ?? transactionHash, blockNumber: '0x20', blockHash, status: update.status ?? '0x1' }
                : body.params[0] === 'latest' ? { number: update.latest ?? '0x20' }
                : { number: '0x20', hash: update.canonicalHash ?? blockHash }
            return Response.json({ result })
        }
        return { result: await model.readConversionConfirmation(initial, transactionHash, fetcher), calls }
    }
    assert.equal((await check({ latest: '0x1f' })).result, null)
    assert.equal((await check({ receipt: null })).result, null)
    assert.equal((await check({ status: '0x0' })).result, null)
    assert.equal((await check({ canonicalHash: hash })).result, null, 'A receipt from a replaced block is not confirmed')
    const verified = await check()
    assert.equal(verified.result, blockHash)
    assert.ok(!verified.calls.some(call => call.params[0] === 'finalized'))
    assert.ok(verified.calls.some(call => call.method === 'eth_getTransactionReceipt' && call.params[0] === transactionHash))
    assert.ok(verified.calls.some(call => call.method === 'eth_getBlockByNumber' && call.params[0] === 'latest'))
    await assert.rejects(check({ chain: '0x1' }), /Rete Ethereum errata/)
    await assert.rejects(check({ transaction: hash }), /Ricevuta/)
    await assert.rejects(check({ error: true }), /non verificabile/)
})



test('TAG redemption uses the deployed ABI, approves only the fee and protects the Property output', async () => {

    const app = fixture(new Map(), 'tag-to-property')
    const quote = await app.controller.prepare()
    assert.equal(quote.tagAmount, 100000000n)
    assert.equal(quote.feeTAG, 200000n)
    assert.equal(quote.propertyAmount, 3992000000n)
    assert.deepEqual(quote.euro, { numerator: 4491n, denominator: 50n })
    assert.equal(app.calls.filter(call => call[0] === 'send').length, 0)
    const artifact = JSON.parse(await readFile(new URL('../contracts/deployments/ethereum/sepolia/ITA03A/artifacts/LiquidityPool.json', import.meta.url)))
    const abi = new Interface(artifact.abi)
    const calls = app.calls.find(call => call[0] === 'quote')[1]
    assert.deepEqual(calls.map(call => call.to), [deployed.tag, deployed.pool])
    assert.ok(calls.every(call => call.value === 0n))
    const tagArtifact = JSON.parse(await readFile(new URL('../contracts/deployments/ethereum/sepolia/ITA03A/artifacts/TAG.json', import.meta.url)))
    assert.deepEqual([...new Interface(tagArtifact.abi).parseTransaction(calls[0]).args], [deployed.pool, 200000n])
    assert.equal(abi.parseTransaction(calls[1]).name, 'TAGtoProperty')
    assert.deepEqual([...abi.parseTransaction(calls[1]).args], [property, 100000000n, 3992000000n])
    assert.equal(model.tagConversionCalls({ ...app.settings.state, allowance: 200000n }, quote.tagAmount, quote.propertyAmount).length, 1)
    const saved = await app.controller.submit(quote)
    assert.equal(saved.direction, 'tag-to-property')
    assert.equal(saved.tagAmount, '100000000')
    assert.equal(saved.feeTAG, '200000')
    assert.equal(app.calls.find(call => call[0] === 'send')[2], quote.maxFee)
})


test('redemption estimates reject insufficient TAG, unavailable collateral and rounding dust', () => {

    const app = fixture(new Map(), 'tag-to-property')
    const state = app.settings.state, price = app.settings.price
    assert.equal(model.estimateTAGConversion(state, '90', price).maximum, 9000n)
    for (const update of [{ balance: 99999999n }, { tagSupply: 0n }, { tagValue: 0n }, { supply: 0n },
        { value: 0n }, { deposited: 3991999999n }, { poolPropertyBalance: 3991999999n },
        { poolPropertyBalance: undefined }, { allowance: -1n }, { deposited: state.supply + 1n }]) {
        assert.throws(() => model.estimateTAGConversion({ ...state, ...update }, '90', price))
    }
    for (const amount of ['0', '-1', 'abc', '90.01', '0.001']) assert.throws(() => model.estimateTAGConversion(state, amount, price))
    assert.throws(() => model.estimateTAGConversion({ ...state, value: state.value * 10000000n }, '0.01', price), /troppo piccolo/)
    const huge = 900719925474099312345n
    const large = { ...state, supply: huge, value: huge, balance: huge, tagSupply: huge, tagValue: huge,
        deposited: huge, poolPropertyBalance: huge }
    assert.equal(model.estimateTAGConversion(large, '90', { numerator: 1n, denominator: 1n }).propertyAmount, 89820000n)
})


test('the last fee-free redemption releases the recorded collateral including its rounding remainder', () => {

    const state = { ...initialState, balance: 499n, tagSupply: 499n, tagValue: 499n, supply: 1000n, value: 1001n,
        deposited: 499n, poolPropertyBalance: 499n }
    const result = model.estimateTAGConversion(state, '499', { numerator: 1000000n, denominator: 1n })
    assert.equal(result.tagAmount, 499n)
    assert.equal(result.feeTAG, 0n)
    assert.equal(result.propertyAmount, 499n)
    assert.equal(model.tagConversionCalls(state, 499n, 499n).length, 1)
    assert.throws(() => model.estimateTAGConversion({ ...state, deposited: 498n }, '499', { numerator: 1000000n, denominator: 1n }), /altri immobili/)
})


test('redemption RPC pins TAG balance and allowance and the pool Property balance to the same block', async () => {

    const app = fixture(new Map(), 'tag-to-property')
    const rpc = rpcNode({ state: app.settings.state })
    const state = await model.readConversionState('testnet', account, property, 'ITA03A', configuration, undefined, rpc.fetcher, 'tag-to-property')
    assert.deepEqual(state, app.settings.state)
    const calls = rpc.calls.filter(call => call.method === 'eth_call').map(call => ({ ...call.params[0], parsed: model.conversionAbi.parseTransaction(call.params[0]) }))
    assert.ok(calls.some(call => call.to === deployed.tag && call.parsed.name === 'balanceOf' && call.parsed.args[0] === account))
    assert.ok(calls.some(call => call.to === deployed.tag && call.parsed.name === 'allowance'))
    assert.ok(calls.some(call => call.to === property && call.parsed.name === 'balanceOf' && call.parsed.args[0] === deployed.pool))
    assert.equal(rpc.calls.some(call => call.method === 'eth_getLogs'), false)
})


test('redemption requires a fresh quote, the verified source fund and sufficient USDT', async () => {

    for (const change of [app => { app.settings.now += 60000 }, app => { app.settings.fee++ },
        app => { app.settings.feeBalance = 0n }, app => { app.settings.state.poolPropertyBalance-- },
        app => { app.settings.state.allowance = 200000n }, app => { app.settings.direction = 'property-to-tag' }]) {
        const app = fixture(new Map(), 'tag-to-property')
        const quote = await app.controller.prepare()
        change(app)
        await assert.rejects(app.controller.submit(quote))
        assert.equal(app.calls.filter(call => call[0] === 'send').length, 0)
    }
    for (const field of ['sourceTag', 'sourcePool']) {
        const app = fixture(new Map(), 'tag-to-property')
        app.settings[field] = property
        await assert.rejects(app.controller.prepare(), /Fondo posseduto incompatibile/)
    }
})


test('redemption survives reopening and confirms only the matching event in a canonical receipt', async () => {

    const app = fixture(new Map(), 'tag-to-property')
    await app.controller.submit(await app.controller.prepare())
    app.settings.direction = 'property-to-tag'
    const reopened = app.create()
    assert.equal(reopened.saved().direction, 'tag-to-property')
    await assert.rejects(reopened.prepare(), /già registrata/)
    assert.throws(() => reopened.reset(), /ancora in verifica/)
    app.settings.status = 'confirmed'; app.settings.success = true
    assert.equal((await reopened.refresh()).status, 'pending')
    app.settings.included = true
    for (const event of [{ pool: property }, { user: property }, { property: account }, { tagAmount: 99999999n },
        { feeTAG: 0n }, { propertyAmount: 3991999999n }]) {
        app.settings.event = event
        const result = await reopened.refresh()
        assert.equal(result.status, 'pending')
        assert.equal(result.receivedProperty, undefined)
    }
    app.settings.event = { propertyAmount: 3992000001n }
    const confirmed = await reopened.refresh()
    assert.equal(confirmed.status, 'confirmed')
    assert.equal(confirmed.receivedProperty, '3992000001')
    assert.equal(confirmed.receivedTAG, undefined)
    assert.equal(app.create().saved().receivedProperty, '3992000001')
    reopened.reset()
    assert.equal(reopened.saved(), null)
    assert.equal(app.calls.filter(call => call[0] === 'send').length, 1)
})


test('redemption rejects an absent mapping entry before calling an arbitrary destination contract', async () => {

    for (const destination of [account, property]) {
        const rpc = rpcNode()
        await assert.rejects(model.readConversionState('testnet', account, destination, 'ITA03A', configuration,
            undefined, rpc.fetcher, 'tag-to-property'), { message: 'indirizzo immobile non disponibile' })
        const calls = rpc.calls.filter(call => call.method === 'eth_call')
        assert.equal(calls.length, 1)
        assert.equal(calls[0].params[0].to, deployed.pool)
        const parsed = model.conversionAbi.parseTransaction(calls[0].params[0])
        assert.equal(parsed.name, 'depositedProperties')
        assert.equal(parsed.args[0], destination)
    }
})


test('missing collateral never reaches fee estimation or submission and is rechecked after approval', async () => {

    const app = fixture(new Map(), 'tag-to-property')
    app.settings.state.deposited = 0n
    await assert.rejects(app.controller.prepare(), { message: 'indirizzo immobile non disponibile' })
    assert.equal(app.calls.length, 0)
    app.settings.state.deposited = 4000000000n
    const quote = await app.controller.prepare()
    app.settings.state.deposited = 0n
    await assert.rejects(app.controller.submit(quote), { message: 'indirizzo immobile non disponibile' })
    assert.equal(app.calls.filter(call => call[0] === 'send').length, 0)
    assert.equal(app.controller.saved(), null)
})
