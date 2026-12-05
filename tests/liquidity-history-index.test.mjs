import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTypescript } from './helpers/load-typescript.mjs'

const { readLiquidityHistory, restoreLiquidityHistory, liquidityReturn } = await loadTypescript(new URL('../runtime/liquidityHistory.ts', import.meta.url))
const { liquidityAbi } = await loadTypescript(new URL('../runtime/liquidity.ts', import.meta.url))
const { sepoliaITA03A: deployed } = await loadTypescript(new URL('../runtime/ethereumDeployments.ts', import.meta.url))
const { ratio } = await loadTypescript(new URL('../frontend/walletSummary.ts', import.meta.url))
const account = '0x1111111111111111111111111111111111111111', hash = '0x' + 'a'.repeat(64)
const hex = n => '0x' + n.toString(16), first = deployed.deploymentBlock

function fixture({ length = 86474, indexed = true, failure, shares = 100n, abort, rateLimit = false, recent = false, minutes = false } = {}) {
    const snapshot = { ...deployed, account, block: first + length, blockHash: hash, reserveUSDT: 110000000n,
        reserveTAG: 110000000n, shares, totalLiquidity: 100n, tagSupply: 100000000n, tagValue: 100000000n }
    const config = { ethereum: { provider: indexed ? 'https://eth-sepolia.g.alchemy.com/v2/test' : 'https://rpc.example',
        usdtAddress: deployed.usdt, pools: [{ address: deployed.pool, category: deployed.category, deploymentBlock: first }] } }
    const entries = [[0, 'LiquidityAdded', 100n], [1, 'LiquidityRemoved', 25n], [1, 'LiquidityAdded', 25n], [2, 'LiquidityAdded', 10n], [3, 'LiquidityRemoved', 10n]]
    if (recent) entries.push([length - 1, 'LiquidityAdded', 7n], [length, 'LiquidityRemoved', 7n])
    const logs = entries.map(([offset, name, amount], index) => ({ address: deployed.pool, blockNumber: hex(first + offset), blockHash: hash,
        transactionHash: '0x' + String(index + 1).repeat(64), logIndex: hex(index),
        ...liquidityAbi.encodeEventLog(liquidityAbi.getEvent(name), [account, 100000000n, 100000000n, amount]) }))
    const calls = [], checkpoints = [], controller = new AbortController()
    let prices = 0, active = 0, maximum = 0, limited = false
    const fetcher = async (url, options) => {
        if (url.includes('bitfinex')) {
            prices++
            return { ok: true, json: async () => [[Number(new URL(url).searchParams.get('end')), 1, 2]] }
        }
        const { method, params } = JSON.parse(options.body)
        calls.push({ method, params })
        let result, error
        if (method === 'eth_chainId') result = '0xaa36a7'
        else if (method === 'eth_getBlockByNumber') result = { number: params[0], hash, timestamp: hex(1800000000 + (minutes ? (Number(BigInt(params[0])) - first) * 60 : 0)) }
        else if (method === 'eth_call') {
            const { name } = liquidityAbi.parseTransaction({ data: params[0].data })
            result = liquidityAbi.encodeFunctionResult(name, [100000000n])
        } else if (method === 'alchemy_getAssetTransfers') {
            if (abort) controller.abort()
            if (failure === 'unavailable') throw new Error('unavailable')
            const query = params[0]
            assert.deepEqual(query.contractAddresses, [deployed.usdt])
            assert.equal(query.toBlock, hex(snapshot.block))
            const outgoing = query.fromAddress === account
            assert.equal(query.toAddress, outgoing ? deployed.pool : account)
            const numbers = (outgoing ? [0, 1, 2] : [1, 3]).filter(n => first + n >= Number(BigInt(query.fromBlock)))
            const offset = query.pageKey ? numbers.slice(1) : numbers.slice(0, 1)
            result = { transfers: (failure === 'incomplete' ? [] : offset).map(n => ({ category: 'erc20', blockNum: hex(first + n), hash,
                from: query.fromAddress, to: query.toAddress, rawContract: { address: deployed.usdt, value: '0x1' } })),
                ...(!query.pageKey ? { pageKey: 'next' } : {}) }
            if (query.pageKey) result.transfers.push(...result.transfers) // duplicati nell'indice
            if (outgoing && query.pageKey && !failure && result.transfers.length) result.transfers.push({ ...result.transfers[0], blockNum: hex(first + 4) }) // swap senza eventi
            if (failure === 'malformed') result.transfers = null
            if (failure === 'cycle') result.pageKey = 'next'
            if (rateLimit && !limited) { limited = true; error = { code: 429, message: 'rate limit' } }
        } else if (method === 'eth_getLogs') {
            active++; maximum = Math.max(maximum, active)
            await new Promise(resolve => setTimeout(resolve, 1)); active--
            const from = Number(BigInt(params[0].fromBlock)), to = Number(BigInt(params[0].toBlock))
            if (to - from + 1 > 10) error = { code: -32600, message: 'up to a 10 block range' }
            else {
                result = logs.filter(log => Number(BigInt(log.blockNumber)) >= from && Number(BigInt(log.blockNumber)) <= to)
                if (result.length) result = [...result, result[0]] // duplicati RPC
            }
        } else throw new Error(method)
        return { ok: !error, status: error ? 400 : 200, json: async () => ({ result, error }) }
    }
    return { snapshot, calls, checkpoints, prices: () => prices, maximum: () => maximum,
        read: (saved = restoreLiquidityHistory()) => readLiquidityHistory(snapshot, 'testnet', config, saved,
            value => checkpoints.push(value), controller.signal, fetcher) }
}

test('86474 blocchi: paginazione bidirezionale, eventi reali, duplicati e tre richieste massime', async () => {
    const f = fixture(), result = await f.read()
    assert.equal(result.movements.length, 5)
    assert.equal(f.calls.filter(c => c.method === 'alchemy_getAssetTransfers').length, 4)
    assert.ok(f.calls.filter(c => c.method === 'eth_getLogs').length <= 14)
    assert.equal(f.maximum(), 3)
    assert.equal(f.prices(), 1, 'blocchi distinti nella stessa minuta condividono il cambio')
    assert.equal(f.checkpoints.length, 1, 'nessuna cache indicizzata parziale')
    const calls = f.calls.length
    await f.read(result)
    assert.equal(f.calls.slice(calls).filter(c => c.method === 'eth_getLogs').length, 0)
    const resumed = await f.read(restoreLiquidityHistory(JSON.stringify(result)))
    assert.deepEqual(resumed.movements, result.movements)
    assert.equal(f.prices(), 1)
})

test('movimenti e rendimento coincidono fra indice e scansione ordinaria', async () => {
    const a = fixture({ length: 70 }), b = fixture({ length: 70, indexed: false })
    const [indexed, ordinary] = await Promise.all([a.read(), b.read()])
    assert.deepEqual(indexed.movements, ordinary.movements)
    assert.deepEqual(liquidityReturn(a.snapshot, indexed.movements, ratio(1n)), liquidityReturn(b.snapshot, ordinary.movements, ratio(1n)))
})

for (const failure of ['unavailable', 'malformed', 'incomplete', 'cycle']) {
    test('fallback ordinario: ' + failure, async () => {
        const f = fixture({ length: 70, failure }), result = await f.read()
        assert.equal(result.movements.length, 5)
        assert.ok(f.calls.some(c => c.method === 'eth_getLogs' && c.params[0].fromBlock === hex(first) && c.params[0].toBlock !== hex(first)))
        assert.equal(f.checkpoints.at(-1).block, f.snapshot.block)
    })
}

test('cancellazione indice non avvia fallback né salva cache', async () => {
    const f = fixture({ abort: true })
    await assert.rejects(f.read(), /annullato/)
    assert.equal(f.checkpoints.length, 0)
    assert.equal(f.calls.filter(c => c.method === 'eth_getLogs').length, 0)
})

test('rate limit indice viene ritentato', async () => {
    const f = fixture({ rateLimit: true })
    assert.equal((await f.read()).movements.length, 5)
    assert.equal(f.calls.filter(c => c.method === 'alchemy_getAssetTransfers').length, 5)
})

test('quote incoerenti non salvano uno snapshot completo', async () => {
    const f = fixture({ length: 70, shares: 200n })
    await assert.rejects(f.read(), /incompleto/)
    assert.ok(f.checkpoints.every(c => c.block !== f.snapshot.block))
})


test('coda recente viene riletta via RPC anche senza suggerimenti indicizzati', async () => {
    const f = fixture({ recent: true }), result = await f.read()
    assert.equal(result.movements.length, 7)
    assert.equal(result.movements.at(-1).block, f.snapshot.block)
})

test('cache con arretrato lungo usa indice e riusa il cambio già verificato', async () => {
    const short = fixture({ length: 70 }), cached = await short.read()
    const long = fixture(), result = await long.read(restoreLiquidityHistory(JSON.stringify(cached)))
    assert.equal(result.movements.length, 5)
    assert.equal(long.calls.filter(c => c.method === 'alchemy_getAssetTransfers').length, 4)
    assert.equal(long.prices(), 0)
})

test('checkpoint riorganizzato viene scartato prima della ricostruzione indicizzata', async () => {
    const f = fixture()
    const result = await f.read({ version: 1, pageSize: 10, block: first + 70, hash: '0x' + 'c'.repeat(64), movements: [] })
    assert.equal(result.movements.length, 5)
    assert.equal(f.calls.find(c => c.method === 'alchemy_getAssetTransfers').params[0].fromBlock, hex(first))
})


test('rilettura di più minuti riusa tutti i cambi canonici dalla cache originale', async () => {
    const f = fixture({ length: 5, minutes: true })
    const entries = [[0, 'add', 100n], [1, 'remove', 25n], [1, 'add', 25n], [2, 'add', 10n], [3, 'remove', 10n]]
    const movements = entries.map(([offset, action, shares], index) => ({ block: first + offset, hash,
        transaction: '0x' + String(index + 1).repeat(64), index, action, usdt: '100000000', tag: '100000000',
        shares: String(shares), timestamp: (1800000000 + offset * 60) * 1000, euro: ['100', '1'] }))
    const result = await f.read({ version: 1, block: first + 5, hash, pageSize: 10, movements })
    assert.deepEqual(result.movements, movements)
    assert.equal(f.prices(), 0)
})
