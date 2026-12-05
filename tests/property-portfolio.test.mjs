import assert from 'node:assert/strict'
import test from 'node:test'
import { Interface, id } from 'ethers'
import { loadTypescript } from './helpers/load-typescript.mjs'


const property = await loadTypescript(new URL('../runtime/propertyPortfolio.ts', import.meta.url))
const owner = '0x1111111111111111111111111111111111111111'
const contract = '0x2222222222222222222222222222222222222222'
const pool = '0x3333333333333333333333333333333333333333'
const tagAddress = '0x4444444444444444444444444444444444444444'
const pools = [{ address: pool, deploymentBlock: 1, category: 'ITA03A' }]
const snapshot = { address: contract, tag: 'ITA03A', balance: 21000000000000n, supply: 21000000000000n,
    value: 300000000000n, decimals: 6, block: 4002 }
const abi = new Interface(['function allowedProperties(address) view returns (bool)', 'function poolTAG() view returns (string)',
    'function TAG() view returns (address)', 'function pool() view returns (address)', 'function getTAG() view returns (string)',
    'function balanceOf(address) view returns (uint256)', 'function totalSupply() view returns (uint256)',
    'function getValue() view returns (uint256)', 'function decimals() view returns (uint8)'])


function node(overrides = {}) {
    const calls = []
    const fetcher = async (url, options) => {
        const body = JSON.parse(options.body)
        calls.push(body)
        let result
        if (body.method === 'eth_chainId') result = overrides.chain ?? '0xaa36a7'
        else if (body.method === 'eth_getBlockByNumber') {
            assert.equal(body.params[0], 'latest', 'Portfolio reads require only one included block')
            result = { number: overrides.block ?? '0xfa2' }
        }
        else if (body.method === 'eth_getLogs') result = [{ address: contract, removed: false }]
        else {
            assert.equal(body.method, 'eth_call')
            assert.equal(body.params[1], overrides.block ?? '0xfa2')
            const call = abi.parseTransaction(body.params[0])
            const values = { allowedProperties: overrides.allowed ?? true, poolTAG: 'ITA03A', TAG: tagAddress,
                pool, getTAG: overrides.category ?? 'ITA03A', balanceOf: snapshot.balance,
                totalSupply: snapshot.supply, getValue: snapshot.value, decimals: overrides.decimals ?? 6 }
            result = abi.encodeFunctionResult(call.name, [values[call.name]])
        }
        return Response.json({ jsonrpc: '2.0', id: body.id, result })
    }
    return { calls, fetcher }
}


test('Property valuation uses integer arithmetic and preserves exact category strings', () => {
    const usd = property.propertyValueUsd(snapshot)
    assert.equal(usd.numerator / usd.denominator, 300000n)
    const encoded = abi.encodeFunctionResult('getTAG', [' ITA03a '])
    assert.equal(property.decodePropertyTAG(encoded.slice(2)), ' ITA03a ')
    for (const update of [{ supply: 0n }, { decimals: 18 }, { balance: -1n }, { value: 0n }]) assert.throws(() => property.propertyValueUsd({ ...snapshot, ...update }))
    const portfolio = property.propertyPortfolio({ snapshots: [snapshot], status: 'ready' }, { numerator: 9n, denominator: 10n })
    assert.equal(portfolio['my-properties'][0].code, 'ITA03A')
    assert.equal(portfolio['my-properties'][0].valueText, '270.000 EUR')
})


function fundsNode({ empty = false, recent = false, outgoing = false, invalid = false } = {}) {

    const base = node({ block: recent ? '0xfa5' : '0xfa2' })
    const reads = []
    const fetcher = async (url, options) => {
        const body = JSON.parse(options.body)
        if (body.method === 'eth_getBlockByNumber') return Response.json({ result: { number: body.params[0] === 'latest' && recent ? '0xfa5' : '0xfa2' } })
        if (body.method === 'eth_getLogs' && BigInt(body.params[0].fromBlock) > 4002n) {
            const sent = body.params[0].topics[1] !== null
            return Response.json({ result: sent === outgoing ? [{ address: tagAddress, removed: false }] : [] })
        }
        if (body.method === 'eth_call' && body.params[0].to.toLowerCase() === tagAddress) {
            const call = abi.parseTransaction(body.params[0])
            if (['balanceOf', 'totalSupply', 'getValue', 'decimals'].includes(call.name)) {
                reads.push({ name: call.name, block: body.params[1] })
                const values = { balanceOf: empty ? 0n : 100000000n, totalSupply: empty ? 0n : 200000000n,
                    getValue: empty || invalid ? 0n : 200000000n, decimals: 6 }
                return Response.json({ result: abi.encodeFunctionResult(call.name, [values[call.name]]) })
            }
        }
        return base.fetcher(url, options)
    }
    return { fetcher, reads }
}


test('Property and fund values share the confirmed block and the total includes only the wallet share of TAG', async () => {

    const rpc = fundsNode()
    const result = await property.readRealEstateSnapshots('testnet', owner, 'https://rpc.example', undefined, rpc.fetcher, pools)
    assert.deepEqual(result.snapshots, [snapshot])
    assert.equal(result.funds[0].block, snapshot.block)
    assert.equal(result.funds[0].pool, pool)
    assert.deepEqual(property.realEstateValueUsd(result.snapshots, result.funds), { numerator: 300100n, denominator: 1n })
    const portfolio = property.propertyPortfolio({ ...result, status: 'ready' }, { numerator: 9n, denominator: 10n })
    assert.equal(portfolio['real-estate-funds'][0].tokenBalance, 100000000n)
    assert.equal(portfolio['real-estate-funds'][0].valueText, '90 EUR')
    assert.equal(portfolio['real-estate-funds'][0].id, pool + ':' + tagAddress)
    assert.ok(rpc.reads.filter(read => read.name === 'balanceOf').every(read => read.block === '0xfa2'))
})


test('empty TAG supply is zero without dividing by zero and inconsistent valuation fails closed', async () => {

    const result = await property.readRealEstateSnapshots('testnet', owner, 'https://rpc.example', undefined, fundsNode({ empty: true }).fetcher, pools)
    assert.equal(property.fundValueUsd(result.funds[0]).numerator, 0n)
    assert.equal(property.propertyPortfolio({ ...result, status: 'ready' })['real-estate-funds'].length, 0)
    await assert.rejects(property.readRealEstateSnapshots('testnet', owner, 'https://rpc.example', undefined, fundsNode({ invalid: true }).fetcher, pools), /non validi/)
})


test('incoming and outgoing TAG transfers update at the latest included block without remaining stale', async () => {

    for (const outgoing of [true, false]) {
        const discovery = { addresses: [] }
        const result = await property.readRealEstateSnapshots('testnet', owner, 'https://rpc.example', undefined,
            fundsNode({ recent: true, outgoing }).fetcher, pools, discovery)
        assert.equal(discovery.pending, false)
        assert.equal(result.funds[0].balance, 100000000n)
        assert.equal(result.funds[0].block, 4005)
    }
})


test('received ERC20 tokens are discovered in bounded log pages and valued at one confirmed block', async () => {
    const rpc = node()
    const result = await property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined, rpc.fetcher, [], pools)
    assert.deepEqual(result, [snapshot])
    const pages = rpc.calls.filter(call => call.method === 'eth_getLogs')
    assert.equal(pages.length, 3)
    assert.equal(pages[0].params[0].fromBlock, '0x1')
    assert.equal(pages[1].params[0].fromBlock, '0x7d1')
    assert.deepEqual(pages[0].params[0].topics, [id('Transfer(address,address,uint256)'), null, '0x' + owner.slice(2).padStart(64, '0')])
})


test('missing deployment, wrong network, incompatible categories and invalid decimals fail closed', async () => {
    await assert.rejects(property.readPropertySnapshots('testnet', owner, 'https://rpc.example'), /Configurazione immobili Ethereum mancante/)
    for (const update of [{ chain: '0x1' }, { category: 'ita03a' }, { decimals: 18 }]) {
        await assert.rejects(property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined, node(update).fetcher, [], pools))
    }
    assert.deepEqual(await property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined, node({ allowed: false }).fetcher, [], pools), [])
})


test('recent deployment remains unavailable until its block is included', async () => {
    await assert.rejects(property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        node().fetcher, [], [{ ...pools[0], deploymentBlock: 4003 }]), /in attesa della prima conferma/)
})


test('selected Property is verified at a confirmed block without scanning transfer logs', async () => {
    const rpc = node()
    const fetcher = (url, options) => {
        assert.notEqual(JSON.parse(options.body).method, 'eth_getLogs', 'Selected transfers must work with limited RPC log ranges')
        return rpc.fetcher(url, options)
    }
    const result = await property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        fetcher, [contract], pools, undefined, undefined, 'selected')
    assert.deepEqual(result, [snapshot])
    assert.ok(rpc.calls.some(call => call.method === 'eth_call'))
    for (const update of [{ chain: '0x1' }, { category: 'ita03a' }, { decimals: 18 }]) {
        await assert.rejects(property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
            node(update).fetcher, [contract], pools, undefined, undefined, 'selected'))
    }
    assert.deepEqual(await property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        node({ allowed: false }).fetcher, [contract], pools, undefined, undefined, 'selected'), [])
    await assert.rejects(property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        fetcher, [], pools, undefined, undefined, 'selected'), /Property non selezionata/)
})


function inclusionNode({ allowed = true, category = 'ITA03A', linkedPool = pool, outgoing = false } = {}) {

    const calls = []
    let included = false
    const fetcher = async (url, options) => {
        const body = JSON.parse(options.body)
        calls.push(body)
        let result
        if (body.method === 'eth_chainId') result = '0xaa36a7'
        else if (body.method === 'eth_getBlockByNumber') {
            assert.equal(body.params[0], 'latest')
            result = { number: included ? '0xfa3' : '0xfa2' }
        } else if (body.method === 'eth_getLogs') result = included ? [{ address: contract, removed: false }] : []
        else {
            const call = abi.parseTransaction(body.params[0])
            assert.equal(body.params[1], included ? '0xfa3' : '0xfa2')
            const values = { allowedProperties: allowed, poolTAG: 'ITA03A', TAG: tagAddress,
                pool: body.params[0].to.toLowerCase() === contract ? linkedPool : pool,
                getTAG: body.params[0].to.toLowerCase() === contract ? category : 'ITA03A',
                balanceOf: included && outgoing ? 0n : snapshot.balance,
                totalSupply: snapshot.supply, getValue: snapshot.value, decimals: 6 }
            result = abi.encodeFunctionResult(call.name, [values[call.name]])
        }
        return Response.json({ result })
    }
    return { calls, fetcher, include: () => { included = true } }
}


test('a received Property is discovered and valued as soon as its first block is included', async () => {
    const rpc = inclusionNode()
    const discovery = { addresses: [] }
    const read = () => property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        rpc.fetcher, [], pools, discovery)
    assert.deepEqual(await read(), [])
    rpc.include()
    assert.deepEqual(await read(), [{ ...snapshot, block: 4003 }])
    assert.equal(discovery.pending, false)
    assert.equal(discovery.block, 4003)
})


test('an outgoing Property updates the possessed balance on its first included block', async () => {
    const rpc = inclusionNode({ outgoing: true })
    const discovery = { addresses: [contract], block: 4002 }
    rpc.include()
    assert.deepEqual(await property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        rpc.fetcher, [], pools, discovery), [])
    assert.equal(discovery.pending, false)
})


test('unapproved tokens are excluded from the confirmed property balance', async () => {
    const rpc = inclusionNode({ allowed: false })
    rpc.include()
    const discovery = { addresses: [] }
    assert.deepEqual(await property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        rpc.fetcher, [], pools, discovery), [])
    assert.equal(discovery.pending, false)
})


test('included properties still require the exact category and permanent pool link', async () => {
    for (const options of [{ category: 'ita03a' }, { linkedPool: owner }]) {
        const rpc = inclusionNode(options)
        rpc.include()
        await assert.rejects(property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
            rpc.fetcher, [], pools, { addresses: [] }), /incompatibile/)
    }
})


test('RPC block-range limits retry the same page and scan every block without gaps', async () => {
    const base = node({ allowed: false })
    const accepted = []
    let rejected = 0
    const fetcher = async (url, options) => {
        const body = JSON.parse(options.body)
        if (body.method === 'eth_getLogs') {
            const start = Number(BigInt(body.params[0].fromBlock))
            const end = Number(BigInt(body.params[0].toBlock))
            if (end - start + 1 > 10) {
                rejected++
                return Response.json({ error: { code: -32600, message: 'Under the Free tier plan, you can make eth_getLogs requests with up to a 10 block range.' } }, { status: 400 })
            }
            accepted.push([start, end])
        }
        return base.fetcher(url, options)
    }
    const result = await property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        fetcher, [], [{ ...pools[0], deploymentBlock: 3977 }])
    assert.deepEqual(result, [])
    assert.equal(rejected, 1)
    assert.deepEqual(accepted, [[3977, 3986], [3987, 3996], [3997, 4002]])
})


test('log authentication failures remain errors and do not become a zero portfolio', async () => {
    const base = node()
    let requests = 0
    const fetcher = async (url, options) => {
        if (JSON.parse(options.body).method === 'eth_getLogs') {
            requests++
            return Response.json({ error: { code: -32600, message: 'Unauthorized' } }, { status: 401 })
        }
        return base.fetcher(url, options)
    }
    await assert.rejects(property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        fetcher, [], pools), /HTTP 401/)
    assert.equal(requests, 1)
})


test('discovery resumes after the confirmed block and still rechecks known property balances', async () => {
    const rpc = node()
    const discovery = { addresses: [] }
    assert.deepEqual(await property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        rpc.fetcher, [], pools, discovery), [snapshot])
    assert.equal(discovery.block, 4002)
    assert.deepEqual(discovery.addresses, [contract])
    rpc.calls.length = 0
    assert.deepEqual(await property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        rpc.fetcher, [], pools, discovery), [snapshot])
    assert.equal(rpc.calls.filter(call => call.method === 'eth_getLogs').length, 1)
    assert.equal(rpc.calls.find(call => call.method === 'eth_getLogs').params[0].fromBlock, '0xf63')
    assert.ok(rpc.calls.some(call => call.method === 'eth_call' && abi.parseTransaction(call.params[0]).name === 'balanceOf'))
})


test('recent blocks are rescanned after a chain replacement even when the discovery cursor is ahead', async () => {

    const rpc = node({ block: '0xfa1' })
    const discovery = { addresses: [], block: 4002, scannedBlock: 4002 }
    let checkpoint
    const result = await property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        rpc.fetcher, [], pools, discovery, progress => { checkpoint = JSON.stringify({ version: 1, ...progress }) })
    assert.deepEqual(result, [{ ...snapshot, block: 4001 }])
    assert.equal(discovery.block, 4001)
    assert.equal(discovery.pending, false)
    assert.deepEqual(property.restorePropertyDiscovery(checkpoint).addresses, [contract])
    assert.equal(rpc.calls.find(call => call.method === 'eth_getLogs').params[0].fromBlock, '0xf62')
})


test('temporary rate limits retry without losing the verified property portfolio', async () => {
    const rpc = node()
    let attempts = 0
    const fetcher = async (url, options) => {
        if (++attempts === 1) return Response.json({ error: 'rate limited' }, { status: 429 })
        return rpc.fetcher(url, options)
    }
    const discovery = { addresses: [contract], block: 4002 }
    assert.deepEqual(await property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        fetcher, [], pools, discovery), [snapshot])
    assert.equal(discovery.block, 4002)
})


test('failed reads never advance the verified discovery cursor', async () => {
    const rpc = node({ category: 'wrong' })
    const discovery = { addresses: [contract], block: 4001 }
    await assert.rejects(property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        rpc.fetcher, [], pools, discovery), /incompatibile/)
    assert.equal(discovery.block, 4001)
    assert.equal(discovery.scannedBlock, 4002)
})


test('completed pages survive a failed request and an app restart without skipping received properties', async () => {
    const rpc = node()
    const accepted = []
    let fail = true
    let saved
    const checkpoint = discovery => { saved = JSON.stringify({ version: 1, ...discovery }) }
    const fetcher = async (url, options) => {
        const body = JSON.parse(options.body)
        if (body.method === 'eth_getLogs') {
            const start = Number(BigInt(body.params[0].fromBlock))
            if (fail && start === 2001) throw new Error('Connessione interrotta')
            accepted.push(start)
        }
        return rpc.fetcher(url, options)
    }
    const discovery = { addresses: [] }
    await assert.rejects(property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        fetcher, [], pools, discovery, checkpoint), /Connessione interrotta/)
    assert.equal(discovery.block, undefined)
    assert.equal(discovery.scannedBlock, 2000)
    const restored = property.restorePropertyDiscovery(saved)
    assert.deepEqual(restored.addresses, [contract])
    fail = false
    assert.deepEqual(await property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        fetcher, [], pools, restored, checkpoint), [snapshot])
    assert.deepEqual(accepted, [1, 1937, 3937])
    assert.equal(restored.block, 4002)
})


test('cancellation preserves completed pages and the learned provider limit', async () => {
    const rpc = node()
    const controller = new AbortController()
    const discovery = { addresses: [] }
    const fetcher = async (url, options) => {
        const body = JSON.parse(options.body)
        if (body.method === 'eth_getLogs' && Number(BigInt(body.params[0].toBlock)) - Number(BigInt(body.params[0].fromBlock)) >= 10) {
            return Response.json({ error: { code: -32600, message: 'up to a 10 block range' } }, { status: 400 })
        }
        return rpc.fetcher(url, options)
    }
    await assert.rejects(property.readPropertySnapshots('testnet', owner, 'https://rpc.example', controller.signal,
        fetcher, [], [{ ...pools[0], deploymentBlock: 3977 }], discovery, () => controller.abort()), /annullata/)
    assert.equal(discovery.scannedBlock, 3986)
    assert.equal(discovery.pageSize, 10)
    assert.equal(discovery.block, undefined)
    assert.deepEqual(await property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        fetcher, [], [{ ...pools[0], deploymentBlock: 3977 }], discovery), [snapshot])
})


test('invalid log pages and malformed discovery caches never skip blocks', async () => {
    const rpc = node()
    const discovery = { addresses: [] }
    const fetcher = async (url, options) => JSON.parse(options.body).method === 'eth_getLogs'
        ? Response.json({ result: [{ address: contract }, { address: 'invalid' }] }) : rpc.fetcher(url, options)
    await assert.rejects(property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        fetcher, [], pools, discovery), /Log Property non valido/)
    assert.deepEqual(discovery, { addresses: [] })
    for (const value of ['invalid', JSON.stringify({ version: 1, addresses: ['invalid'], scannedBlock: 4002 }),
        JSON.stringify({ version: 1, addresses: [], block: 4002, scannedBlock: 4001 })]) {
        assert.deepEqual(property.restorePropertyDiscovery(value), { addresses: [] })
    }
    assert.deepEqual(await property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined,
        rpc.fetcher, [], pools, { addresses: [], scannedBlock: 4003 }), [snapshot])
})


test('a newly received Property is discovered and ready in its inclusion block without requesting finality', async () => {
    const rpc = node({ block: '0xfa3' })
    const discovery = { addresses: [], block: 4002, scannedBlock: 4002, pending: true }
    const requestedTags = []
    const fetcher = async (url, options) => {
        const body = JSON.parse(options.body)
        if (body.method === 'eth_getBlockByNumber') requestedTags.push(body.params[0])
        if (body.method === 'eth_getLogs') {
            const filter = body.params[0]
            return Response.json({ result: BigInt(filter.fromBlock) <= 4003n && BigInt(filter.toBlock) >= 4003n
                ? [{ address: contract, removed: false }] : [] })
        }
        return rpc.fetcher(url, options)
    }
    const result = await property.readPropertySnapshots('testnet', owner, 'https://rpc.example', undefined, fetcher, [], pools, discovery)
    assert.deepEqual(result, [{ ...snapshot, block: 4003 }])
    assert.deepEqual(requestedTags, ['latest'])
    assert.equal(discovery.block, 4003)
    assert.equal(discovery.pending, false)
})


const indexedEndpoint = 'https://eth-sepolia.g.alchemy.com/v2/test-key'
const indexedTransfer = { category: 'erc20', to: owner, blockNum: '0x64', rawContract: { address: contract } }


test('initial indexed discovery skips historical log pagination but rechecks recent blocks and verifies actual balances', async () => {
    const rpc = node(), requests = [], discovery = { addresses: [], scannedBlock: 2000, pageSize: 10 }
    const fetcher = async (url, options) => {
        const body = JSON.parse(options.body); requests.push(body)
        if (body.method === 'alchemy_getAssetTransfers') return Response.json({ result: { transfers: [indexedTransfer] } })
        if (body.method === 'eth_getLogs') return Response.json({ result: [] })
        return rpc.fetcher(url, options)
    }
    const result = await property.readPropertySnapshots('testnet', owner, indexedEndpoint, undefined, fetcher, [], pools, discovery)
    assert.deepEqual(result, [snapshot])
    const indexed = requests.find(request => request.method === 'alchemy_getAssetTransfers').params[0]
    assert.equal(indexed.toAddress, owner)
    assert.equal(indexed.fromBlock, '0x1')
    assert.equal(indexed.toBlock, '0xfa2')
    assert.deepEqual(indexed.category, ['erc20'])
    const pages = requests.filter(request => request.method === 'eth_getLogs')
    assert.equal(pages.length, 7)
    assert.equal(Number(BigInt(pages[0].params[0].fromBlock)), 4002 - 63)
    assert.equal(pages.at(-1).params[0].toBlock, '0xfa2')
    assert.equal(discovery.block, 4002)
    assert.ok(rpc.calls.some(request => request.method === 'eth_call' && abi.parseTransaction(request.params[0]).name === 'allowedProperties'))
})


test('indexed discovery follows every page, deduplicates candidates and falls back if the index is unavailable or invalid', async () => {
    const rpc = node(), pages = []
    const fetcher = async (url, options) => {
        const body = JSON.parse(options.body)
        if (body.method === 'alchemy_getAssetTransfers') {
            pages.push(body.params[0])
            return Response.json({ result: body.params[0].pageKey ? { transfers: [indexedTransfer] }
                : { transfers: [indexedTransfer], pageKey: 'next-page' } })
        }
        if (body.method === 'eth_getLogs') return Response.json({ result: [] })
        return rpc.fetcher(url, options)
    }
    const result = await property.readPropertySnapshots('testnet', owner, indexedEndpoint, undefined, fetcher, [], pools, { addresses: [] })
    assert.deepEqual(result, [snapshot])
    assert.equal(pages.length, 2)
    assert.equal(pages[1].pageKey, 'next-page')
    for (const payload of [{ error: { code: -32601, message: 'Method not supported' } },
        { result: { transfers: [{ ...indexedTransfer, rawContract: { address: 'invalid' } }] } },
        { result: { transfers: [{ ...indexedTransfer, to: contract }] } },
        { result: { transfers: [indexedTransfer], pageKey: 'repeated' } }]) {
        const raw = node(), discovery = { addresses: [] }
        const fallback = async (url, options) => JSON.parse(options.body).method === 'alchemy_getAssetTransfers'
            ? Response.json(payload) : raw.fetcher(url, options)
        assert.deepEqual(await property.readPropertySnapshots('testnet', owner, indexedEndpoint, undefined, fallback, [], pools, discovery), [snapshot])
        assert.equal(raw.calls.find(request => request.method === 'eth_getLogs').params[0].fromBlock, '0x1')
        assert.equal(discovery.block, 4002)
    }
})


test('an indexed candidate cannot bypass pool authorization, exact category or current ownership', async () => {
    for (const [update, expected] of [[{ allowed: false }, []], [{}, [snapshot]]]) {
        const rpc = node(update)
        const fetcher = async (url, options) => JSON.parse(options.body).method === 'alchemy_getAssetTransfers'
            ? Response.json({ result: { transfers: [indexedTransfer] } }) : rpc.fetcher(url, options)
        assert.deepEqual(await property.readPropertySnapshots('testnet', owner, indexedEndpoint, undefined, fetcher, [], pools, { addresses: [] }), expected)
    }
    const rpc = node({ category: 'ita03a' })
    const fetcher = async (url, options) => JSON.parse(options.body).method === 'alchemy_getAssetTransfers'
        ? Response.json({ result: { transfers: [indexedTransfer] } }) : rpc.fetcher(url, options)
    await assert.rejects(property.readPropertySnapshots('testnet', owner, indexedEndpoint, undefined, fetcher, [], pools, { addresses: [] }), /incompatibile/)
})


test('a warm discovery cursor stays incremental and does not repeat the initial indexed scan', async () => {
    const rpc = node(), discovery = { addresses: [contract], block: 4002, scannedBlock: 4002 }
    const fetcher = async (url, options) => {
        assert.notEqual(JSON.parse(options.body).method, 'alchemy_getAssetTransfers')
        return rpc.fetcher(url, options)
    }
    assert.deepEqual(await property.readPropertySnapshots('testnet', owner, indexedEndpoint, undefined, fetcher, [], pools, discovery), [snapshot])
})


test('discovery cache keys reuse the same on-chain address after wallet recovery and isolate networks and pools', () => {
    const key = property.propertyDiscoveryKey('testnet', owner, pools)
    assert.equal(key, property.propertyDiscoveryKey('testnet', owner, [...pools]))
    assert.notEqual(key, property.propertyDiscoveryKey('mainnet', owner, pools))
    assert.notEqual(key, property.propertyDiscoveryKey('testnet', contract, pools))
    assert.notEqual(key, property.propertyDiscoveryKey('testnet', owner, [{ ...pools[0], category: 'ita03a' }]))
    assert.notEqual(key, property.propertyDiscoveryKey('testnet', owner, [{ ...pools[0], deploymentBlock: 2 }]))
})


test('a saved portfolio catches up after days offline through the index instead of thousands of log pages', async () => {
    const rpc = node({ block: '0x186a0' }), requests = [], discovery = { addresses: [contract], block: 100, scannedBlock: 100, pageSize: 10 }
    const incoming = '0x6666666666666666666666666666666666666666'
    const fetcher = async (url, options) => {
        const body = JSON.parse(options.body); requests.push(body)
        if (body.method === 'alchemy_getAssetTransfers') return Response.json({ result: { transfers: [
            { ...indexedTransfer, blockNum: '0x3e8', rawContract: { address: incoming } }
        ] } })
        if (body.method === 'eth_getLogs') {
            assert.ok(Number(BigInt(body.params[0].fromBlock)) >= 100000 - 63,
                'long offline catch-up must not paginate the entire saved backlog')
            return Response.json({ result: [] })
        }
        return rpc.fetcher(url, options)
    }
    const result = await property.readPropertySnapshots('testnet', owner, indexedEndpoint, undefined, fetcher, [], pools, discovery)
    const query = requests.find(request => request.method === 'alchemy_getAssetTransfers').params[0]
    assert.equal(Number(BigInt(query.fromBlock)), 100 - 63)
    assert.equal(query.toBlock, '0x186a0')
    assert.deepEqual(result.map(item => item.address).sort(), [contract, incoming])
    assert.equal(requests.filter(request => request.method === 'eth_getLogs').length, 7)
    assert.equal(discovery.block, 100000)
    assert.equal(discovery.pending, false)
})


test('indexed catch-up retains known contracts but verifies outgoing balances instead of reusing cached amounts', async () => {
    const rpc = node(), discovery = { addresses: [contract], block: 100, scannedBlock: 100, pageSize: 10 }
    const fetcher = async (url, options) => {
        const body = JSON.parse(options.body)
        if (body.method === 'alchemy_getAssetTransfers' || body.method === 'eth_getLogs') {
            if (body.method === 'eth_getLogs') assert.ok(Number(BigInt(body.params[0].fromBlock)) >= 4002 - 63)
            return Response.json({ result: body.method === 'eth_getLogs' ? [] : { transfers: [] } })
        }
        if (body.method === 'eth_call' && abi.parseTransaction(body.params[0]).name === 'balanceOf') {
            return Response.json({ result: abi.encodeFunctionResult('balanceOf', [0n]) })
        }
        return rpc.fetcher(url, options)
    }
    assert.deepEqual(await property.readPropertySnapshots('testnet', owner, indexedEndpoint, undefined, fetcher, [], pools, discovery), [])
    assert.ok(discovery.addresses.includes(contract))
    assert.equal(discovery.block, 4002)
})


test('unavailable or invalid indexed catch-up never skips an unverified historical gap', async () => {
    for (const index of [{ error: { code: -32601 } }, { result: { transfers: [{ ...indexedTransfer, blockNum: '0x1' }] } }]) {
        const rpc = node(), discovery = { addresses: [contract], block: 100, scannedBlock: 100, pageSize: 10 }
        let pages = 0
        const fetcher = async (url, options) => {
            const body = JSON.parse(options.body)
            if (body.method === 'alchemy_getAssetTransfers') return Response.json(index)
            if (body.method === 'eth_getLogs') {
                assert.equal(Number(BigInt(body.params[0].fromBlock)), 100 - 63 + pages * 10)
                if (++pages === 2) throw new Error('offline')
                return Response.json({ result: [] })
            }
            return rpc.fetcher(url, options)
        }
        await assert.rejects(property.readPropertySnapshots('testnet', owner, indexedEndpoint, undefined, fetcher, [], pools, discovery), /offline/)
        assert.equal(discovery.block, 100)
        assert.equal(discovery.scannedBlock, 100)
        assert.deepEqual(discovery.addresses, [contract])
    }
})
