import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { Interface } from 'ethers'
import { loadTypescript } from './helpers/load-typescript.mjs'


const model = await loadTypescript(new URL('../runtime/liquidity.ts', import.meta.url))
const { sepoliaITA03A: deployed } = await loadTypescript(new URL('../runtime/ethereumDeployments.ts', import.meta.url))
const portfolio = await loadTypescript(new URL('../runtime/propertyPortfolio.ts', import.meta.url))
const account = '0x1111111111111111111111111111111111111111'
const hash = '0x' + 'a'.repeat(64), transactionHash = '0x' + 'b'.repeat(64)
const price = { numerator: 9n, denominator: 10n }
const configuration = { ethereum: { provider: 'https://rpc.example', usdtAddress: deployed.usdt,
    pools: [{ address: deployed.pool, deploymentBlock: deployed.deploymentBlock, category: deployed.category }] } }
const state = { pool: deployed.pool, tag: deployed.tag, usdt: deployed.usdt, category: deployed.category, account,
    block: 12000000, reserveUSDT: 0n, reserveTAG: 11741379n, totalLiquidity: 0n, minimumLiquidity: 1000n,
    shares: 0n, balanceUSDT: 1000000000n, balanceTAG: 1000000000n, allowanceUSDT: 0n, allowanceTAG: 0n,
    tagSupply: 1000000000n, tagValue: 1000000000n }
const request = { pool: deployed.pool, category: deployed.category, action: 'add', source: 'usdt', amount: '100', percent: '100' }


function fixture(action = 'add') {
    const settings = { state: { ...state }, request: { ...request, action }, fee: 10000n, ready: true, visible: true,
        time: 1000, success: undefined, finality: 'pending', included: false, event: undefined, failSend: false,
        beforeSend: undefined, failRead: false, identity: 'wallet:sepolia', balance: state.balanceUSDT }
    if (action === 'remove') Object.assign(settings.state, { totalLiquidity: 100000000n, reserveUSDT: 100000000n,
        reserveTAG: 100000000n, shares: 99999000n, balanceTAG: 0n })
    const calls = [], journal = new Map()
    const session = () => ({ identity: settings.identity, selection: JSON.stringify(settings.request), ready: settings.ready, visible: settings.visible,
        address: account, network: 'testnet', configuration, request: { ...settings.request }, ethereum: {
            getAddress: async () => account,
            quoteSendTransaction: async transactions => { calls.push(['quote', transactions]); return { fee: settings.fee } },
            getTokenBalance: async () => settings.balance,
            sendTransaction: async (transactions, cap, beforeSend) => {
                settings.beforeSend?.(); beforeSend?.(); calls.push(['send', transactions, cap])
                assert.equal(JSON.parse(journal.get('liquidity:v1:' + settings.identity)).status, 'submitting')
                if (settings.failSend) throw new Error('timeout')
                return { hash, fee: settings.fee }
            },
            getTransaction: async () => ({ hash, transactionHash, success: settings.success, finality: settings.finality,
                receipt: { logs: settings.events ?? (settings.event ? [settings.event] : []) } })
        } })
    const create = () => model.createLiquidity({ session, journal,
        readState: async () => { if (settings.failRead) throw new Error('offline'); return { ...settings.state } },
        readPrice: async () => price, verifyToken: async () => ({ address: deployed.usdt, decimals: 6 }),
        confirmation: async () => settings.included ? '0x' + 'c'.repeat(64) : null, now: () => settings.time })
    return { settings, calls, journal, create, controller: create() }
}


test('liquidity ABI is the deployed ABI including internal, nontransferable shares', async () => {
    const artifact = JSON.parse(await readFile(new URL('../contracts/deployments/ethereum/sepolia/ITA03A/artifacts/LiquidityPool.json', import.meta.url)))
    const abi = new Interface(artifact.abi)
    for (const name of ['addLiquidity', 'removeLiquidity', 'liquidity', 'totalLiquidity', 'MINIMUM_LIQUIDITY']) {
        assert.equal(model.liquidityAbi.getFunction(name).format(), abi.getFunction(name).format())
    }
})


test('bootstrap excludes existing conversion fees from minted shares and uses equivalent NAV values', () => {
    const quote = model.estimateLiquidity(state, request, price)
    assert.equal(quote.amountUSDT, 100000000n)
    assert.equal(quote.amountTAG, 100000000n)
    assert.equal(quote.shares, 99999000n)
    assert.equal(quote.minLiquidity, 99499005n)
    const eur = model.estimateLiquidity(state, { ...request, source: 'rothbit', amount: '90' }, price)
    assert.deepEqual(eur, quote)
    const nav = model.estimateLiquidity({ ...state, tagValue: state.tagValue * 2n }, request, price)
    assert.equal(nav.maxTAG, 50000000n)
    const empty = { ...state, reserveTAG: 0n }
    assert.equal(model.estimateLiquidity(empty, request, price).shares, quote.shares)
})


test('subsequent deposits follow reserves and contract floor/ceiling arithmetic, not equal values', () => {
    const existing = { ...state, totalLiquidity: 300000003n, reserveUSDT: 70000001n, reserveTAG: 200000003n }
    for (const source of ['usdt', 'rothbit']) {
        const quote = model.estimateLiquidity(existing, { ...request, source }, price)
        const expectedShares = [quote.maxUSDT * existing.totalLiquidity / existing.reserveUSDT,
            quote.maxTAG * existing.totalLiquidity / existing.reserveTAG].reduce((a, b) => a < b ? a : b)
        assert.equal(quote.shares, expectedShares)
        assert.equal(quote.amountUSDT, (expectedShares * existing.reserveUSDT + existing.totalLiquidity - 1n) / existing.totalLiquidity)
        assert.equal(quote.amountTAG, (expectedShares * existing.reserveTAG + existing.totalLiquidity - 1n) / existing.totalLiquidity)
        assert.ok(quote.amountUSDT <= quote.maxUSDT && quote.amountTAG <= quote.maxTAG)
    }
})


test('percentage withdrawals redeem only owned shares and 100 percent leaves the locked minimum', () => {
    const app = fixture('remove'), snapshot = app.settings.state
    for (const percent of ['25', '50', '75', '100', '12,34']) {
        const quote = model.estimateLiquidity(snapshot, { ...request, action: 'remove', percent }, price)
        const bps = BigInt(percent.replace(',', '').padEnd(percent.includes(',') ? percent.length - 1 : percent.length + 2, '0'))
        assert.equal(quote.shares, snapshot.shares * bps / 10000n)
        assert.equal(quote.amountUSDT, quote.shares * snapshot.reserveUSDT / snapshot.totalLiquidity)
        assert.equal(quote.minUSDT, quote.amountUSDT * 995n / 1000n)
    }
    const all = model.estimateLiquidity(snapshot, { ...request, action: 'remove' }, price)
    assert.equal(snapshot.totalLiquidity - all.shares, 1000n)
    assert.equal(model.liquidityCalls(snapshot, { ...all, action: 'remove' }).length, 1)
    for (const percent of ['0', '-1', '100.01', 'abc', '0.001']) assert.throws(() => model.estimateLiquidity(snapshot, { ...request, action: 'remove', percent }, price))
})


test('allowances are limited, USDT is reset when necessary, and remove never approves shares', () => {
    const quote = model.estimateLiquidity(state, request, price)
    const calls = model.liquidityCalls({ ...state, allowanceUSDT: 1n }, { ...quote, action: 'add' })
    assert.deepEqual(calls.map(call => model.liquidityAbi.parseTransaction(call).name), ['approve', 'approve', 'approve', 'addLiquidity'])
    assert.equal(model.liquidityAbi.parseTransaction(calls[0]).args[1], 0n)
    assert.equal(model.liquidityAbi.parseTransaction(calls[1]).args[1], quote.maxUSDT)
    assert.equal(calls[0].to, deployed.usdt)
    assert.equal(calls.at(-1).to, deployed.pool)
    assert.equal(model.liquidityCalls({ ...state, allowanceUSDT: quote.maxUSDT, allowanceTAG: quote.maxTAG }, { ...quote, action: 'add' }).length, 1)
})


test('preparation does not send and deposit plus fees must both fit the USDT balance', async () => {
    const app = fixture()
    app.settings.state.balanceUSDT = 100000000n
    await assert.rejects(app.controller.prepare(), /importo e commissioni/)
    assert.equal(app.calls.some(call => call[0] === 'send'), false)
    app.settings.state.balanceUSDT += app.settings.fee
    const quote = await app.controller.prepare()
    app.settings.balance = quote.maxUSDT + quote.maxFee - 1n
    await assert.rejects(app.controller.submit(quote), /importo e commissioni/)
    assert.equal(app.controller.saved(), null)
})


test('expired quotes, changed pool, nonce preflight, fees and inadequate collateral never broadcast', async () => {
    for (const change of [app => { app.settings.time += 60000 }, app => { app.settings.fee++ }, app => { app.settings.ready = false },
        app => { app.settings.visible = false }, app => { app.settings.request.amount = '101' }, app => { app.settings.request.pool = account },
        app => { app.settings.state.totalLiquidity = 1n }, app => { app.settings.state.allowanceUSDT = 1n },
        app => { app.settings.state.balanceTAG = 0n }, app => { app.controller.invalidate() }]) {
        const app = fixture(), quote = await app.controller.prepare()
        change(app)
        await assert.rejects(app.controller.submit(quote))
        assert.equal(app.calls.some(call => call[0] === 'send'), false)
    }
    const app = fixture(), quote = await app.controller.prepare()
    app.settings.beforeSend = () => { app.settings.visible = false }
    await assert.rejects(app.controller.submit(quote))
    assert.equal(app.controller.saved().status, 'failed')
    assert.equal(app.calls.some(call => call[0] === 'send'), false)
})


test('changed reserves within the reviewed bounds are accepted; changes beyond them are rejected', async () => {
    for (const [delta, allowed] of [[100n, true], [1000000n, false]]) {
        const app = fixture('remove'), quote = await app.controller.prepare()
        app.settings.state.reserveUSDT -= delta
        if (allowed) await app.controller.submit(quote)
        else await assert.rejects(app.controller.submit(quote), /Posizione cambiata/)
        assert.equal(app.calls.some(call => call[0] === 'send'), allowed)
    }
})


test('uncertain and pending operations survive restart and cannot be submitted twice', async () => {
    const app = fixture(), quote = await app.controller.prepare()
    app.settings.failSend = true
    await assert.rejects(app.controller.submit(quote), /timeout/)
    assert.equal(app.create().saved().status, 'uncertain')
    await assert.rejects(app.create().prepare(), /ultima operazione/)
    assert.throws(() => app.create().reset(), /ancora in verifica/)
    assert.equal(app.calls.filter(call => call[0] === 'send').length, 1)
})


test('success requires a canonical UserOperation and matching event; actual amounts come from the event', async () => {
    for (const action of ['add', 'remove']) {
        const app = fixture(action), quote = await app.controller.prepare()
        await app.controller.submit(quote)
        const reopened = app.create()
        assert.equal(reopened.saved().hash, hash)
        app.settings.finality = 'confirmed'; app.settings.success = true
        assert.equal((await reopened.refresh()).status, 'pending')
        app.settings.included = true
        const event = (user, pool, amountUSDT = quote.amountUSDT) => ({ address: pool,
            ...model.liquidityAbi.encodeEventLog(model.liquidityAbi.getEvent(action === 'add' ? 'LiquidityAdded' : 'LiquidityRemoved'),
                [user, amountUSDT, quote.amountTAG, quote.shares]) })
        for (const wrong of [event(account, deployed.tag), event(deployed.tag, deployed.pool), event(account, deployed.pool, action === 'add' ? quote.maxUSDT + 1n : quote.minUSDT - 1n)]) {
            app.settings.event = wrong
            assert.equal((await reopened.refresh()).status, 'pending')
        }
        app.settings.event = event(account, deployed.pool)
        const result = await reopened.refresh()
        assert.equal(result.status, 'confirmed')
        assert.equal(result.amountUSDT, quote.amountUSDT.toString())
        assert.equal(result.amountTAG, quote.amountTAG.toString())
        reopened.reset(); assert.equal(reopened.saved(), null)
    }
})


test('invalid deployment, empty TAG supply, missing reserves, dust and uint overflow are rejected', async () => {
    for (const update of [{ tagSupply: 0n }, { tagValue: 0n }, { reserveUSDT: 1n }, { minimumLiquidity: 100000000n },
        { balanceTAG: 1n }, { tagSupply: 1n << 256n, tagValue: 1n }]) {
        assert.throws(() => model.estimateLiquidity({ ...state, ...update }, request, price))
    }
    for (const amount of ['0', '-1', '0.1', 'abc', '1.00']) assert.throws(() => model.estimateLiquidity(state, { ...request, amount }, price))
    const app = fixture(); app.settings.state.tag = account
    await assert.rejects(app.controller.prepare(), /non verificato/)
    assert.equal(app.calls.length, 0)
})


test('LP positions remain valued without free TAG and are not counted twice', () => {
    const app = fixture('remove'), snapshot = app.settings.state
    const base = { status: 'ready', timestamp: 100, valueUsd: { numerator: 5n, denominator: 1n }, snapshots: [], funds: [] }
    const result = portfolio.withLiquidityPortfolio(base, { snapshots: [snapshot], ready: true, timestamp: 90 })
    assert.deepEqual(result.valueUsd, { numerator: 102499n, denominator: 500n })
    assert.equal(result.timestamp, 90)
    const display = portfolio.propertyPortfolio(result, price)
    assert.equal(display['real-estate-funds'].length, 0)
    assert.equal(display['liquidity-mining'].length, 1)
    assert.match(display['liquidity-mining'][0].positionText, /USDT/)
    assert.equal(portfolio.withLiquidityPortfolio(base, { snapshots: [snapshot], ready: false }).status, 'stale')
})


test('RPC reads verified links, balances, reserves and shares from one block and rejects wrong tokens', async () => {
    const read = async (change = {}, properties = []) => {
        const calls = []
        const fetcher = async (url, options) => {
            const body = JSON.parse(options.body); calls.push(body)
            let result
            if (body.method === 'eth_chainId') result = change.chain ?? '0xaa36a7'
            else if (body.method === 'eth_getBlockByNumber') result = { number: '0xb71b00' }
            else {
                assert.equal(body.params[1], '0xb71b00')
                const tx = model.liquidityAbi.parseTransaction(body.params[0])
                const isTag = body.params[0].to.toLowerCase() === deployed.tag.toLowerCase()
                const isPoolBalance = tx.name === 'balanceOf' && tx.args[0].toLowerCase() === deployed.pool.toLowerCase()
                const values = { TAG: change.tag ?? state.tag, USDT: state.usdt, poolTAG: change.category ?? state.category,
                    getTAG: state.category, pool: state.pool, decimals: change.decimals ?? 6, getReserves: [state.reserveUSDT, state.reserveTAG],
                    totalLiquidity: state.totalLiquidity, MINIMUM_LIQUIDITY: state.minimumLiquidity, liquidity: state.shares,
                    balanceOf: isPoolBalance ? isTag ? state.reserveTAG : state.reserveUSDT : isTag ? state.balanceTAG : state.balanceUSDT,
                    allowance: 0n, totalSupply: state.tagSupply, getValue: state.tagValue }
                const value = values[tx.name]
                result = model.liquidityAbi.encodeFunctionResult(tx.name, tx.name === 'getReserves' ? value : [value])
            }
            return Response.json({ result })
        }
        const snapshot = await model.readLiquiditySnapshot('testnet', account, deployed.category, configuration, undefined, fetcher, properties)
        return { snapshot, calls }
    }
    assert.deepEqual((await read()).snapshot, state)
    const aligned = await read({}, [{ address: account, tag: state.category, decimals: 6, balance: 1n, supply: 1n, value: 1n, block: 1 }])
    assert.equal(aligned.snapshot.properties[0].block, state.block)
    assert.equal(aligned.snapshot.properties[0].balance, state.balanceUSDT)
    for (const change of [{ chain: '0x1' }, { tag: account }, { decimals: 18 }, { category: 'ita03a' }]) await assert.rejects(read(change))
})


test('subsequent deposits accept reserve movement within slippage and reject a smaller share allocation', async () => {
    for (const [delta, allowed] of [[100000n, true], [1000000n, false]]) {
        const app = fixture('remove')
        app.settings.request.action = 'add'; app.settings.state.balanceTAG = 1000000000n
        const quote = await app.controller.prepare()
        app.settings.state.reserveTAG += delta
        if (allowed) await app.controller.submit(quote)
        else await assert.rejects(app.controller.submit(quote), /liquidità cambiati/)
        assert.equal(app.calls.some(call => call[0] === 'send'), allowed)
    }
})


test('corrupt confirmed journals are rejected before rendering received amounts', async () => {
    const app = fixture(), quote = await app.controller.prepare()
    await app.controller.submit(quote)
    const key = 'liquidity:v1:' + app.settings.identity
    app.journal.set(key, JSON.stringify({ ...app.controller.saved(), status: 'confirmed' }))
    assert.throws(() => app.create().saved(), /non leggibile/)
})


test('a finalized free TAG balance is replaced by the LP snapshot balance before adding the LP value', () => {
    const app = fixture('remove'), snapshot = app.settings.state
    const finalizedFund = { address: snapshot.tag, pool: snapshot.pool, tag: snapshot.category, decimals: 6,
        balance: 100000000n, supply: snapshot.tagSupply, value: snapshot.tagValue, block: 11990000 }
    const base = { status: 'ready', valueUsd: { numerator: 100n, denominator: 1n }, funds: [finalizedFund], snapshots: [] }
    const result = portfolio.withLiquidityPortfolio(base, { snapshots: [snapshot], ready: true, timestamp: 100 })
    assert.equal(result.funds[0].balance, 0n)
    assert.equal(result.funds[0].block, snapshot.block)
    assert.deepEqual(result.valueUsd, { numerator: 99999n, denominator: 500n })
    assert.equal(result.liquidityReady, true)
})


test('known direct Property and free TAG holdings align to the LP block during a conversion', () => {
    const app = fixture('remove'), snapshot = { ...app.settings.state, shares: 0n, balanceTAG: 50000000n }
    const property = { address: account, tag: snapshot.category, decimals: 6, block: 11990000,
        balance: 100000000n, supply: 100000000n, value: 100000000n }
    const fund = { ...property, address: snapshot.tag, pool: snapshot.pool, balance: 0n, supply: snapshot.tagSupply, value: snapshot.tagValue }
    const base = { status: 'ready', valueUsd: { numerator: 100n, denominator: 1n }, funds: [fund], snapshots: [property] }
    const waiting = portfolio.withLiquidityPortfolio(base, { snapshots: [snapshot], ready: true })
    assert.equal(waiting.status, 'stale')
    assert.equal(waiting.valueUsd, undefined, 'Do not combine a new TAG balance with an old direct Property balance')
    snapshot.properties = [{ ...property, balance: 50000000n, block: snapshot.block }]
    const aligned = portfolio.withLiquidityPortfolio(base, { snapshots: [snapshot], ready: true })
    assert.deepEqual(aligned.valueUsd, base.valueUsd)
    assert.equal(aligned.snapshots[0].block, snapshot.block)
    assert.equal(aligned.funds[0].block, snapshot.block)
    assert.equal(aligned.status, 'ready')
})


const { verifiedPropertySwapGuard: guard } = await loadTypescript(new URL('../runtime/propertySwapGuardDeployment.ts', import.meta.url))
const { conversionAbi, estimatePropertyDeposit } = await loadTypescript(new URL('../runtime/propertyConversion.ts', import.meta.url))
const { propertySwapGuardAbi } = await loadTypescript(new URL('../runtime/propertySwapGuard.ts', import.meta.url))
const propertyAddress = '0x9C2A46E7eD767C7bb6f7A5fF59a1F044B9f4210f'


function propertyFixture(source = 'usdt', bootstrap = false) {
    const app = fixture()
    Object.assign(app.settings.request, { mode: 'single-property', property: propertyAddress, source })
    Object.assign(app.settings.state, { balanceTAG: 0n, guard: guard.address,
        ...(bootstrap ? {} : { reserveUSDT: 70000001n, reserveTAG: 200000003n, totalLiquidity: 300000003n }),
        deposit: { property: propertyAddress, pool: deployed.pool, tag: deployed.tag, category: deployed.category,
            balance: 1000000000n, supply: 2000000000n, value: 3000000000n, tagSupply: state.tagSupply,
            tagValue: state.tagValue, deposited: 123456789n, allowance: 0n, poolPropertyBalance: 123456789n } })
    return app
}


test('Property liquidity works from zero TAG for both inputs and bootstrap, including fee and residual rounding', () => {
    for (const bootstrap of [false, true]) for (const source of ['usdt', 'rothbit']) {
        const app = propertyFixture(source, bootstrap), snapshot = app.settings.state
        const quote = model.estimateLiquidity(snapshot, app.settings.request, price)
        const { conversion, after } = model.propertyLiquidityState(snapshot, quote.propertyAmount)
        assert.equal(after.reserveTAG, snapshot.reserveTAG + conversion.feeTAG)
        assert.equal(after.tagSupply, snapshot.tagSupply + conversion.tagAmount)
        assert.equal(after.tagValue, conversion.newValue)
        assert.equal(quote.conversionFeeTAG, conversion.tagAmount * 2n / 1000n)
        assert.ok(quote.maxTAG <= conversion.netTAG * 995n / 1000n)
        assert.equal(quote.residualTAG, conversion.netTAG - quote.amountTAG)
        assert.ok(quote.shares > 0n)
        if (source === 'usdt') {
            assert.equal(quote.maxUSDT, 100000000n)
            const previous = model.propertyLiquidityState(snapshot, quote.propertyAmount - 1n).after
            const needed = bootstrap ? quote.maxUSDT * previous.tagSupply / previous.tagValue
                : (quote.maxUSDT * previous.reserveTAG + previous.reserveUSDT - 1n) / previous.reserveUSDT
            assert.ok(previous.balanceTAG < needed, 'The previous integer quantity must be insufficient')
        } else assert.equal(quote.propertyAmount, 100n * 1000000n * price.denominator * snapshot.deposit.supply / (price.numerator * snapshot.deposit.value))
    }
})


test('Property batch checks the entire authorized TAG deposit and resets partial allowances', () => {
    const app = propertyFixture(), snapshot = app.settings.state
    snapshot.deposit.allowance = 1n; snapshot.allowanceUSDT = 1n; snapshot.allowanceTAG = 1n
    const quote = model.estimateLiquidity(snapshot, app.settings.request, price)
    const calls = model.liquidityCalls(snapshot, { ...app.settings.request, ...quote })
    const decoded = calls.map(call => {
        for (const abi of [model.liquidityAbi, conversionAbi, propertySwapGuardAbi]) {
            try { const value = abi.parseTransaction(call); if (value) return value } catch {}
        }
    })
    assert.deepEqual(decoded.map(tx => tx.name), ['checkpoint', 'approve', 'approve', 'propertyToTAG', 'requireIncrease',
        'approve', 'approve', 'approve', 'approve', 'addLiquidity'])
    assert.equal(decoded[2].args[1], quote.propertyAmount)
    assert.equal(decoded[4].args[1], quote.maxTAG)
    assert.equal(decoded[8].args[1], quote.maxTAG)
    for (const index of [1, 5, 7]) assert.equal(decoded[index].args[1], 0n)
})


test('Property quotes reject incompatible categories, links, missing guard, insufficient balances, fees and expiry', async () => {
    for (const change of [app => { app.settings.state.deposit.category = 'ita03a' },
        app => { app.settings.state.deposit.pool = account }, app => { app.settings.state.guard = account },
        app => { app.settings.state.deposit.balance = 1n }, app => { app.settings.state.balanceUSDT = 100000000n },
        app => { app.settings.request.property = account }]) {
        const app = propertyFixture(); change(app)
        await assert.rejects(app.controller.prepare())
        assert.equal(app.calls.some(call => call[0] === 'send'), false)
    }
    for (const change of [app => { app.settings.state.deposit.balance = 1n }, app => { app.settings.time += 60000 },
        app => { app.settings.state.deposit.value /= 2n }, app => { app.settings.state.reserveTAG *= 2n },
        app => { app.settings.fee++ }, app => { app.settings.balance = 100000000n }]) {
        const app = propertyFixture(), quote = await app.controller.prepare(); change(app)
        await assert.rejects(app.controller.submit(quote))
        assert.equal(app.calls.some(call => call[0] === 'send'), false)
    }
})


test('Property confirmation records the fixed approved units and guard', async () => {
    const app = propertyFixture('rothbit'), quote = await app.controller.prepare()
    await app.controller.submit(quote)
    const record = app.controller.saved()
    assert.equal(record.propertyAmount, quote.propertyAmount.toString())
    assert.equal(record.mode, 'single-property')
    assert.equal(record.guard, guard.address)
    assert.equal(record.maxTAG, quote.maxTAG.toString())
})


test('restart reconciliation requires conversion, guard and liquidity in order and derives actual residual TAG', async () => {
    const app = propertyFixture(), quote = await app.controller.prepare()
    await app.controller.submit(quote)
    const reopened = app.create()
    app.settings.success = true; app.settings.finality = 'confirmed'; app.settings.included = true
    const conversion = estimatePropertyDeposit(app.settings.state.deposit, quote.propertyAmount, price)
    const log = (address, abi, name, args) => ({ address, ...abi.encodeEventLog(abi.getEvent(name), args) })
    const converted = log(deployed.pool, conversionAbi, 'PropertyConvertedToTAG', [account, propertyAddress,
        quote.propertyAmount, conversion.tagAmount, conversion.feeTAG])
    const checked = log(guard.address, propertySwapGuardAbi, 'BalanceIncreaseChecked', [account, deployed.tag,
        123n, 123n + conversion.netTAG, quote.maxTAG])
    const added = log(deployed.pool, model.liquidityAbi, 'LiquidityAdded', [account, quote.amountUSDT, quote.amountTAG, quote.shares])
    for (const events of [[added], [converted, added], [checked, converted, added], [converted, added, checked],
        [converted, { ...checked, address: account }, added], [converted, checked, { ...added, address: account }]]) {
        app.settings.events = events
        assert.equal((await reopened.refresh()).status, 'pending')
    }
    app.settings.events = [converted, checked, added]
    app.settings.included = false
    assert.equal((await reopened.refresh()).status, 'pending')
    app.settings.included = true
    const result = await reopened.refresh()
    assert.equal(result.status, 'confirmed')
    assert.equal(result.actualResidualTAG, (conversion.netTAG - quote.amountTAG).toString())
    assert.equal(result.actualConversionFeeTAG, conversion.feeTAG.toString())
    assert.equal(app.create().saved().status, 'confirmed')
    const key = 'liquidity:v1:' + app.settings.identity
    app.journal.set(key, JSON.stringify({ ...result, actualResidualTAG: '0' }))
    assert.throws(() => app.create().saved(), /non leggibile/)
})



test('minimum Property search crosses nonmonotone fee boundaries without skipping a smaller valid deposit', () => {
    const app = propertyFixture()
    Object.assign(app.settings.state, { reserveUSDT: 10000n, reserveTAG: 4n })
    Object.assign(app.settings.state.deposit, { balance: 1000n, supply: 1000n, value: 1000n, deposited: 0n })
    app.settings.request.amount = '1'
    const quote = model.estimateLiquidity(app.settings.state, app.settings.request, price)
    assert.equal(quote.propertyAmount, 403n)
    assert.equal(quote.maxUSDT, 1000000n)
    assert.equal(quote.maxTAG, 400n)
    assert.equal(model.propertyLiquidityState(app.settings.state, 500n).after.balanceTAG, 496n)
    // Il saldo massimo può essere insufficiente anche se una quantità inferiore basta.
    app.settings.state.deposit.balance = 500n
    assert.equal(model.estimateLiquidity(app.settings.state, app.settings.request, price).propertyAmount, 403n)
})


test('first Property liquidity initializes TAG NAV and charges no conversion fee when TAG supply is zero', () => {
    for (const source of ['usdt', 'rothbit']) {
        const app = propertyFixture(source, true)
        Object.assign(app.settings.state, { tagSupply: 0n, tagValue: 0n, reserveTAG: 0n })
        Object.assign(app.settings.state.deposit, { tagSupply: 0n, tagValue: 0n, deposited: 0n })
        const quote = model.estimateLiquidity(app.settings.state, app.settings.request, price)
        assert.equal(quote.conversionFeeTAG, 0n)
        assert.ok(quote.shares > 0n)
        assert.ok(quote.mintedTAG > quote.maxTAG)
    }
})
