import assert from 'node:assert/strict'
import test from 'node:test'
import { keccak256 } from 'ethers'
import { loadTypescript, typescriptUrl } from './helpers/load-typescript.mjs'


const { readLiquiditySnapshot, liquidityAbi } = await loadTypescript(new URL('../runtime/liquidity.ts', import.meta.url))
const { conversionAbi } = await loadTypescript(new URL('../runtime/propertyConversion.ts', import.meta.url))
const { sepoliaITA03A: deployed } = await loadTypescript(new URL('../runtime/ethereumDeployments.ts', import.meta.url))
const guard = '0x3333333333333333333333333333333333333333', runtime = '0x60006000'
const descriptor = { chainId: 11155111, address: guard, deploymentBlock: 12000000, runtimeHash: keccak256(runtime) }
const actualGuardModule = await typescriptUrl(new URL('../runtime/propertySwapGuard.ts', import.meta.url))
const guardModule = 'data:text/javascript;base64,' + Buffer.from('export { propertySwapGuardAbi } from ' + JSON.stringify(actualGuardModule) +
    '; export const propertySwapGuard = () => (' + JSON.stringify(descriptor) + ')').toString('base64')
const saleReader = await loadTypescript(new URL('../runtime/liquidity.ts', import.meta.url), { './propertySwapGuard': guardModule })
const account = '0x1111111111111111111111111111111111111111', property = '0x2222222222222222222222222222222222222222'
const configuration = { ethereum: { provider: 'https://rpc.example', usdtAddress: deployed.usdt,
    pools: [{ address: deployed.pool, deploymentBlock: deployed.deploymentBlock, category: deployed.category }] } }


async function read(change = {}, operation = 'redeem') {
    const requests = []
    const fetcher = async (url, options) => {
        const body = JSON.parse(options.body); requests.push(body)
        let result
        if (body.method === 'eth_chainId') result = '0xaa36a7'
        else if (body.method === 'eth_getBlockByNumber') result = { number: '0xb71b00' }
        else if (body.method === 'eth_getCode') {
            assert.equal(body.params[0], guard); assert.equal(body.params[1], '0xb71b00'); result = change.guardCode ?? runtime
        } else {
            assert.equal(body.params[1], '0xb71b00')
            const tx = body.params[0], parsed = liquidityAbi.parseTransaction(tx) ?? conversionAbi.parseTransaction(tx)
            const isProperty = tx.to.toLowerCase() === property.toLowerCase()
            const values = { TAG: deployed.tag, USDT: deployed.usdt, poolTAG: deployed.category,
                getTAG: isProperty ? change.category ?? deployed.category : deployed.category,
                pool: isProperty ? change.pool ?? deployed.pool : deployed.pool,
                decimals: isProperty ? change.decimals ?? 6 : 6,
                totalSupply: isProperty ? 1000000000000n : 3000000000n, getValue: isProperty ? 100000000000n : 3000000000n,
                getReserves: [1000000000n, 2000000000n], totalLiquidity: 1000000000n, MINIMUM_LIQUIDITY: 1000n,
                liquidity: 0n, balanceOf: isProperty ? parsed.name === 'balanceOf' && parsed.args[0].toLowerCase() === account.toLowerCase() ? 1000000000n : change.backing ?? 30000000000n : 10000000000n,
                allowance: 1n, allowedProperties: change.allowed ?? true, depositedProperties: change.deposited ?? 30000000000n }
            const abi = liquidityAbi.getFunction(parsed.name) ? liquidityAbi : conversionAbi
            result = abi.encodeFunctionResult(parsed.name, parsed.name === 'getReserves' ? values[parsed.name] : [values[parsed.name]])
        }
        return Response.json({ result })
    }
    const reader = operation === 'deposit' ? saleReader.readLiquiditySnapshot : readLiquiditySnapshot
    const state = await reader('testnet', account, deployed.category, configuration, undefined, fetcher, [], property, operation)
    return { state, requests }
}
test('USDT -> property reads reserves, balances, permissions, category, NAV and collateral at exactly one block', async () => {
    const { state, requests } = await read()
    assert.equal(state.redemption.property, property)
    assert.equal(state.redemption.category, state.category)
    assert.equal(state.redemption.tagSupply, state.tagSupply)
    assert.equal(state.redemption.tagValue, state.tagValue)
    assert.equal(state.redemption.allowance, state.allowanceTAG)
    assert.equal(state.redemption.balance, state.balanceTAG)
    assert.equal(state.redemption.poolPropertyBalance, 30000000000n)
    assert.equal(requests.filter(x => x.method === 'eth_getBlockByNumber').length, 1)
    assert.ok(requests.filter(x => x.method === 'eth_call').length >= 25)
})
test('unauthorized, exhausted, mismatched or wrong-decimal properties are unavailable', async () => {
    for (const change of [{ allowed: false }, { deposited: 0n }, { category: 'ita03a' }, { pool: account }, { decimals: 18 }]) {
        await assert.rejects(read(change), /immobile non disponibile/)
    }
})


test('property sale reads owned Property units and allowance plus verified guard bytecode at the same block', async () => {
    const { state, requests } = await read({ deposited: 0n }, 'deposit')
    assert.equal(state.deposit.property, property)
    assert.equal(state.deposit.balance, 1000000000n)
    assert.equal(state.deposit.allowance, 1n)
    assert.equal(state.deposit.deposited, 0n)
    assert.equal(state.guard, guard)
    assert.equal(state.redemption, undefined)
    assert.equal(requests.filter(x => x.method === 'eth_getCode').length, 1)
    for (const guardCode of ['0x', '0x6001']) await assert.rejects(read({ guardCode }, 'deposit'), /controllo non verificato/)
})
