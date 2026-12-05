import { propertySwapGuard, propertySwapGuardAbi } from './propertySwapGuard'
import { fetchSummaryMarket } from './summaryMarket'
import type { PropertySwapGuardDeployment } from './propertySwapGuardDeployment'
import { formatSellAmount } from '../frontend/sellAmount'
import { Interface } from 'ethers'
import { ratio, type Ratio } from '../frontend/walletSummary'
import { parseSellAmount } from '../frontend/sellAmount'
import { isValidEthereumAddress } from '../frontend/ethereumAddress'
import { conversionPool, readConversionConfirmation, conversionAbi, estimateTAGRedemption, estimatePropertyConversion, estimatePropertyDeposit } from './propertyConversion'
import { readLiquiditySnapshot, type LiquiditySnapshot } from './liquidity'
import { isEthereumFeeRejected, type SubmissionJournal } from './ethereumSubmission'
import type { LiquiditySession } from './liquidity'


export const fundSwapAbi = new Interface([
    'function approve(address,uint256) returns(bool)', 'function swap(uint256,bool,uint256)',
    'event Swapped(address indexed user,bool indexed isUSDT,uint256 amountIn,uint256 amountOut)'
])
export type FundSwapDirection = 'usdt-to-tag' | 'tag-to-usdt' | 'usdt-to-property' | 'property-to-usdt'
export type FundSwapRequest = { direction: FundSwapDirection; amount: string; category: string; pool: string; tag?: string; property?: string }
export type FundSwapSession = Omit<LiquiditySession, 'request'> & { request: FundSwapRequest }
export type FundSwapMetrics = { priceImpact: Ratio; deltaBefore: Ratio | null; deltaAfter: Ratio | null }
export type FundSwapQuote = FundSwapRequest & {
    amountEuroCents?: bigint; mintedTAG?: bigint; conversionFeeTAG?: bigint; guard?: string
    tagAmount?: bigint; swapAmountOut?: bigint; propertyUnitUsd?: Ratio
    metrics: FundSwapMetrics
    identity: string; selection: string; account: string; tag: string; usdt: string
    amountIn: bigint; amountOut: bigint; minAmountOut: bigint; fee: bigint; maxFee: bigint; expires: number
}
export type FundSwapRecord = {
    status: 'submitting' | 'pending' | 'uncertain' | 'confirmed' | 'failed'
    direction: FundSwapDirection; pool: string; tag: string; usdt: string; category: string; account: string
    amountIn: string; amountOut: string; minAmountOut: string; fee: string; maxFee: string; expires: number
    amountEuroCents?: string; mintedTAG?: string; conversionFeeTAG?: string; guard?: string
    property?: string; tagAmount?: string; swapAmountOut?: string; receivedTAG?: string; propertyUnitUsd?: { numerator: string; denominator: string }
    hash?: string; transactionHash?: string; received?: string; confirmedBlockHash?: string
}
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const uintMax = (1n << 256n) - 1n


// Replica le operazioni uint256 e gli arrotondamenti del contratto distribuito.
export type FundSwapEstimate = { amountIn: bigint; amountOut: bigint; minAmountOut: bigint; metrics: FundSwapMetrics;
    tagAmount?: bigint; swapAmountOut?: bigint; propertyUnitUsd?: Ratio; amountEuroCents?: bigint; mintedTAG?: bigint; conversionFeeTAG?: bigint; guard?: string }


export function estimateFundSwap(state: LiquiditySnapshot, request: FundSwapRequest, fixedTAG?: bigint,
    sale?: { euroPerUsd?: Ratio; propertyAmount?: bigint }): FundSwapEstimate {

    if (request.direction === 'property-to-usdt') {
        const property = state.deposit, cents = parseSellAmount(request.amount, 2)
        if (!property || !cents || !request.property || !same(property.property, request.property) || property.category !== state.category ||
            !same(property.pool, state.pool) || !same(property.tag, state.tag) || property.tagSupply !== state.tagSupply ||
            property.tagValue !== state.tagValue || !isValidEthereumAddress(state.guard ?? '')) throw new Error('Immobile o contratto di controllo non verificato')
        if (!sale?.propertyAmount && !sale?.euroPerUsd) throw new Error('Cambio EUR non disponibile')
        const conversion = sale?.propertyAmount !== undefined ? estimatePropertyDeposit(property, sale.propertyAmount, ratio(1n))
            : estimatePropertyConversion(property, request.amount, sale!.euroPerUsd!)
        const tagAmount = fixedTAG ?? conversion.netTAG * 995n / 1000n
        if (tagAmount <= 0n || conversion.netTAG < tagAmount) throw new Error('Valutazione cambiata: TAG emessi inferiori al minimo approvato')
        if ([state.reserveTAG + conversion.feeTAG, state.tagSupply + conversion.tagAmount, conversion.newValue].some(value => value > uintMax)) throw new Error('Importo superiore ai limiti della pool')
        const afterDeposit = { ...state, reserveTAG: state.reserveTAG + conversion.feeTAG, tagSupply: state.tagSupply + conversion.tagAmount,
            tagValue: conversion.newValue, balanceTAG: tagAmount }
        const swap = estimateFundSwap(afterDeposit, { ...request, direction: 'tag-to-usdt', amount: formatSellAmount(tagAmount.toString(), 6) })
        swap.metrics.deltaBefore = state.reserveTAG > 0n && state.tagValue > 0n
            ? ratio((state.reserveUSDT * state.tagSupply - state.reserveTAG * state.tagValue) * 100n, state.reserveTAG * state.tagValue) : null
        return { ...swap, amountIn: conversion.propertyAmount, amountEuroCents: BigInt(cents), tagAmount, mintedTAG: conversion.netTAG,
            conversionFeeTAG: conversion.feeTAG, guard: state.guard, propertyUnitUsd: ratio(property.value, property.supply) }
    }

    const parsed = parseSellAmount(request.amount, 6)
    if (!parsed || !['usdt-to-tag', 'tag-to-usdt', 'usdt-to-property'].includes(request.direction)) throw new Error('Inserisci un importo valido con massimo 6 decimali')
    const amountIn = BigInt(parsed), buying = request.direction !== 'tag-to-usdt'
    const reserveIn = buying ? state.reserveUSDT : state.reserveTAG
    const reserveOut = buying ? state.reserveTAG : state.reserveUSDT
    if (reserveIn <= 0n || reserveOut <= 0n) throw new Error('Liquidità del fondo insufficiente')
    const weighted = amountIn * 995n, numerator = weighted * reserveOut, denominator = reserveIn * 1000n + weighted
    if ([weighted, numerator, denominator, reserveIn + amountIn, reserveOut].some(value => value > uintMax)) throw new Error('Importo superiore ai limiti della pool')
    const amountOut = numerator / denominator, minAmountOut = amountOut * 995n / 1000n
    if (amountOut <= 0n || minAmountOut <= 0n || amountOut >= reserveOut) throw new Error('Importo troppo piccolo o liquidità insufficiente')
    if (amountIn > (buying ? state.balanceUSDT : state.balanceTAG)) throw new Error('Saldo token insufficiente')
    if (request.direction === 'usdt-to-property') {
        const property = state.redemption
        if (!property || !request.property || !same(property.property, request.property) || property.category !== state.category ||
            !same(property.pool, state.pool) || !same(property.tag, state.tag) || property.tagSupply !== state.tagSupply ||
            property.tagValue !== state.tagValue) throw new Error('Immobile non disponibile nel fondo selezionato')
        const tagAmount = fixedTAG ?? minAmountOut
        if (amountOut < tagAmount || tagAmount <= 0n) throw new Error('Riserve cambiate oltre la tolleranza: aggiorna il preventivo')
        const redemption = estimateTAGRedemption({ ...property, balance: tagAmount }, tagAmount, ratio(1n))
        const propertyMinimum = redemption.propertyAmount * 995n / 1000n
        if (propertyMinimum <= 0n || state.reserveTAG - amountOut + redemption.feeTAG > uintMax) throw new Error('Importo troppo piccolo o superiore ai limiti')
        const metrics = fundSwapMetrics(state, 'usdt-to-tag', amountIn, amountOut)
        const nextTAG = state.reserveTAG - amountOut + redemption.feeTAG, nextSupply = state.tagSupply - redemption.netTAG
        metrics.deltaAfter = nextTAG > 0n && redemption.newValue > 0n
            ? ratio(((state.reserveUSDT + amountIn) * nextSupply - nextTAG * redemption.newValue) * 100n, nextTAG * redemption.newValue) : null
        return { amountIn, amountOut: redemption.propertyAmount, minAmountOut: propertyMinimum, metrics,
            tagAmount, swapAmountOut: amountOut, propertyUnitUsd: ratio(property.value, property.supply) }
    }
    return { amountIn, amountOut, minAmountOut, metrics: fundSwapMetrics(state, request.direction, amountIn, amountOut) }
}


// Price impact: scostamento dell'uscita rispetto al prezzo spot iniziale, fee pool inclusa.
// Delta: (prezzo USDT/TAG della pool / valore intrinseco per TAG - 1) × 100.
export function fundSwapMetrics(state: LiquiditySnapshot, direction: FundSwapDirection, amountIn: bigint, amountOut: bigint): FundSwapMetrics {

    const buying = direction === 'usdt-to-tag' || direction === 'usdt-to-property'
    const reserveIn = buying ? state.reserveUSDT : state.reserveTAG
    const reserveOut = buying ? state.reserveTAG : state.reserveUSDT
    const spotOutput = amountIn * reserveOut
    const priceImpact = ratio((spotOutput - amountOut * reserveIn) * 100n, spotOutput)
    const nextUSDT = buying ? state.reserveUSDT + amountIn : state.reserveUSDT - amountOut
    const nextTAG = buying ? state.reserveTAG - amountOut : state.reserveTAG + amountIn
    const delta = (usdt: bigint, tag: bigint) => state.tagSupply > 0n && state.tagValue > 0n && tag > 0n
        ? ratio((usdt * state.tagSupply - tag * state.tagValue) * 100n, tag * state.tagValue) : null
    return { priceImpact, deltaBefore: delta(state.reserveUSDT, state.reserveTAG), deltaAfter: delta(nextUSDT, nextTAG) }
}


export function fundSwapCalls(state: LiquiditySnapshot, quote: { direction: FundSwapDirection; amountIn: bigint; minAmountOut: bigint; tagAmount?: bigint; property?: string; guard?: string }) {

    if (quote.direction === 'property-to-usdt') {
        if (!quote.property || !quote.tagAmount || !quote.guard || !state.deposit) throw new Error('Preventivo vendita immobile incompleto')
        const calls: { to: string; value: bigint; data: string }[] = [
            { to: quote.guard, value: 0n, data: propertySwapGuardAbi.encodeFunctionData('checkpoint', [state.tag]) }
        ]
        if (state.deposit.allowance < quote.amountIn) {
            if (state.deposit.allowance > 0n) calls.push({ to: quote.property, value: 0n, data: conversionAbi.encodeFunctionData('approve', [state.pool, 0n]) })
            calls.push({ to: quote.property, value: 0n, data: conversionAbi.encodeFunctionData('approve', [state.pool, quote.amountIn]) })
        }
        calls.push({ to: state.pool, value: 0n, data: conversionAbi.encodeFunctionData('propertyToTAG', [quote.property, quote.amountIn]) })
        calls.push({ to: quote.guard, value: 0n, data: propertySwapGuardAbi.encodeFunctionData('requireIncrease', [state.tag, quote.tagAmount]) })
        if (state.allowanceTAG < quote.tagAmount) {
            if (state.allowanceTAG > 0n) calls.push({ to: state.tag, value: 0n, data: fundSwapAbi.encodeFunctionData('approve', [state.pool, 0n]) })
            calls.push({ to: state.tag, value: 0n, data: fundSwapAbi.encodeFunctionData('approve', [state.pool, quote.tagAmount]) })
        }
        calls.push({ to: state.pool, value: 0n, data: fundSwapAbi.encodeFunctionData('swap', [quote.tagAmount, false, quote.minAmountOut]) })
        return calls
    }
    const buying = quote.direction !== 'tag-to-usdt' 
    const token = buying ? state.usdt : state.tag, allowance = buying ? state.allowanceUSDT : state.allowanceTAG
    const calls: { to: string; value: bigint; data: string }[] = []
    if (allowance < quote.amountIn) {
        if (allowance > 0n) calls.push({ to: token, value: 0n, data: fundSwapAbi.encodeFunctionData('approve', [state.pool, 0n]) })
        calls.push({ to: token, value: 0n, data: fundSwapAbi.encodeFunctionData('approve', [state.pool, quote.amountIn]) })
    }
    calls.push({ to: state.pool, value: 0n, data: fundSwapAbi.encodeFunctionData('swap', [quote.amountIn, buying, quote.direction === 'usdt-to-property' ? quote.tagAmount! : quote.minAmountOut]) })
    if (quote.direction === 'usdt-to-property') {
        if (!quote.tagAmount || !quote.property) throw new Error('Preventivo immobile incompleto')
        const feeTAG = quote.tagAmount * 2n / 1000n
        if (state.allowanceTAG < feeTAG) {
            if (state.allowanceTAG > 0n) calls.push({ to: state.tag, value: 0n, data: fundSwapAbi.encodeFunctionData('approve', [state.pool, 0n]) })
            calls.push({ to: state.tag, value: 0n, data: fundSwapAbi.encodeFunctionData('approve', [state.pool, feeTAG]) })
        }
        calls.push({ to: state.pool, value: 0n, data: conversionAbi.encodeFunctionData('TAGtoProperty', [quote.property, quote.tagAmount, quote.minAmountOut]) })
    }
    return calls
}


export function createFundSwap({ session, journal,
    readState = (s: FundSwapSession) => readLiquiditySnapshot(s.network, s.address, s.request.category, s.configuration, undefined, undefined, [],
        ['usdt-to-property', 'property-to-usdt'].includes(s.request.direction) ? s.request.property ?? '' : undefined,
        s.request.direction === 'property-to-usdt' ? 'deposit' : 'redeem'),
    verifyToken, confirmation = readConversionConfirmation, resolveGuard = propertySwapGuard,
    readPrice = async () => { const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 15000);
        try { return (await fetchSummaryMarket(abort.signal)).usdt.price } finally { clearTimeout(timer) } }, now = Date.now }: {
    session(): FundSwapSession; journal: SubmissionJournal; readState?(s: FundSwapSession): Promise<LiquiditySnapshot>
    verifyToken(): Promise<{ address: string; decimals: number }>
    resolveGuard?(network: FundSwapSession['network']): PropertySwapGuardDeployment
    readPrice?(): Promise<Ratio>
    confirmation?: typeof readConversionConfirmation; now?(): number
}) {

    let approval: { quote: FundSwapQuote; calls: ReturnType<typeof fundSwapCalls>; version: number } | undefined
    let running = false, version = 0
    const key = (identity: string) => 'fund-swap:v1:' + identity
    const saved = (identity = session().identity): FundSwapRecord | null => {
        const raw = journal.get(key(identity))
        if (!raw) return null
        const record = JSON.parse(raw) as FundSwapRecord
        if (!record || !['submitting', 'pending', 'uncertain', 'confirmed', 'failed'].includes(record.status) ||
            !['usdt-to-tag', 'tag-to-usdt', 'usdt-to-property', 'property-to-usdt'].includes(record.direction) ||
            ![record.pool, record.tag, record.usdt, record.account].every(isValidEthereumAddress) || !record.category ||
            ![record.amountIn, record.amountOut, record.minAmountOut, record.fee, record.maxFee].every(value => typeof value === 'string' && /^\d+$/.test(value)) ||
            !Number.isSafeInteger(record.expires) || record.expires <= 0 ||
            [record.hash, record.transactionHash, record.confirmedBlockHash].some(hash => hash !== undefined && !/^0x[0-9a-fA-F]{64}$/.test(hash)) ||
            (record.direction === 'usdt-to-property' && (!isValidEthereumAddress(record.property ?? '') ||
                ![record.tagAmount, record.swapAmountOut, record.propertyUnitUsd?.numerator, record.propertyUnitUsd?.denominator].every(value => typeof value === 'string' && /^\d+$/.test(value)) ||
                BigInt(record.tagAmount!) <= 0n || BigInt(record.swapAmountOut!) < BigInt(record.tagAmount!) ||
                BigInt(record.propertyUnitUsd!.numerator) <= 0n || BigInt(record.propertyUnitUsd!.denominator) <= 0n ||
                (record.status === 'confirmed' && record.receivedTAG === undefined))) ||
            (record.direction === 'property-to-usdt' && (!isValidEthereumAddress(record.property ?? '') || !isValidEthereumAddress(record.guard ?? '') ||
                ![record.amountEuroCents, record.tagAmount, record.mintedTAG, record.conversionFeeTAG].every(value => typeof value === 'string' && /^\d+$/.test(value)) ||
                BigInt(record.tagAmount!) <= 0n || BigInt(record.mintedTAG!) < BigInt(record.tagAmount!) ||
                (record.status === 'confirmed' && record.receivedTAG === undefined))) ||
            (record.receivedTAG !== undefined && !/^\d+$/.test(record.receivedTAG)) ||
            (record.received !== undefined && !/^\d+$/.test(record.received)) ||
            (record.status === 'confirmed' && (!record.hash || !record.transactionHash || !record.confirmedBlockHash || !record.received || BigInt(record.received) < BigInt(record.minAmountOut)))) {
            throw new Error('Diario dello scambio non leggibile')
        }
        return record
    }
    const write = (identity: string, record: FundSwapRecord) => journal.set(key(identity), JSON.stringify(record))
    const assertCurrent = (initial: FundSwapSession, selection = true) => {
        const current = session()
        if (!current.ready || current.identity !== initial.identity || current.configuration !== initial.configuration ||
            current.address !== initial.address || current.network !== initial.network ||
            (selection && (current.visible === false || current.selection !== initial.selection || JSON.stringify(current.request) !== JSON.stringify(initial.request)))) {
            throw new Error('Scambio annullato: wallet, rete o selezione cambiati')
        }
    }
    const verified = async (initial: FundSwapSession) => {
        if (!same(await initial.ethereum.getAddress(), initial.address)) throw new Error('Indirizzo wallet cambiato')
        const [state, token] = await Promise.all([readState(initial), verifyToken()])
        assertCurrent(initial)
        const deployed = conversionPool(initial.network, initial.request.category, initial.configuration)
        if (!same(initial.request.pool, deployed.pool) || !same(state.pool, deployed.pool) || !same(state.tag, deployed.tag) ||
            !same(state.usdt, deployed.usdt) || !same(state.account, initial.address) || state.category !== initial.request.category ||
            token.decimals !== 6 || !same(token.address, state.usdt) || !same(token.address, initial.configuration.ethereum?.usdtAddress ?? '') ||
            (initial.request.direction === 'tag-to-usdt' && !same(initial.request.tag ?? '', deployed.tag))) throw new Error('Fondo o USDT non verificato')
        if (initial.request.direction === 'property-to-usdt' && !same(state.guard ?? '', resolveGuard(initial.network).address)) throw new Error('Contratto di controllo non verificato')
        return state
    }
    const estimate = async (initial: FundSwapSession, state: LiquiditySnapshot, quote?: FundSwapQuote) => {
        const sale = initial.request.direction === 'property-to-usdt' ? quote ? { propertyAmount: quote.amountIn } : { euroPerUsd: await readPrice() } : undefined
        assertCurrent(initial)
        return estimateFundSwap(state, initial.request, quote?.tagAmount, sale)
    }
    const feeBalance = (state: LiquiditySnapshot, quote: { direction: FundSwapDirection; amountIn: bigint; maxFee: bigint }) => {
        if (state.balanceUSDT < quote.maxFee + (['usdt-to-tag', 'usdt-to-property'].includes(quote.direction) ? quote.amountIn : 0n)) throw new Error('Saldo USDT insufficiente per importo e commissioni')
    }
    return {
        saved,
        invalidate() { version++; approval = undefined },
        reset() {
            const record = saved()
            if (running || record && !['confirmed', 'failed'].includes(record.status)) throw new Error('Scambio ancora in verifica')
            journal.set(key(session().identity), ''); version++; approval = undefined
        },
        async estimate() {
            const initial = session()
            assertCurrent(initial)
            const state = await verified(initial)
            return estimate(initial, state)
        },
        async prepare() {
            const initial = session(), generation = ++version
            approval = undefined
            assertCurrent(initial)
            if (saved()) throw new Error('Controlla prima l’ultimo scambio')
            const state = await verified(initial), amounts = await estimate(initial, state)
            const calls = fundSwapCalls(state, { ...amounts, direction: initial.request.direction, property: initial.request.property })
            const fee = (await initial.ethereum.quoteSendTransaction(calls)).fee
            assertCurrent(initial)
            if (generation !== version) throw new Error('Preventivo annullato')
            if (typeof fee !== 'bigint' || fee < 0n) throw new Error('Commissione USDT non valida')
            feeBalance(state, { ...amounts, direction: initial.request.direction, maxFee: fee })
            const quote: FundSwapQuote = Object.freeze({ ...initial.request, ...amounts, identity: initial.identity, selection: initial.selection,
                account: initial.address, tag: state.tag, usdt: state.usdt, fee, maxFee: fee, expires: now() + 60000 })
            approval = { quote, calls, version: generation }
            return quote
        },
        async submit(quote: FundSwapQuote) {
            if (running) throw new Error('Scambio già in corso')
            running = true
            const initial = session(), approved = approval
            try {
                assertCurrent(initial)
                if (saved() || !approved || approved.quote !== quote || approved.version !== version || quote.identity !== initial.identity ||
                    quote.selection !== initial.selection || quote.expires <= now()) throw new Error('Aggiorna il preventivo prima di confermare')
                const state = await verified(initial), freshAmounts = await estimate(initial, state, quote)
                if (freshAmounts.amountIn !== quote.amountIn || freshAmounts.amountOut < quote.minAmountOut) throw new Error('Riserve cambiate oltre la tolleranza: aggiorna il preventivo')
                feeBalance(state, quote)
                const calls = fundSwapCalls(state, quote)
                if (JSON.stringify(calls, (_, value) => typeof value === 'bigint' ? value.toString() : value) !==
                    JSON.stringify(approved.calls, (_, value) => typeof value === 'bigint' ? value.toString() : value)) throw new Error('Autorizzazioni cambiate: aggiorna il preventivo')
                const fresh = await initial.ethereum.quoteSendTransaction(calls)
                const balance = await initial.ethereum.getTokenBalance(quote.usdt)
                assertCurrent(initial)
                feeBalance({ ...state, balanceUSDT: balance }, quote)
                if (typeof fresh.fee !== 'bigint' || fresh.fee < 0n || fresh.fee > quote.maxFee || now() >= quote.expires || approved.version !== version) throw new Error('Preventivo scaduto o commissione aumentata')
                let record: FundSwapRecord = { status: 'submitting', direction: quote.direction, pool: quote.pool, category: quote.category,
                    account: quote.account, tag: quote.tag, usdt: quote.usdt, amountIn: quote.amountIn.toString(), amountOut: quote.amountOut.toString(),
                    minAmountOut: quote.minAmountOut.toString(), ...(quote.direction === 'property-to-usdt' ? {
                        property: quote.property, guard: quote.guard, tagAmount: quote.tagAmount!.toString(), mintedTAG: quote.mintedTAG!.toString(),
                        conversionFeeTAG: quote.conversionFeeTAG!.toString(), amountEuroCents: quote.amountEuroCents!.toString()
                    } : {}), ...(quote.direction === 'usdt-to-property' ? {
                        property: quote.property, tagAmount: quote.tagAmount!.toString(), swapAmountOut: quote.swapAmountOut!.toString(),
                        propertyUnitUsd: { numerator: quote.propertyUnitUsd!.numerator.toString(), denominator: quote.propertyUnitUsd!.denominator.toString() }
                    } : {}), fee: quote.fee.toString(), maxFee: quote.maxFee.toString(), expires: quote.expires }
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
            let status: FundSwapRecord['status'] = result.finality === 'dropped' || settled && result.success === false ? 'failed' : 'pending'
            let receivedTAG: string | undefined
            let received: string | undefined, confirmedBlockHash: string | undefined
            if (settled && result.success === true && result.transactionHash) {
                const canonical = await confirmation({ ...initial, property: '', category: record.category, amount: '', supported: true }, result.transactionHash)
                if (canonical) {
                    const receipt = (result.userOperationReceipt ?? result.receipt) as { logs?: { address: string; topics: string[]; data: string }[] } | undefined
                    let swapped: bigint | undefined, minted: bigint | undefined, checked = false
                    for (const log of receipt?.logs ?? []) {
                        if (record.direction === 'property-to-usdt') {
                            if (same(log.address, record.pool) && minted === undefined) {
                                try {
                                    const event = conversionAbi.parseLog(log)
                                    if (event?.name === 'PropertyConvertedToTAG' && same(event.args.user, record.account) &&
                                        same(event.args.property, record.property!) && event.args.propertyAmount === BigInt(record.amountIn) &&
                                        event.args.feeTAG >= 0n && event.args.tagAmount > event.args.feeTAG &&
                                        event.args.feeTAG === event.args.tagAmount * 2n / 1000n) {
                                        const net = BigInt(event.args.tagAmount) - BigInt(event.args.feeTAG)
                                        if (net >= BigInt(record.tagAmount!)) minted = net
                                    }
                                } catch { /* Il deposito deve essere della proprietà e dell'account approvati. */ }
                            } else if (same(log.address, record.guard!) && minted !== undefined) {
                                try {
                                    const event = propertySwapGuardAbi.parseLog(log)
                                    checked = event?.name === 'BalanceIncreaseChecked' && same(event.args.account, record.account) &&
                                        same(event.args.token, record.tag) && event.args.minimumIncrease === BigInt(record.tagAmount!) &&
                                        BigInt(event.args.afterBalance) - BigInt(event.args.beforeBalance) === minted
                                } catch { /* Nessuna prova dell'aumento del saldo TAG. */ }
                            } else if (same(log.address, record.pool) && minted !== undefined && checked) {
                                try {
                                    const event = fundSwapAbi.parseLog(log)
                                    if (event?.name === 'Swapped' && same(event.args.user, record.account) && event.args.isUSDT === false &&
                                        event.args.amountIn === BigInt(record.tagAmount!) && event.args.amountOut >= BigInt(record.minAmountOut)) {
                                        received = event.args.amountOut.toString(); receivedTAG = (minted - BigInt(record.tagAmount!)).toString()
                                        status = 'confirmed'; confirmedBlockHash = canonical; break
                                    }
                                } catch { /* Lo swap deve seguire deposito e controllo, nella stessa ricevuta. */ }
                            }
                            continue
                        }
                        if (!same(log.address, record.pool)) continue
                        try {
                            const event = fundSwapAbi.parseLog(log)
                            if (event?.name === 'Swapped' && same(event.args.user, record.account) &&
                                event.args.isUSDT === (record.direction !== 'tag-to-usdt') && event.args.amountIn === BigInt(record.amountIn) &&
                                event.args.amountOut >= BigInt(record.direction === 'usdt-to-property' ? record.tagAmount! : record.minAmountOut)) {
                                swapped = event.args.amountOut
                                if (record.direction !== 'usdt-to-property') {
                                    received = swapped!.toString(); confirmedBlockHash = canonical; status = 'confirmed'; break
                                }
                            }
                        } catch { /* Gli altri eventi non confermano il primo passaggio. */ }
                        if (record.direction === 'usdt-to-property' && swapped !== undefined) {
                            try {
                                const event = conversionAbi.parseLog(log)
                                if (event?.name !== 'TAGConvertedToProperty' || !same(event.args.user, record.account) ||
                                    !same(event.args.property, record.property!) || event.args.tagAmount !== BigInt(record.tagAmount!) ||
                                    event.args.feeTAG !== BigInt(record.tagAmount!) * 2n / 1000n || event.args.propertyAmount < BigInt(record.minAmountOut)) continue
                                received = event.args.propertyAmount.toString(); confirmedBlockHash = canonical; status = 'confirmed'
                                receivedTAG = (swapped - BigInt(record.tagAmount!)).toString(); break
                            } catch { /* L'immobile e l'input devono corrispondere al preventivo approvato. */ }
                        }
                    }
                }
            }
            assertCurrent(initial, false)
            const updated = { ...record, status, received, receivedTAG, confirmedBlockHash, transactionHash: result.transactionHash }
            write(initial.identity, updated)
            return updated
        }
    }
}
