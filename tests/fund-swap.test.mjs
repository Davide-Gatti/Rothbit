import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { Interface } from 'ethers'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { propertySwapGuardAbi } = await loadTypescript(new URL('../runtime/propertySwapGuard.ts', import.meta.url))
const guard = '0x3333333333333333333333333333333333333333'
const { conversionAbi } = await loadTypescript(new URL('../runtime/propertyConversion.ts', import.meta.url))
const model = await loadTypescript(new URL('../runtime/fundSwap.ts', import.meta.url))
const { sepoliaITA03A: deployed } = await loadTypescript(new URL('../runtime/ethereumDeployments.ts', import.meta.url))
const account = '0x1111111111111111111111111111111111111111'
const hash = '0x' + 'a'.repeat(64), transactionHash = '0x' + 'b'.repeat(64), blockHash = '0x' + 'c'.repeat(64)
const configuration = { ethereum: { usdtAddress: deployed.usdt,
    pools: [{ address: deployed.pool, deploymentBlock: deployed.deploymentBlock, category: deployed.category }] } }
const snapshot = { ...deployed, account, block: 12000000, reserveUSDT: 1000000000n, reserveTAG: 2000000000n,
    totalLiquidity: 1000000000n, minimumLiquidity: 1000n, shares: 0n, balanceUSDT: 100000000n, balanceTAG: 0n,
    allowanceUSDT: 0n, allowanceTAG: 0n, tagSupply: 3000000000n, tagValue: 3000000000n }
const request = { direction: 'usdt-to-tag', amount: '10,123456', category: deployed.category, pool: deployed.pool }


function fixture(direction = 'usdt-to-tag') {
    const settings = { state: { ...snapshot }, request: { ...request, direction }, identity: 'wallet:sepolia', ready: true,
        visible: true, network: 'testnet', time: 1000, fee: 10000n, balance: snapshot.balanceUSDT,
        finality: 'pending', success: undefined, canonical: null, events: [], beforeSend: undefined, failSend: false,
        token: { address: deployed.usdt, decimals: 6 } }
    if (direction === 'tag-to-usdt') { settings.request.tag = deployed.tag; settings.state.balanceTAG = 100000000n }
    if (direction === 'usdt-to-property') {
        settings.request.property = '0x2222222222222222222222222222222222222222'
        settings.state.redemption = { property: settings.request.property, category: deployed.category, pool: deployed.pool, tag: deployed.tag,
            balance: 0n, supply: 1000000000000n, value: 100000000000n, tagSupply: snapshot.tagSupply, tagValue: snapshot.tagValue,
            deposited: 30000000000n, allowance: 0n, poolPropertyBalance: 30000000000n }
    }
    if (direction === 'property-to-usdt') {
        settings.request.property = '0x2222222222222222222222222222222222222222'
        settings.request.amount = '9,00'
        settings.state.guard = guard
        settings.state.deposit = { property: settings.request.property, category: deployed.category, pool: deployed.pool, tag: deployed.tag,
            balance: 1000000000n, supply: 1000000000000n, value: 100000000000n, tagSupply: snapshot.tagSupply, tagValue: snapshot.tagValue,
            deposited: 30000000000n, allowance: 0n }
    }
    const calls = [], journal = new Map()
    const session = () => ({ identity: settings.identity, selection: JSON.stringify(settings.request), ready: settings.ready, visible: settings.visible,
        address: account, network: settings.network, configuration, request: { ...settings.request }, ethereum: {
            getAddress: async () => account,
            quoteSendTransaction: async transactions => { calls.push(['quote', transactions]); return { fee: settings.fee } },
            getTokenBalance: async () => settings.balance,
            sendTransaction: async (transactions, cap, beforeSend) => {
                settings.beforeSend?.(); beforeSend?.(); calls.push(['send', transactions, cap])
                assert.equal(JSON.parse(journal.get('fund-swap:v1:' + settings.identity)).status, 'submitting')
                if (settings.failSend) throw new Error('timeout')
                return { hash, fee: settings.fee }
            },
            getTransaction: async () => ({ hash, transactionHash, finality: settings.finality, success: settings.success,
                receipt: { logs: settings.events } })
        } })
    const create = () => model.createFundSwap({ session, journal, readState: async () => ({ ...settings.state }),
        verifyToken: async () => settings.token, readPrice: async () => ({ numerator: 9n, denominator: 10n }),
        resolveGuard: () => ({ address: guard, chainId: 11155111, deploymentBlock: 12000000, runtimeHash: blockHash }), confirmation: async () => settings.canonical, now: () => settings.time })
    return { settings, calls, journal, create, controller: create() }
}
function event(quote, overrides = {}) {
    const encoded = model.fundSwapAbi.encodeEventLog(model.fundSwapAbi.getEvent('Swapped'),
        [overrides.account ?? account, overrides.buying ?? ['usdt-to-tag', 'usdt-to-property'].includes(quote.direction), overrides.amountIn ?? (quote.direction === 'property-to-usdt' ? quote.tagAmount : quote.amountIn), overrides.amountOut ?? quote.swapAmountOut ?? quote.amountOut])
    return { address: overrides.pool ?? deployed.pool, ...encoded }
}


test('ABI matches deployed swap and indexed confirmation event', async () => {
    const artifact = JSON.parse(await readFile(new URL('../contracts/deployments/ethereum/sepolia/ITA03A/artifacts/LiquidityPool.json', import.meta.url)))
    const abi = new Interface(artifact.abi)
    assert.equal(model.fundSwapAbi.getFunction('swap').format('sighash'), abi.getFunction('swap').format('sighash'))
    assert.equal(model.fundSwapAbi.getEvent('Swapped').format('sighash'), abi.getEvent('Swapped').format('sighash'))
    assert.deepEqual(model.fundSwapAbi.getEvent('Swapped').inputs.map(x => !!x.indexed), abi.getEvent('Swapped').inputs.map(x => !!x.indexed))
})
for (const direction of ['usdt-to-tag', 'tag-to-usdt']) {
    test(direction + ': exact six decimal input, fee formula and floor minimum', () => {
        const app = fixture(direction), state = app.settings.state
        const quote = model.estimateFundSwap(state, app.settings.request)
        const reserveIn = direction === 'usdt-to-tag' ? state.reserveUSDT : state.reserveTAG
        const reserveOut = direction === 'usdt-to-tag' ? state.reserveTAG : state.reserveUSDT
        assert.equal(quote.amountIn, 10123456n)
        assert.equal(quote.amountOut, 10123456n * 995n * reserveOut / (reserveIn * 1000n + 10123456n * 995n))
        assert.equal(quote.minAmountOut, quote.amountOut * 995n / 1000n)
        for (const amount of ['0', '0.0000001', '1.1234567', '-1', '1e2']) assert.throws(() => model.estimateFundSwap(state, { ...app.settings.request, amount }))
        for (const changed of [{ reserveTAG: 0n }, { reserveUSDT: 0n }, { [direction === 'usdt-to-tag' ? 'reserveTAG' : 'reserveUSDT']: 1n }, { reserveUSDT: (1n << 256n) - 1n }]) {
            assert.throws(() => model.estimateFundSwap({ ...state, ...changed }, app.settings.request))
        }
    })
    test(direction + ': atomic limited approvals, reset and allowance changes', async () => {
        const app = fixture(direction), field = direction === 'usdt-to-tag' ? 'allowanceUSDT' : 'allowanceTAG'
        app.settings.state[field] = 1n
        const quote = await app.controller.prepare()
        const calls = model.fundSwapCalls(app.settings.state, quote)
        assert.deepEqual(calls.map(call => model.fundSwapAbi.parseTransaction(call).name), ['approve', 'approve', 'swap'])
        assert.equal(model.fundSwapAbi.parseTransaction(calls[0]).args[1], 0n)
        assert.equal(model.fundSwapAbi.parseTransaction(calls[1]).args[1], quote.amountIn)
        app.settings.state[field] = quote.amountIn
        await assert.rejects(app.controller.submit(quote), /Autorizzazioni cambiate/)
        assert.equal(app.calls.filter(x => x[0] === 'send').length, 0)
    })
    test(direction + ': gas must be funded before expected proceeds', async () => {
        const app = fixture(direction)
        app.settings.state.balanceUSDT = direction === 'usdt-to-tag' ? 10123456n : 0n
        await assert.rejects(app.controller.prepare(), /Saldo USDT insufficiente/)
        app.settings.state.balanceUSDT = 10133456n
        const quote = await app.controller.prepare()
        app.settings.balance = direction === 'usdt-to-tag' ? 10123456n : 0n
        await assert.rejects(app.controller.submit(quote), /Saldo USDT insufficiente/)
    })
    test(direction + ': reserve changes within approved tolerance execute with original minimum', async () => {
        const app = fixture(direction), quote = await app.controller.prepare()
        app.settings.state.reserveTAG = app.settings.state.reserveTAG * 999n / 1000n
        const record = await app.controller.submit(quote)
        assert.equal(record.status, 'pending')
        const sent = app.calls.find(x => x[0] === 'send')
        assert.equal(sent[2], quote.maxFee)
        assert.equal(model.fundSwapAbi.parseTransaction(sent[1].at(-1)).args[2], quote.minAmountOut)
        await assert.rejects(app.controller.submit(quote))
    })
    test(direction + ': reserves outside tolerance reject without sending', async () => {
        const app = fixture(direction), quote = await app.controller.prepare()
        if (direction === 'usdt-to-tag') app.settings.state.reserveTAG /= 2n
        else app.settings.state.reserveUSDT /= 2n
        await assert.rejects(app.controller.submit(quote), /tolleranza/)
        assert.equal(app.calls.filter(x => x[0] === 'send').length, 0)
    })
    test(direction + ': restart reconciles one canonical block and validates pool, account, direction and amounts', async () => {
        const app = fixture(direction), quote = await app.controller.prepare()
        await app.controller.submit(quote)
        const restarted = app.create()
        await assert.rejects(restarted.prepare())
        app.settings.finality = 'confirmed'; app.settings.success = true
        app.settings.events = [event(quote)]
        assert.equal((await restarted.refresh()).status, 'pending')
        app.settings.canonical = blockHash
        for (const override of [{ pool: account }, { account: deployed.pool }, { buying: direction !== 'usdt-to-tag' },
            { amountIn: quote.amountIn + 1n }, { amountOut: quote.minAmountOut - 1n }]) {
            app.settings.events = [event(quote, override)]
            assert.equal((await restarted.refresh()).status, 'pending')
        }
        app.settings.events = [event(quote, { amountOut: quote.amountOut + 1n })]
        const confirmed = await restarted.refresh()
        assert.equal(confirmed.status, 'confirmed')
        assert.equal(confirmed.received, (quote.amountOut + 1n).toString())
        assert.equal(confirmed.confirmedBlockHash, blockHash)
        assert.equal(app.calls.filter(x => x[0] === 'send').length, 1)
        restarted.reset(); assert.equal(restarted.saved(), null)
    })
}
test('quote expiry, fee increase, account/network/pair changes and double click prevent sends', async () => {
    for (const change of [app => { app.settings.time += 60000 }, app => { app.settings.fee++ },
        app => { app.settings.identity = 'other' }, app => { app.settings.network = 'mainnet' },
        app => { app.settings.request.category = 'ita03a' }, app => { app.settings.visible = false }]) {
        const app = fixture(), quote = await app.controller.prepare()
        change(app)
        await assert.rejects(app.controller.submit(quote))
        assert.equal(app.calls.filter(x => x[0] === 'send').length, 0)
    }
    const app = fixture(), quote = await app.controller.prepare()
    const results = await Promise.allSettled([app.controller.submit(quote), app.controller.submit(quote)])
    assert.equal(results.filter(x => x.status === 'fulfilled').length, 1)
    assert.equal(app.calls.filter(x => x[0] === 'send').length, 1)
})
test('uncertain broadcast and crash before hash cannot be reset or automatically sent again', async () => {
    const app = fixture(), quote = await app.controller.prepare()
    app.settings.failSend = true
    await assert.rejects(app.controller.submit(quote), /timeout/)
    const restarted = app.create()
    assert.equal(restarted.saved().status, 'uncertain')
    assert.throws(() => restarted.reset())
    await assert.rejects(restarted.prepare())
    assert.equal((await restarted.refresh()).status, 'uncertain')
})
test('first TAG purchase needs no owned TAG; wrong USDT, category, deployment and decimals fail closed', async () => {
    assert.ok(await fixture().controller.prepare())
    for (const change of [app => { app.settings.token.decimals = 18 }, app => { app.settings.token.address = account },
        app => { app.settings.request.pool = account }, app => { app.settings.request.category = 'ita03a' },
        app => { app.settings.state.tag = account }]) {
        const app = fixture(); change(app)
        await assert.rejects(app.controller.prepare())
    }
})

test('invalidation during an async quote and changes immediately before signing cannot broadcast', async () => {
    const app = fixture()
    const pending = app.controller.prepare()
    app.controller.invalidate()
    await assert.rejects(pending, /annullato/)
    const quote = await app.controller.prepare()
    app.settings.beforeSend = () => { app.settings.request.amount = '2' }
    await assert.rejects(app.controller.submit(quote), /selezione cambiati/)
    assert.equal(app.controller.saved().status, 'failed')
    assert.equal(app.calls.filter(x => x[0] === 'send').length, 0)
})
test('an included failure is terminal, while a missing event never marks success', async () => {
    const app = fixture(), quote = await app.controller.prepare()
    await app.controller.submit(quote)
    app.settings.finality = 'confirmed'; app.settings.success = true; app.settings.canonical = blockHash
    assert.equal((await app.controller.refresh()).status, 'pending')
    app.settings.success = false
    assert.equal((await app.controller.refresh()).status, 'failed')
    app.controller.reset()
    assert.equal(app.controller.saved(), null)
})

test('delta compares pool USDT per TAG with intrinsic value per TAG, before and after the trade', () => {
    const state = { ...snapshot, reserveUSDT: 95000000n, reserveTAG: 1000000n,
        tagSupply: 10000000n, tagValue: 1000000000n }
    const metrics = model.fundSwapMetrics(state, 'usdt-to-tag', 5000000n, 50000n)
    assert.deepEqual(metrics.deltaBefore, { numerator: -5n, denominator: 1n })
    assert.deepEqual(metrics.deltaAfter, { numerator: 100n, denominator: 19n })
    const example = model.fundSwapMetrics({ ...snapshot, reserveUSDT: 98500000n, reserveTAG: 100000000n },
        'usdt-to-tag', 2480000n, 1000000n)
    assert.deepEqual(example.deltaBefore, { numerator: -3n, denominator: 2n })
    assert.deepEqual(example.deltaAfter, { numerator: 2n, denominator: 1n })
})
for (const direction of ['usdt-to-tag', 'tag-to-usdt']) {
    test(direction + ': price impact and deltas follow the same reserves and exact output as the quote', async () => {
        const app = fixture(direction), quote = await app.controller.prepare(), state = app.settings.state
        const buying = direction === 'usdt-to-tag'
        const reserveIn = buying ? state.reserveUSDT : state.reserveTAG
        const reserveOut = buying ? state.reserveTAG : state.reserveUSDT
        const impact = quote.metrics.priceImpact
        assert.equal(impact.numerator * quote.amountIn * reserveOut,
            (quote.amountIn * reserveOut - quote.amountOut * reserveIn) * 100n * impact.denominator)
        const nextUSDT = buying ? state.reserveUSDT + quote.amountIn : state.reserveUSDT - quote.amountOut
        const nextTAG = buying ? state.reserveTAG - quote.amountOut : state.reserveTAG + quote.amountIn
        const delta = quote.metrics.deltaAfter
        assert.equal(delta.numerator * nextTAG * state.tagValue,
            (nextUSDT * state.tagSupply - nextTAG * state.tagValue) * 100n * delta.denominator)
        const before = quote.metrics.deltaBefore
        assert.ok(buying ? delta.numerator * before.denominator > before.numerator * delta.denominator
            : delta.numerator * before.denominator < before.numerator * delta.denominator)
        assert.deepEqual((await app.controller.estimate()).metrics, quote.metrics)
        app.settings.state.reserveUSDT += 1000000n
        assert.deepEqual(quote.metrics.deltaBefore, before)
        assert.notDeepEqual((await app.controller.estimate()).metrics.deltaBefore, before)
    })
}
test('missing intrinsic valuation keeps price impact and swap available but leaves deltas unavailable', () => {
    for (const changed of [{ tagSupply: 0n }, { tagValue: 0n }]) {
        const estimate = model.estimateFundSwap({ ...snapshot, ...changed }, request)
        assert.ok(estimate.metrics.priceImpact.numerator > 0n)
        assert.equal(estimate.metrics.deltaBefore, null)
        assert.equal(estimate.metrics.deltaAfter, null)
    }
})


function propertyEvent(quote, overrides = {}) {
    return { address: overrides.pool ?? deployed.pool, ...conversionAbi.encodeEventLog(conversionAbi.getEvent('TAGConvertedToProperty'),
        [overrides.account ?? account, overrides.property ?? quote.property, overrides.tagAmount ?? quote.tagAmount,
            overrides.amountOut ?? quote.amountOut, overrides.feeTAG ?? quote.tagAmount * 2n / 1000n]) }
}

test('USDT -> single property quotes both fees and atomically buys and redeems only guaranteed new TAG', async () => {
    const app = fixture('usdt-to-property'), quote = await app.controller.prepare()
    const rawTAG = quote.amountIn * 995n * snapshot.reserveTAG / (snapshot.reserveUSDT * 1000n + quote.amountIn * 995n)
    assert.equal(quote.swapAmountOut, rawTAG)
    assert.equal(quote.tagAmount, rawTAG * 995n / 1000n)
    const feeTAG = quote.tagAmount * 2n / 1000n, collateral = (quote.tagAmount - feeTAG) * snapshot.tagValue / snapshot.tagSupply
    assert.equal(quote.amountOut, collateral * app.settings.state.redemption.supply / app.settings.state.redemption.value)
    assert.equal(quote.minAmountOut, quote.amountOut * 995n / 1000n)
    const calls = app.calls.find(x => x[0] === 'quote')[1]
    const names = calls.map(call => { try { return model.fundSwapAbi.parseTransaction(call)?.name ?? conversionAbi.parseTransaction(call).name }
        catch { return conversionAbi.parseTransaction(call).name } })
    assert.deepEqual(names, ['approve', 'swap', 'approve', 'TAGtoProperty'])
    assert.equal(model.fundSwapAbi.parseTransaction(calls[1]).args[2], quote.tagAmount)
    assert.equal(model.fundSwapAbi.parseTransaction(calls[2]).args[1], feeTAG)
    const last = conversionAbi.parseTransaction(calls[3])
    assert.equal(last.args[0].toLowerCase(), quote.property.toLowerCase())
    assert.equal(last.args[1], quote.tagAmount)
    assert.equal(last.args[2], quote.minAmountOut)
    await app.controller.submit(quote)
    assert.equal(app.calls.filter(x => x[0] === 'send').length, 1)
    assert.ok(quote.swapAmountOut - quote.tagAmount > 0n)
})
test('USDT -> property uses fresh reserves but the approved TAG amount and property minimum', async () => {
    const app = fixture('usdt-to-property'), quote = await app.controller.prepare()
    app.settings.state.reserveTAG = snapshot.reserveTAG * 999n / 1000n
    await app.controller.submit(quote)
    const sent = app.calls.find(x => x[0] === 'send')[1]
    assert.equal(model.fundSwapAbi.parseTransaction(sent[1]).args[2], quote.tagAmount)
    assert.equal(conversionAbi.parseTransaction(sent.at(-1)).args[2], quote.minAmountOut)
    const bad = fixture('usdt-to-property'), approved = await bad.controller.prepare()
    bad.settings.state.reserveTAG /= 2n
    await assert.rejects(bad.controller.submit(approved), /tolleranza/)
})
test('USDT -> property refuses missing collateral, backing, wrong links or changed conversion allowance', async () => {
    for (const change of [app => { app.settings.state.redemption = undefined }, app => { app.settings.state.redemption.deposited = 0n },
        app => { app.settings.state.redemption.poolPropertyBalance = 1n }, app => { app.settings.state.redemption.category = 'ita03a' },
        app => { app.settings.state.redemption.property = account }, app => { app.settings.state.redemption.pool = account },
        app => { app.settings.state.redemption.tag = account }, app => { app.settings.state.redemption.tagValue++ }]) {
        const app = fixture('usdt-to-property'); change(app)
        await assert.rejects(app.controller.prepare())
        assert.equal(app.calls.some(x => x[0] === 'send'), false)
    }
    const app = fixture('usdt-to-property'), quote = await app.controller.prepare()
    app.settings.state.allowanceTAG = 1n
    await assert.rejects(app.controller.submit(quote), /Autorizzazioni cambiate/)
})
test('USDT -> property requires both matching events in order after one canonical confirmation and saves residual TAG', async () => {
    const app = fixture('usdt-to-property'), quote = await app.controller.prepare()
    await app.controller.submit(quote)
    const controller = app.create()
    app.settings.success = true; app.settings.finality = 'confirmed'; app.settings.canonical = blockHash
    for (const events of [[event(quote)], [propertyEvent(quote)], [propertyEvent(quote), event(quote)],
        [event(quote), propertyEvent(quote, { property: account })], [event(quote), propertyEvent(quote, { account: deployed.pool })],
        [event(quote), propertyEvent(quote, { amountOut: quote.minAmountOut - 1n })], [event(quote), propertyEvent(quote, { tagAmount: quote.tagAmount + 1n })],
        [event(quote), propertyEvent(quote, { feeTAG: 0n })], [event(quote, { amountOut: quote.tagAmount - 1n }), propertyEvent(quote)]]) {
        app.settings.events = events
        assert.equal((await controller.refresh()).status, 'pending')
    }
    app.settings.events = [event(quote), propertyEvent(quote)]
    app.settings.canonical = null
    assert.equal((await controller.refresh()).status, 'pending')
    app.settings.canonical = blockHash
    const record = await controller.refresh()
    assert.equal(record.status, 'confirmed')
    assert.equal(record.received, quote.amountOut.toString())
    assert.equal(record.receivedTAG, (quote.swapAmountOut - quote.tagAmount).toString())
    assert.equal(record.property, quote.property)
    assert.deepEqual(app.create().saved(), record)
    assert.equal(app.calls.filter(x => x[0] === 'send').length, 1)
})
test('USDT -> property reserves USDT for input and network fee, expires and cannot resend after an uncertain submission', async () => {
    const app = fixture('usdt-to-property')
    app.settings.state.balanceUSDT = 10123456n
    await assert.rejects(app.controller.prepare(), /Saldo USDT insufficiente/)
    app.settings.state.balanceUSDT = snapshot.balanceUSDT
    const quote = await app.controller.prepare()
    app.settings.failSend = true
    await assert.rejects(app.controller.submit(quote))
    assert.equal(app.create().saved().status, 'uncertain')
    await assert.rejects(app.create().prepare())
    assert.throws(() => app.create().reset())
})

test('USDT -> property resets both partial allowances in the same batch, but never approves the redeem principal', async () => {
    const app = fixture('usdt-to-property')
    app.settings.state.allowanceUSDT = 1n; app.settings.state.allowanceTAG = 1n
    const quote = await app.controller.prepare(), calls = app.calls.find(x => x[0] === 'quote')[1]
    assert.equal(calls.length, 6)
    assert.equal(model.fundSwapAbi.parseTransaction(calls[0]).args[1], 0n)
    assert.equal(model.fundSwapAbi.parseTransaction(calls[1]).args[1], quote.amountIn)
    assert.equal(model.fundSwapAbi.parseTransaction(calls[3]).args[1], 0n)
    assert.equal(model.fundSwapAbi.parseTransaction(calls[4]).args[1], quote.tagAmount * 2n / 1000n)
    assert.equal(conversionAbi.parseTransaction(calls[5]).name, 'TAGtoProperty')
})
test('USDT -> property invalidates on property, wallet, network, quote expiry and fee changes', async () => {
    for (const change of [app => { app.settings.request.property = account }, app => { app.settings.identity = 'another-wallet' },
        app => { app.settings.network = 'mainnet' }, app => { app.settings.time += 60000 }, app => { app.settings.fee++ }]) {
        const app = fixture('usdt-to-property'), quote = await app.controller.prepare()
        change(app)
        await assert.rejects(app.controller.submit(quote))
        assert.equal(app.calls.some(x => x[0] === 'send'), false)
    }
    const app = fixture('usdt-to-property'), quote = await app.controller.prepare()
    app.settings.beforeSend = () => { app.settings.request.property = account }
    await assert.rejects(app.controller.submit(quote))
    assert.equal(app.controller.saved().status, 'failed')
})
test('USDT -> property delta includes redemption fee reserves and the resulting TAG supply and intrinsic value', async () => {
    const app = fixture('usdt-to-property'), quote = await app.controller.prepare(), property = app.settings.state.redemption
    const net = quote.tagAmount - quote.tagAmount * 2n / 1000n
    const supply = snapshot.tagSupply - net
    const oldCollateral = property.deposited * property.value / property.supply
    const newCollateral = (property.deposited - quote.amountOut) * property.value / property.supply
    const value = snapshot.tagValue - oldCollateral + newCollateral
    const reserveTAG = snapshot.reserveTAG - quote.swapAmountOut + quote.tagAmount * 2n / 1000n
    const reserveUSDT = snapshot.reserveUSDT + quote.amountIn
    const delta = quote.metrics.deltaAfter
    assert.equal(delta.numerator * reserveTAG * value, (reserveUSDT * supply - reserveTAG * value) * 100n * delta.denominator)
})


function saleEvents(quote, overrides = {}) {
    const net = overrides.net ?? quote.mintedTAG
    const fee = overrides.fee ?? quote.conversionFeeTAG
    const minted = { address: deployed.pool, ...conversionAbi.encodeEventLog(conversionAbi.getEvent('PropertyConvertedToTAG'),
        [overrides.account ?? account, overrides.property ?? quote.property, overrides.propertyAmount ?? quote.amountIn, net + fee, fee]) }
    const checked = { address: overrides.guard ?? guard, ...propertySwapGuardAbi.encodeEventLog(propertySwapGuardAbi.getEvent('BalanceIncreaseChecked'),
        [overrides.guardAccount ?? account, overrides.token ?? deployed.tag, 123n, 123n + net, overrides.minimum ?? quote.tagAmount]) }
    return [minted, checked, event(quote)]
}

test('property -> USDT converts EUR to exact property units, includes both fees and quotes post-deposit reserves', async () => {
    const app = fixture('property-to-usdt'), quote = await app.controller.prepare()
    assert.equal(quote.amountEuroCents, 900n)
    assert.equal(quote.amountIn, 100000000n)
    assert.equal(quote.conversionFeeTAG, 20000n)
    assert.equal(quote.mintedTAG, 9980000n)
    assert.equal(quote.tagAmount, quote.mintedTAG * 995n / 1000n)
    const reserveTAG = snapshot.reserveTAG + quote.conversionFeeTAG
    const expected = quote.tagAmount * 995n * snapshot.reserveUSDT / (reserveTAG * 1000n + quote.tagAmount * 995n)
    assert.equal(quote.amountOut, expected)
    assert.equal(quote.minAmountOut, expected * 995n / 1000n)
    const calls = app.calls.find(x => x[0] === 'quote')[1]
    const parse = call => propertySwapGuardAbi.parseTransaction(call) ?? conversionAbi.parseTransaction(call) ?? model.fundSwapAbi.parseTransaction(call)
    assert.deepEqual(calls.map(call => parse(call).name), ['checkpoint', 'approve', 'propertyToTAG', 'requireIncrease', 'approve', 'swap'])
    assert.equal(parse(calls[0]).args[0].toLowerCase(), deployed.tag.toLowerCase())
    assert.equal(parse(calls[1]).args[1], quote.amountIn)
    assert.equal(parse(calls[3]).args[1], quote.tagAmount)
    assert.equal(parse(calls[4]).args[1], quote.tagAmount)
    assert.equal(parse(calls[5]).args[0], quote.tagAmount)
    assert.equal(parse(calls[5]).args[1], false)
    await app.controller.submit(quote)
    assert.equal(app.calls.filter(x => x[0] === 'send').length, 1)
})
test('property -> USDT cannot pay gas out of expected proceeds and cannot spend an unavailable property balance', async () => {
    const app = fixture('property-to-usdt')
    app.settings.state.balanceUSDT = 0n
    await assert.rejects(app.controller.prepare(), /Saldo USDT insufficiente/)
    app.settings.state.balanceUSDT = 10000n
    const quote = await app.controller.prepare()
    app.settings.balance = 0n
    await assert.rejects(app.controller.submit(quote), /Saldo USDT insufficiente/)
    const poor = fixture('property-to-usdt')
    poor.settings.state.deposit.balance = 1n
    await assert.rejects(poor.controller.prepare(), /saldo Property/)
})
test('property -> USDT pins property and TAG amounts, allows reserve movement within the approved minimum and rejects NAV loss', async () => {
    const app = fixture('property-to-usdt'), quote = await app.controller.prepare()
    app.settings.state.reserveUSDT = snapshot.reserveUSDT * 999n / 1000n
    await app.controller.submit(quote)
    assert.equal(app.controller.saved().amountIn, quote.amountIn.toString())
    const bad = fixture('property-to-usdt'), badQuote = await bad.controller.prepare()
    bad.settings.state.tagValue *= 2n; bad.settings.state.deposit.tagValue *= 2n
    await assert.rejects(bad.controller.submit(badQuote), /TAG emessi inferiori/)
    assert.equal(bad.calls.some(x => x[0] === 'send'), false)
})
test('property -> USDT verifies deposit, balance guard and swap events in order after a canonical inclusion', async () => {
    const app = fixture('property-to-usdt'), quote = await app.controller.prepare()
    await app.controller.submit(quote)
    const controller = app.create()
    app.settings.success = true; app.settings.finality = 'confirmed'; app.settings.canonical = blockHash
    const good = saleEvents(quote)
    for (const events of [[good[0], good[2]], [good[1], good[0], good[2]], [good[2], good[0], good[1]],
        saleEvents(quote, { account: deployed.pool }), saleEvents(quote, { property: account }),
        saleEvents(quote, { guard: account }), saleEvents(quote, { guardAccount: deployed.pool }),
        saleEvents(quote, { token: account }), saleEvents(quote, { minimum: quote.tagAmount - 1n }),
        [good[0], good[1], event(quote, { amountIn: quote.tagAmount + 1n })],
        [good[0], good[1], event(quote, { amountOut: quote.minAmountOut - 1n })]]) {
        app.settings.events = events
        assert.equal((await controller.refresh()).status, 'pending')
    }
    app.settings.events = good; app.settings.canonical = null
    assert.equal((await controller.refresh()).status, 'pending')
    app.settings.canonical = blockHash
    const confirmed = await controller.refresh()
    assert.equal(confirmed.status, 'confirmed')
    assert.equal(confirmed.received, quote.amountOut.toString())
    assert.equal(confirmed.receivedTAG, (quote.mintedTAG - quote.tagAmount).toString())
    assert.deepEqual(app.create().saved(), confirmed)
    assert.equal(app.calls.filter(x => x[0] === 'send').length, 1)
})
test('property -> USDT rejects expired or changed selections, guard mismatches and double submission', async () => {
    for (const change of [app => { app.settings.time += 60000 }, app => { app.settings.request.property = account },
        app => { app.settings.identity = 'other' }, app => { app.settings.network = 'mainnet' },
        app => { app.settings.fee++ }, app => { app.settings.state.guard = account }]) {
        const app = fixture('property-to-usdt'), quote = await app.controller.prepare(); change(app)
        await assert.rejects(app.controller.submit(quote))
        assert.equal(app.calls.some(x => x[0] === 'send'), false)
    }
    const app = fixture('property-to-usdt'), quote = await app.controller.prepare()
    const results = await Promise.allSettled([app.controller.submit(quote), app.controller.submit(quote)])
    assert.equal(results.filter(x => x.status === 'fulfilled').length, 1)
})
