import { Interface, keccak256 } from 'ethers'
import { propertySwapGuard, propertySwapGuardAbi } from './propertySwapGuard'
import { ratio, add, type Ratio } from '../frontend/walletSummary'
import { conversionPool, readConversionConfirmation, conversionAbi, estimatePropertyDeposit, PropertyUnavailableError, type ConversionState } from './propertyConversion'
import { isValidEthereumAddress } from '../frontend/ethereumAddress'
import { ethereumChainId, validateEndpoint, type RothbitWalletConfig, type WalletNetwork } from './walletConfig'
import { isEthereumFeeRejected, type SubmissionJournal } from './ethereumSubmission'
import type { createWalletOperations } from './walletOperations'
import type { PropertySnapshot } from './propertyPortfolio'


export const liquidityAbi = new Interface([
    'function TAG() view returns(address)', 'function USDT() view returns(address)', 'function poolTAG() view returns(string)',
    'function getTAG() view returns(string)', 'function pool() view returns(address)',
    'function getReserves() view returns(uint256,uint256)', 'function liquidity(address) view returns(uint256)',
    'function totalLiquidity() view returns(uint256)', 'function MINIMUM_LIQUIDITY() view returns(uint256)',
    'function balanceOf(address) view returns(uint256)', 'function allowance(address,address) view returns(uint256)',
    'function decimals() view returns(uint8)', 'function totalSupply() view returns(uint256)', 'function getValue() view returns(uint256)',
    'function approve(address,uint256) returns(bool)', 'function addLiquidity(uint256,uint256,uint256) returns(uint256,uint256,uint256)',
    'function removeLiquidity(uint256,uint256,uint256) returns(uint256,uint256)',
    'event LiquidityAdded(address indexed user,uint256 amountUSDT,uint256 amountTAG,uint256 liquidityAmount)',
    'event LiquidityRemoved(address indexed user,uint256 amountUSDT,uint256 amountTAG,uint256 liquidityAmount)'
])
export type LiquiditySnapshot = {
    deposit?: ConversionState; guard?: string
    redemption?: ConversionState
    properties?: PropertySnapshot[]
    pool: string; tag: string; usdt: string; category: string; account: string; block: number; blockHash?: string
    reserveUSDT: bigint; reserveTAG: bigint; totalLiquidity: bigint; minimumLiquidity: bigint; shares: bigint
    balanceUSDT: bigint; balanceTAG: bigint; allowanceUSDT: bigint; allowanceTAG: bigint; tagSupply: bigint; tagValue: bigint
}
export type LiquidityRequest = { mode?: 'funds' | 'single-property'; property?: string; action: 'add' | 'remove'; amount: string; source: 'usdt' | 'rothbit'; percent: string; pool: string; category: string }
export type PropertyLiquidityAmounts = { propertyAmount?: bigint; conversionFeeTAG?: bigint; mintedTAG?: bigint; residualTAG?: bigint; guard?: string }
export type LiquidityAmounts = PropertyLiquidityAmounts & { maxUSDT: bigint; maxTAG: bigint; amountUSDT: bigint; amountTAG: bigint; shares: bigint;
    minUSDT: bigint; minTAG: bigint; minLiquidity: bigint }
export type LiquidityQuote = LiquidityAmounts & LiquidityRequest & {
    identity: string; selection: string; account: string; tag: string; usdt: string; fee: bigint; maxFee: bigint
    expires: number; euro: Ratio; bootstrap: boolean; minimumLiquidity: bigint; existingTAG: bigint; existingUSDT: bigint; tagSupply: bigint; tagValue: bigint
}
export type LiquidityRecord = {
    mode?: 'funds' | 'single-property'; property?: string; propertyAmount?: string; conversionFeeTAG?: string; mintedTAG?: string
    residualTAG?: string; guard?: string; actualMintedTAG?: string; actualConversionFeeTAG?: string; actualResidualTAG?: string
    status: 'submitting' | 'pending' | 'uncertain' | 'confirmed' | 'failed'; action: 'add' | 'remove'
    pool: string; category: string; account: string; tag: string; usdt: string; shares: string
    minLiquidity: string; minUSDT: string; minTAG: string; maxUSDT: string; maxTAG: string
    fee: string; maxFee: string; hash?: string; transactionHash?: string; amountUSDT?: string; amountTAG?: string; actualShares?: string
}
export type LiquiditySession = {
    identity: string; selection: string; ready: boolean; visible?: boolean; request: LiquidityRequest; network: WalletNetwork; address: string
    configuration: RothbitWalletConfig; ethereum: ReturnType<typeof createWalletOperations>['ethereum']
}
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const uintMax = (1n << 256n) - 1n
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b
const minimum = (value: bigint) => value * 995n / 1000n


export async function readLiquiditySnapshot(network: WalletNetwork, account: string, category: string,
    configuration: RothbitWalletConfig, signal?: AbortSignal, fetcher = fetch, properties: PropertySnapshot[] = [], redemptionProperty?: string, propertyOperation: 'redeem' | 'deposit' = 'redeem'): Promise<LiquiditySnapshot> {

    const deployed = conversionPool(network, category, configuration)
    if (!isValidEthereumAddress(account)) throw new Error('Indirizzo wallet non valido')
    const endpoint = validateEndpoint(configuration.ethereum?.provider ?? '').href
    const abort = new AbortController(), cancel = () => abort.abort()
    signal?.addEventListener('abort', cancel, { once: true })
    if (signal?.aborted) cancel()
    const timer = setTimeout(cancel, 15000)
    let id = 0
    const rpc = async (method: string, params: unknown[]) => {
        const response = await fetcher(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }), signal: abort.signal, redirect: 'error' })
        const result = await response.json()
        if (!response.ok || result.error || result.result === undefined) throw new Error('Liquidità non aggiornata')
        return result.result
    }
    try {
        if (BigInt(await rpc('eth_chainId', [])) !== BigInt(ethereumChainId(network))) throw new Error('Rete Ethereum errata')
        const block = await rpc('eth_getBlockByNumber', ['latest', false])
        if (!/^0x[0-9a-f]+$/i.test(block?.number) || BigInt(block.number) < BigInt(deployed.linkedBlock) ||
            BigInt(block.number) > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Deployment non disponibile')
        const call = async (to: string, name: string, args: unknown[] = []) => {
            const data = await rpc('eth_call', [{ to, data: liquidityAbi.encodeFunctionData(name, args) }, block.number])
            return liquidityAbi.decodeFunctionResult(name, data)
        }
        const [tag, usdt, code, tagCode, tagPool, tagDecimals, usdtDecimals, reserves, total, locked, shares,
            balanceUSDT, balanceTAG, allowanceUSDT, allowanceTAG, tagSupply, tagValue, backingUSDT, backingTAG] = await Promise.all([
            call(deployed.pool, 'TAG'), call(deployed.pool, 'USDT'), call(deployed.pool, 'poolTAG'),
            call(deployed.tag, 'getTAG'), call(deployed.tag, 'pool'), call(deployed.tag, 'decimals'), call(deployed.usdt, 'decimals'),
            call(deployed.pool, 'getReserves'), call(deployed.pool, 'totalLiquidity'), call(deployed.pool, 'MINIMUM_LIQUIDITY'),
            call(deployed.pool, 'liquidity', [account]), call(deployed.usdt, 'balanceOf', [account]), call(deployed.tag, 'balanceOf', [account]),
            call(deployed.usdt, 'allowance', [account, deployed.pool]), call(deployed.tag, 'allowance', [account, deployed.pool]),
            call(deployed.tag, 'totalSupply'), call(deployed.tag, 'getValue'),
            call(deployed.usdt, 'balanceOf', [deployed.pool]), call(deployed.tag, 'balanceOf', [deployed.pool])
        ])
        if (!same(tag[0], deployed.tag) || !same(usdt[0], deployed.usdt) || !same(tagPool[0], deployed.pool) ||
            code[0] !== category || tagCode[0] !== category || Number(tagDecimals[0]) !== 6 || Number(usdtDecimals[0]) !== 6 ||
            reserves[0] > backingUSDT[0] || reserves[1] > backingTAG[0] || shares[0] > total[0] || locked[0] !== 1000n ||
            (total[0] > 0n && total[0] < locked[0])) throw new Error('Pool o token incompatibili con il deployment')
        // Scoperta e saldi seguono il primo blocco incluso; le letture della pool restano allineate.
        const related = properties.filter(item => item.tag === category)
        const aligned = await Promise.all(related.map(async property => {
            if (!isValidEthereumAddress(property.address)) throw new Error('Immobile non valido')
            const [balance, supply, value] = await Promise.all([
                call(property.address, 'balanceOf', [account]), call(property.address, 'totalSupply'), call(property.address, 'getValue')
            ])
            if (supply[0] <= 0n || value[0] <= 0n || balance[0] > supply[0] || property.decimals !== 6) throw new Error('Valutazione immobile non valida')
            return { ...property, balance: balance[0], supply: supply[0], value: value[0], block: Number(BigInt(block.number)) }
        }))
        let redemption: ConversionState | undefined
        if (redemptionProperty !== undefined) {
            if (!isValidEthereumAddress(redemptionProperty)) throw new Error('Inserisci un indirizzo Ethereum valido')
            const propertyCall = async (to: string, name: string, args: unknown[] = []) => {
                const data = await rpc('eth_call', [{ to, data: conversionAbi.encodeFunctionData(name, args) }, block.number])
                return conversionAbi.decodeFunctionResult(name, data)[0]
            }
            const [allowed, deposited] = await Promise.all([
                propertyCall(deployed.pool, 'allowedProperties', [redemptionProperty]),
                propertyCall(deployed.pool, 'depositedProperties', [redemptionProperty])
            ])
            if (!allowed || (propertyOperation === 'redeem' && deposited <= 0n)) throw new PropertyUnavailableError()
            const [propertyCategory, propertyPool, decimals, supply, value, poolPropertyBalance] = await Promise.all([
                propertyCall(redemptionProperty, 'getTAG'), propertyCall(redemptionProperty, 'pool'),
                propertyCall(redemptionProperty, 'decimals'), propertyCall(redemptionProperty, 'totalSupply'),
                propertyCall(redemptionProperty, 'getValue'), propertyCall(redemptionProperty, 'balanceOf', [deployed.pool])
            ])
            if (propertyCategory !== category || !same(propertyPool, deployed.pool) || Number(decimals) !== 6) throw new PropertyUnavailableError()
            redemption = { property: redemptionProperty, category, pool: deployed.pool, tag: tag[0], balance: balanceTAG[0],
                supply, value, tagSupply: tagSupply[0], tagValue: tagValue[0], deposited, allowance: allowanceTAG[0], poolPropertyBalance }
        }
        let deposit: ConversionState | undefined, guard: string | undefined
        if (propertyOperation === 'deposit') {
            if (!redemption) throw new PropertyUnavailableError()
            const deployedGuard = propertySwapGuard(network)
            if (BigInt(block.number) < BigInt(deployedGuard.deploymentBlock) ||
                keccak256(await rpc('eth_getCode', [deployedGuard.address, block.number])) !== deployedGuard.runtimeHash) throw new Error('Contratto di controllo non verificato')
            const [balance, allowance] = await Promise.all([
                call(redemption.property, 'balanceOf', [account]), call(redemption.property, 'allowance', [account, deployed.pool])
            ])
            deposit = { ...redemption, balance: balance[0], allowance: allowance[0] }
            redemption = undefined; guard = deployedGuard.address
        }
        return { ...(deposit ? { deposit, guard } : {}), ...(redemption ? { redemption } : {}), ...(related.length ? { properties: aligned } : {}), pool: deployed.pool, tag: tag[0], usdt: usdt[0], category, account, block: Number(BigInt(block.number)),
            ...(block.hash ? { blockHash: block.hash } : {}),
            reserveUSDT: reserves[0], reserveTAG: reserves[1], totalLiquidity: total[0], minimumLiquidity: locked[0], shares: shares[0],
            balanceUSDT: balanceUSDT[0], balanceTAG: balanceTAG[0], allowanceUSDT: allowanceUSDT[0], allowanceTAG: allowanceTAG[0],
            tagSupply: tagSupply[0], tagValue: tagValue[0] }
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel) }
}


export function liquidityPosition(state: LiquiditySnapshot, shares = state.shares) {
    if (shares < 0n || shares > state.totalLiquidity || (shares > 0n && state.totalLiquidity === 0n)) throw new Error('Quote liquidità non valide')
    return { usdt: state.totalLiquidity ? shares * state.reserveUSDT / state.totalLiquidity : 0n,
        tag: state.totalLiquidity ? shares * state.reserveTAG / state.totalLiquidity : 0n }
}
export function liquidityValue(state: LiquiditySnapshot, usdt: bigint, tag: bigint): Ratio {
    if (tag > 0n && (state.tagSupply <= 0n || state.tagValue <= 0n)) throw new Error('Valutazione TAG non disponibile')
    return add(ratio(usdt, 1000000n), tag ? ratio(tag * state.tagValue, state.tagSupply * 1000000n) : ratio(0n))
}
export function liquidityEuro(value: Ratio, price: Ratio): Ratio {
    return ratio(value.numerator * price.numerator, value.denominator * price.denominator)
}
function sqrt(value: bigint) {
    if (value < 2n) return value
    let result = value, next = (result + 1n) / 2n
    while (next < result) { result = next; next = (result + value / result) / 2n }
    return result
}


export function estimateLiquidity(state: LiquiditySnapshot, request: LiquidityRequest, price: Ratio): LiquidityAmounts {

    if (request.mode === 'single-property' && request.action === 'add') return estimatePropertyLiquidity(state, request, price)
    let maxUSDT = 0n, maxTAG = 0n, shares = 0n, amountUSDT = 0n, amountTAG = 0n
    if (request.action === 'remove') {
        if (!/^\d{1,3}(?:[.,]\d{1,2})?$/.test(request.percent)) throw new Error('Percentuale non valida')
        const [whole, fraction = ''] = request.percent.replace(',', '.').split('.')
        const bps = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
        if (bps <= 0n || bps > 10000n) throw new Error('Percentuale tra 0 e 100')
        shares = state.shares * bps / 10000n
        const position = liquidityPosition(state, shares)
        amountUSDT = position.usdt; amountTAG = position.tag
        if (shares <= 0n || minimum(amountUSDT) <= 0n || minimum(amountTAG) <= 0n) throw new Error('Liquidità insufficiente o importo troppo piccolo')
        return { maxUSDT, maxTAG, shares, amountUSDT, amountTAG, minUSDT: minimum(amountUSDT), minTAG: minimum(amountTAG), minLiquidity: 0n }
    }
    if (!/^\d{1,3}(?:\.\d{3})*$|^\d{1,8}$/.test(request.amount)) throw new Error('Inserisci un importo valido')
    const value = BigInt(request.amount.replace(/\./g, ''))
    if (value <= 0n || state.tagSupply <= 0n || state.tagValue <= 0n || price.numerator <= 0n || price.denominator <= 0n) throw new Error('Importo o valutazione non disponibile')
    if (request.source === 'usdt') {
        maxUSDT = value * 1000000n
        maxTAG = state.totalLiquidity === 0n ? maxUSDT * state.tagSupply / state.tagValue
            : state.reserveUSDT > 0n ? ceil(maxUSDT * state.reserveTAG, state.reserveUSDT) : 0n
    } else {
        maxTAG = value * 1000000n * price.denominator * state.tagSupply / (price.numerator * state.tagValue)
        maxUSDT = state.totalLiquidity === 0n ? ceil(maxTAG * state.tagValue, state.tagSupply)
            : state.reserveTAG > 0n ? ceil(maxTAG * state.reserveUSDT, state.reserveTAG) : 0n
    }
    return liquidityDepositAmounts(state, maxUSDT, maxTAG)
}


function liquidityDepositAmounts(state: LiquiditySnapshot, maxUSDT: bigint, maxTAG: bigint): LiquidityAmounts {

    let shares = 0n, amountUSDT = 0n, amountTAG = 0n
    if (maxUSDT <= 0n || maxTAG <= 0n || maxUSDT > uintMax || maxTAG > uintMax) throw new Error('Importo troppo piccolo o superiore ai limiti')
    if (state.totalLiquidity === 0n) {
        if (state.reserveUSDT !== 0n || maxUSDT * maxTAG > uintMax) throw new Error('Prima liquidità non disponibile per questi importi')
        shares = sqrt(maxUSDT * maxTAG) - state.minimumLiquidity
        amountUSDT = maxUSDT; amountTAG = maxTAG
    } else {
        if (state.reserveUSDT <= 0n || state.reserveTAG <= 0n) throw new Error('Riserve non disponibili')
        const usdtShares = maxUSDT * state.totalLiquidity / state.reserveUSDT
        const tagShares = maxTAG * state.totalLiquidity / state.reserveTAG
        shares = usdtShares < tagShares ? usdtShares : tagShares
        amountUSDT = ceil(shares * state.reserveUSDT, state.totalLiquidity)
        amountTAG = ceil(shares * state.reserveTAG, state.totalLiquidity)
    }
    if (shares <= 0n || shares > uintMax - state.totalLiquidity || minimum(shares) <= 0n ||
        state.reserveUSDT > uintMax - amountUSDT || state.reserveTAG > uintMax - amountTAG) throw new Error('Importo troppo piccolo o superiore ai limiti')
    if (state.balanceTAG < maxTAG || state.balanceUSDT < maxUSDT) throw new Error('Saldo USDT o TAG insufficiente')
    return { maxUSDT, maxTAG, shares, amountUSDT, amountTAG, minUSDT: 0n, minTAG: 0n, minLiquidity: minimum(shares) }
}


// La conversione e il deposito usano le stesse riserve; i TAG già nel wallet restano esclusi.
export function propertyLiquidityState(state: LiquiditySnapshot, propertyAmount: bigint) {

    const property = state.deposit
    if (!property || !isValidEthereumAddress(state.guard ?? '') || property.category !== state.category ||
        !same(property.pool, state.pool) || !same(property.tag, state.tag) || property.tagSupply !== state.tagSupply ||
        property.tagValue !== state.tagValue) throw new Error('Immobile o contratto di controllo non verificato')
    const conversion = estimatePropertyDeposit(property, propertyAmount, ratio(1n))
    if ([state.reserveTAG + conversion.feeTAG, state.tagSupply + conversion.tagAmount, conversion.newValue].some(value => value > uintMax)) throw new Error('Importo superiore ai limiti della pool')
    return { conversion, after: { ...state, reserveTAG: state.reserveTAG + conversion.feeTAG,
        tagSupply: state.tagSupply + conversion.tagAmount, tagValue: conversion.newValue, balanceTAG: minimum(conversion.netTAG) } }
}


export function estimatePropertyLiquidity(state: LiquiditySnapshot, request: LiquidityRequest, price: Ratio): LiquidityAmounts {

    if (request.action !== 'add' || request.mode !== 'single-property' || !same(request.property ?? '', state.deposit?.property ?? '') ||
        !state.deposit) throw new Error('Seleziona un immobile compatibile')
    if (!/^\d{1,3}(?:\.\d{3})*$|^\d{1,8}$/.test(request.amount)) throw new Error('Inserisci un importo valido')
    const value = BigInt(request.amount.replace(/\./g, ''))
    if (value <= 0n || price.numerator <= 0n || price.denominator <= 0n) throw new Error('Importo non valido')
    const required = (after: LiquiditySnapshot, usdt: bigint) => after.totalLiquidity === 0n
        ? usdt * after.tagSupply / after.tagValue
        : after.reserveUSDT > 0n ? ceil(usdt * after.reserveTAG, after.reserveUSDT) : 0n
    let propertyAmount: bigint
    if (request.source === 'rothbit') {
        propertyAmount = value * 1000000n * price.denominator * state.deposit.supply / (price.numerator * state.deposit.value)
    } else {
        const usdt = value * 1000000n
        const property = state.deposit
        if (property.balance <= 0n) throw new Error('Saldo Property insufficiente per il deposito')
        propertyLiquidityState(state, property.balance)
        const collateral = (amount: bigint) => amount * property.value / property.supply
        const gross = (amount: bigint) => state.tagSupply === 0n ? collateral(amount) : collateral(amount) * state.tagSupply / state.tagValue
        // I salti della fee possono rendere non monotono il confronto finale. Esplora prima
        // gli intervalli inferiori, escludendoli solo con un limite valido per tutto l'intervallo.
        const intervals: [bigint, bigint][] = [[1n, property.balance]]
        let found: bigint | undefined, checks = 0
        while (intervals.length) {
            if (++checks > 4096) throw new Error('Precisione del preventivo non disponibile per questi importi')
            const [low, high] = intervals.pop()!
            const issued = gross(high)
            const available = minimum(issued - (state.tagSupply === 0n ? 0n : issued * 2n / 1000n))
            let lowerRequired: bigint
            if (state.totalLiquidity > 0n) {
                if (state.reserveUSDT <= 0n || state.reserveTAG <= 0n) throw new Error('Riserve non disponibili')
                lowerRequired = ceil(usdt * (state.reserveTAG + (state.tagSupply === 0n ? 0n : gross(low) * 2n / 1000n)), state.reserveUSDT)
            } else {
                // NAV dopo la conversione: il carry del collaterale vale al massimo una unità.
                const value = collateral(low)
                const numerator = state.tagSupply === 0n ? value : state.tagSupply * (state.tagValue + value) - state.tagValue
                const denominator = state.tagSupply === 0n ? value + 1n : state.tagValue * (state.tagValue + value + 1n)
                lowerRequired = numerator > 0n ? usdt * numerator / denominator : 0n
            }
            if (available <= 0n || available < lowerRequired) continue
            if (low === high) {
                const { after } = propertyLiquidityState(state, low)
                const tag = required(after, usdt)
                if (tag > 0n && after.balanceTAG >= tag) { found = low; break }
                continue
            }
            const middle = (low + high) / 2n
            intervals.push([middle + 1n, high], [low, middle])
        }
        if (found === undefined) throw new Error('Saldo Property insufficiente per il deposito')
        propertyAmount = found
    }
    const { conversion, after } = propertyLiquidityState(state, propertyAmount)
    const maxTAG = request.source === 'usdt' ? required(after, value * 1000000n) : after.balanceTAG
    const maxUSDT = request.source === 'usdt' ? value * 1000000n : after.totalLiquidity === 0n
        ? ceil(maxTAG * after.tagValue, after.tagSupply) : after.reserveTAG > 0n ? ceil(maxTAG * after.reserveUSDT, after.reserveTAG) : 0n
    const amounts = liquidityDepositAmounts(after, maxUSDT, maxTAG)
    return { ...amounts, propertyAmount, conversionFeeTAG: conversion.feeTAG,
        mintedTAG: conversion.netTAG, guard: state.guard,
        residualTAG: conversion.netTAG - amounts.amountTAG }
}


export function liquidityCalls(state: LiquiditySnapshot, quote: LiquidityAmounts & { action: 'add' | 'remove'; mode?: 'funds' | 'single-property'; property?: string }) {

    if (quote.action === 'remove') return [{ to: state.pool, value: 0n,
        data: liquidityAbi.encodeFunctionData('removeLiquidity', [quote.shares, quote.minUSDT, quote.minTAG]) }]
    const calls: { to: string; value: bigint; data: string }[] = []
    if (quote.mode === 'single-property') {
        if (!state.deposit || !quote.propertyAmount || !quote.guard || !same(quote.property ?? '', state.deposit.property) ||
            !same(quote.guard, state.guard ?? '')) throw new Error('Preventivo immobile incompleto')
        calls.push({ to: quote.guard, value: 0n, data: propertySwapGuardAbi.encodeFunctionData('checkpoint', [state.tag]) })
        if (state.deposit.allowance < quote.propertyAmount) {
            if (state.deposit.allowance > 0n) calls.push({ to: state.deposit.property, value: 0n, data: conversionAbi.encodeFunctionData('approve', [state.pool, 0n]) })
            calls.push({ to: state.deposit.property, value: 0n, data: conversionAbi.encodeFunctionData('approve', [state.pool, quote.propertyAmount]) })
        }
        calls.push({ to: state.pool, value: 0n, data: conversionAbi.encodeFunctionData('propertyToTAG', [state.deposit.property, quote.propertyAmount]) })
        calls.push({ to: quote.guard, value: 0n, data: propertySwapGuardAbi.encodeFunctionData('requireIncrease', [state.tag, quote.maxTAG]) })
    }
    for (const [token, allowance, amount] of [[state.usdt, state.allowanceUSDT, quote.maxUSDT], [state.tag, state.allowanceTAG, quote.maxTAG]] as const) {
        if (allowance >= amount) continue
        if (allowance > 0n) calls.push({ to: token, value: 0n, data: liquidityAbi.encodeFunctionData('approve', [state.pool, 0n]) })
        calls.push({ to: token, value: 0n, data: liquidityAbi.encodeFunctionData('approve', [state.pool, amount]) })
    }
    calls.push({ to: state.pool, value: 0n, data: liquidityAbi.encodeFunctionData('addLiquidity', [quote.maxUSDT, quote.maxTAG, quote.minLiquidity]) })
    return calls
}


// Anche il controller controlla la selezione: una vecchia callback UI non può firmare un altro fondo.
export function createLiquidity({ session, journal, readState = (s: LiquiditySession) => readLiquiditySnapshot(s.network, s.address, s.request.category, s.configuration, undefined, fetch, [],
        s.request.mode === 'single-property' && s.request.action === 'add' ? s.request.property : undefined,
        s.request.mode === 'single-property' && s.request.action === 'add' ? 'deposit' : 'redeem'),
    readPrice, verifyToken, confirmation = readConversionConfirmation, now = Date.now }: {
    session(): LiquiditySession; journal: SubmissionJournal; readState?(session: LiquiditySession): Promise<LiquiditySnapshot>
    readPrice(): Promise<Ratio>; verifyToken(): Promise<{ address: string; decimals: number }>
    confirmation?(session: Parameters<typeof readConversionConfirmation>[0], hash: string): Promise<string | null>; now?(): number
}) {
    let approval: { quote: LiquidityQuote; calls: ReturnType<typeof liquidityCalls>; version: number } | undefined
    let running = false, version = 0
    const key = (identity: string) => 'liquidity:v1:' + identity
    const saved = (identity = session().identity): LiquidityRecord | null => {
        const raw = journal.get(key(identity))
        if (!raw) return null
        const record = JSON.parse(raw) as LiquidityRecord
        if (!record || !['submitting', 'pending', 'uncertain', 'confirmed', 'failed'].includes(record.status) ||
            !['add', 'remove'].includes(record.action) || ![record.pool, record.tag, record.usdt, record.account].every(isValidEthereumAddress) ||
            typeof record.category !== 'string' || !record.category ||
            !['shares', 'minLiquidity', 'minUSDT', 'minTAG', 'maxUSDT', 'maxTAG', 'fee', 'maxFee'].every(name =>
                typeof record[name as keyof LiquidityRecord] === 'string' && /^\d+$/.test(record[name as keyof LiquidityRecord]!)) ||
            [record.hash, record.transactionHash].some(hash => hash !== undefined && !/^0x[0-9a-fA-F]{64}$/.test(hash)) ||
            [record.amountUSDT, record.amountTAG, record.actualShares].some(amount => amount !== undefined && !/^\d+$/.test(amount)) ||
            (record.mode !== undefined && !['funds', 'single-property'].includes(record.mode)) ||
            (record.mode === 'single-property' && (record.action !== 'add' || ![record.property, record.guard].every(value => isValidEthereumAddress(value ?? '')) ||
                ![record.propertyAmount, record.conversionFeeTAG, record.mintedTAG, record.residualTAG].every(value => typeof value === 'string' && /^\d+$/.test(value)) ||
                BigInt(record.propertyAmount!) <= 0n || BigInt(record.mintedTAG!) < BigInt(record.maxTAG) ||
                BigInt(record.residualTAG!) > BigInt(record.mintedTAG!) ||
                (record.status === 'confirmed' && (![record.actualMintedTAG, record.actualConversionFeeTAG, record.actualResidualTAG].every(value => typeof value === 'string' && /^\d+$/.test(value)) ||
                    BigInt(record.actualMintedTAG!) < BigInt(record.amountTAG ?? '0') || BigInt(record.actualResidualTAG!) !== BigInt(record.actualMintedTAG!) - BigInt(record.amountTAG ?? '0'))))) ||
            (record.status === 'confirmed' && (!record.hash || !record.transactionHash ||
                [record.amountUSDT, record.amountTAG, record.actualShares].some(amount => amount === undefined || BigInt(amount) <= 0n)))) {
            throw new Error('Stato liquidità salvato non leggibile')
        }
        return record
    }
    const write = (identity: string, record: LiquidityRecord) => journal.set(key(identity), JSON.stringify(record))
    const assertCurrent = (initial: LiquiditySession, selection = true) => {
        const current = session()
        if (!current.ready || current.identity !== initial.identity || (selection && (current.visible === false || current.selection !== initial.selection))) throw new Error('Operazione annullata: wallet, rete o selezione cambiati')
    }
    const verified = async (initial: LiquiditySession) => {
        if (!same(await initial.ethereum.getAddress(), initial.address)) throw new Error('Indirizzo wallet cambiato')
        const [state, token] = await Promise.all([readState(initial), verifyToken()])
        assertCurrent(initial)
        const deployed = conversionPool(initial.network, initial.request.category, initial.configuration)
        if (!same(initial.request.pool, deployed.pool) || !same(state.pool, deployed.pool) || !same(state.tag, deployed.tag) ||
            !same(state.usdt, deployed.usdt) || !same(state.account, initial.address) || state.category !== initial.request.category ||
            token.decimals !== 6 || !same(token.address, state.usdt)) throw new Error('Pool o token USDT non verificato')
        if (initial.request.mode === 'single-property' && initial.request.action === 'add' &&
            (!same(state.guard ?? '', propertySwapGuard(initial.network).address) || !state.deposit ||
                !same(state.deposit.property, initial.request.property ?? ''))) throw new Error('Immobile o contratto di controllo non verificato')
        return state
    }
    return {
        saved,
        invalidate() { version++; approval = undefined },
        reset() {
            const record = saved()
            if (running || record && !['confirmed', 'failed'].includes(record.status)) throw new Error('Operazione ancora in verifica')
            journal.set(key(session().identity), ''); version++; approval = undefined
        },
        async prepare() {
            const initial = session(), generation = ++version
            approval = undefined
            assertCurrent(initial)
            if (saved()) throw new Error('Controlla prima l’ultima operazione')
            const [state, price] = await Promise.all([verified(initial), readPrice()])
            const amounts = estimateLiquidity(state, initial.request, price)
            const calls = liquidityCalls(state, { ...initial.request, ...amounts })
            const fee = (await initial.ethereum.quoteSendTransaction(calls)).fee
            assertCurrent(initial)
            if (generation !== version) throw new Error('Preventivo annullato')
            if (typeof fee !== 'bigint' || fee < 0n) throw new Error('Commissione USDT non valida')
            if (state.balanceUSDT < amounts.maxUSDT + fee) throw new Error('Saldo USDT insufficiente per importo e commissioni')
            const quote: LiquidityQuote = Object.freeze({ ...initial.request, ...amounts, identity: initial.identity, selection: initial.selection,
                account: initial.address, tag: state.tag, usdt: state.usdt, fee, maxFee: fee, expires: now() + 60000,
                euro: liquidityEuro(liquidityValue(amounts.propertyAmount ? propertyLiquidityState(state, amounts.propertyAmount).after : state, amounts.amountUSDT, amounts.amountTAG), price),
                bootstrap: state.totalLiquidity === 0n, minimumLiquidity: state.minimumLiquidity, existingTAG: state.reserveTAG, existingUSDT: state.reserveUSDT,
                tagSupply: state.tagSupply, tagValue: state.tagValue })
            approval = { quote, calls, version: generation }
            return quote
        },
        async submit(quote: LiquidityQuote) {
            if (running) throw new Error('Operazione già in corso')
            running = true
            const initial = session(), approved = approval
            let record: LiquidityRecord | undefined
            try {
                assertCurrent(initial)
                if (saved() || !approved || approved.quote !== quote || approved.version !== version || quote.identity !== initial.identity ||
                    quote.selection !== initial.selection || quote.expires <= now()) throw new Error('Aggiorna il preventivo prima di confermare')
                const state = await verified(initial)
                if (quote.action === 'add' && quote.mode === 'single-property') {
                    const { conversion, after } = propertyLiquidityState(state, quote.propertyAmount!)
                    if (quote.bootstrap !== (state.totalLiquidity === 0n) || conversion.netTAG < quote.maxTAG ||
                        conversion.feeTAG !== quote.conversionFeeTAG) throw new Error('Conversione cambiata: aggiorna il preventivo')
                    const amounts = liquidityDepositAmounts(after, quote.maxUSDT, quote.maxTAG)
                    if (amounts.shares < quote.minLiquidity) throw new Error('Liquidità cambiata: aggiorna il preventivo')
                } else if (quote.action === 'add') {
                    if (quote.bootstrap !== (state.totalLiquidity === 0n) || (quote.bootstrap && (state.tagSupply !== quote.tagSupply || state.tagValue !== quote.tagValue))) throw new Error('Pool cambiata: aggiorna il preventivo')
                    const shares = state.totalLiquidity === 0n ? sqrt(quote.maxUSDT * quote.maxTAG) - state.minimumLiquidity
                        : state.reserveUSDT > 0n && state.reserveTAG > 0n ? [quote.maxUSDT * state.totalLiquidity / state.reserveUSDT,
                            quote.maxTAG * state.totalLiquidity / state.reserveTAG].reduce((a, b) => a < b ? a : b) : 0n
                    if (shares < quote.minLiquidity || state.balanceTAG < quote.maxTAG) throw new Error('Saldo o liquidità cambiati: aggiorna il preventivo')
                } else {
                    const result = liquidityPosition(state, quote.shares)
                    if (state.shares < quote.shares || result.usdt < quote.minUSDT || result.tag < quote.minTAG) throw new Error('Posizione cambiata: aggiorna il preventivo')
                }
                const calls = liquidityCalls(state, quote)
                if (JSON.stringify(calls, (_, value) => typeof value === 'bigint' ? value.toString() : value) !==
                    JSON.stringify(approved.calls, (_, value) => typeof value === 'bigint' ? value.toString() : value)) throw new Error('Approvazioni cambiate: aggiorna il preventivo')
                const fresh = await initial.ethereum.quoteSendTransaction(calls)
                const balance = await initial.ethereum.getTokenBalance(quote.usdt)
                assertCurrent(initial)
                if (balance < quote.maxUSDT + quote.maxFee) throw new Error('Saldo USDT insufficiente per importo e commissioni')
                if (typeof fresh.fee !== 'bigint' || fresh.fee < 0n || fresh.fee > quote.maxFee || now() >= quote.expires || approved.version !== version) throw new Error('Preventivo scaduto o commissione aumentata')
                record = { status: 'submitting', action: quote.action, pool: quote.pool, category: quote.category, account: quote.account,
                    tag: quote.tag, usdt: quote.usdt, shares: quote.shares.toString(), minLiquidity: quote.minLiquidity.toString(),
                    minUSDT: quote.minUSDT.toString(), minTAG: quote.minTAG.toString(), maxUSDT: quote.maxUSDT.toString(), maxTAG: quote.maxTAG.toString(),
                    fee: quote.fee.toString(), maxFee: quote.maxFee.toString(),
                    ...(quote.mode === 'single-property' ? { mode: quote.mode, property: quote.property, guard: quote.guard,
                        propertyAmount: quote.propertyAmount!.toString(), conversionFeeTAG: quote.conversionFeeTAG!.toString(),
                        mintedTAG: quote.mintedTAG!.toString(), residualTAG: quote.residualTAG!.toString() } : {}) }
                write(initial.identity, record)
                let preflight = false
                try {
                    const result = await initial.ethereum.sendTransaction(calls, quote.maxFee, () => {
                        try {
                            assertCurrent(initial)
                            if (quote.expires <= now() || approved.version !== version) throw new Error('Preventivo scaduto o annullato')
                        } catch (cause) { preflight = true; throw cause }
                    })
                    if (!/^0x[0-9a-fA-F]{64}$/.test(result.hash)) throw new Error('Hash UserOperation non disponibile')
                    record = { ...record, status: 'pending', hash: result.hash, fee: result.fee.toString() }
                    write(initial.identity, record)
                } catch (cause) {
                    write(initial.identity, { ...record, status: preflight || isEthereumFeeRejected(cause) ||
                        (cause instanceof Error && cause.message === 'Smart account con operazione in verifica: non ripetere l’invio') ? 'failed' : 'uncertain' })
                    throw cause
                }
                return record
            } finally { running = false; approval = undefined }
        },
        async refresh() {
            const initial = session(), record = saved()
            if (!record?.hash || ['confirmed', 'failed'].includes(record.status)) return record
            assertCurrent(initial, false)
            const result = await initial.ethereum.getTransaction(record.hash)
            if (result.hash !== record.hash) throw new Error('Hash UserOperation non corrispondente')
            const settled = ['confirmed', 'final'].includes(result.finality)
            let status: LiquidityRecord['status'] = result.finality === 'dropped' || settled && result.success === false ? 'failed' : 'pending'
            let actual: { amountUSDT: string; amountTAG: string; actualShares: string; actualMintedTAG?: string; actualConversionFeeTAG?: string; actualResidualTAG?: string } | undefined
            if (settled && result.success === true && result.transactionHash && await confirmation({ ...initial,
                property: '', category: record.category, amount: '', supported: true }, result.transactionHash)) {
                const receipt = (result.userOperationReceipt ?? result.receipt) as { logs?: { address: string; topics: string[]; data: string }[] } | undefined
                let minted: bigint | undefined, conversionFee: bigint | undefined, checked = false
                for (const log of receipt?.logs ?? []) {
                    if (record.mode === 'single-property') {
                        if (same(log.address, record.pool) && minted === undefined) {
                            try {
                                const event = conversionAbi.parseLog(log)
                                if (event?.name === 'PropertyConvertedToTAG' && same(event.args.user, record.account) &&
                                    same(event.args.property, record.property!) && event.args.propertyAmount === BigInt(record.propertyAmount!) &&
                                    event.args.feeTAG === BigInt(record.conversionFeeTAG!) &&
                                    (event.args.feeTAG === event.args.tagAmount * 2n / 1000n || event.args.feeTAG === 0n) &&
                                    event.args.tagAmount - event.args.feeTAG >= BigInt(record.maxTAG)) {
                                    minted = BigInt(event.args.tagAmount) - BigInt(event.args.feeTAG); conversionFee = BigInt(event.args.feeTAG)
                                }
                            } catch { /* La conversione deve corrispondere alla Property approvata. */ }
                            continue
                        }
                        if (same(log.address, record.guard!) && minted !== undefined) {
                            try {
                                const event = propertySwapGuardAbi.parseLog(log)
                                checked = event?.name === 'BalanceIncreaseChecked' && same(event.args.account, record.account) &&
                                    same(event.args.token, record.tag) && event.args.minimumIncrease === BigInt(record.maxTAG) &&
                                    BigInt(event.args.afterBalance) - BigInt(event.args.beforeBalance) === minted
                            } catch { /* Il controllo deve seguire la conversione. */ }
                            continue
                        }
                        if (!checked) continue
                    }
                    if (!same(log.address, record.pool)) continue
                    try {
                        const event = liquidityAbi.parseLog(log)
                        if (event?.name !== (record.action === 'add' ? 'LiquidityAdded' : 'LiquidityRemoved') || !same(event.args.user, record.account)) continue
                        const { amountUSDT, amountTAG, liquidityAmount } = event.args
                        if (record.action === 'add' ? liquidityAmount < BigInt(record.minLiquidity) || amountUSDT > BigInt(record.maxUSDT) || amountTAG > BigInt(record.maxTAG)
                            : liquidityAmount !== BigInt(record.shares) || amountUSDT < BigInt(record.minUSDT) || amountTAG < BigInt(record.minTAG)) continue
                        if (amountUSDT <= 0n || amountTAG <= 0n || liquidityAmount <= 0n) continue
                        actual = { amountUSDT: amountUSDT.toString(), amountTAG: amountTAG.toString(), actualShares: liquidityAmount.toString() }
                        if (record.mode === 'single-property') Object.assign(actual, { actualMintedTAG: minted!.toString(),
                            actualConversionFeeTAG: conversionFee!.toString(), actualResidualTAG: (minted! - amountTAG).toString() })
                        status = 'confirmed'; break
                    } catch { /* Gli altri eventi non attestano questa operazione. */ }
                }
            }
            assertCurrent(initial, false)
            const updated = { ...record, ...actual, status, transactionHash: result.transactionHash }
            write(initial.identity, updated)
            return updated
        }
    }
}
