import { Interface } from 'ethers'
import { isValidEthereumAddress } from '../frontend/ethereumAddress'
import { parseSellAmount } from '../frontend/sellAmount'
import { ratio, type Ratio } from '../frontend/walletSummary'
import { sepoliaConversionDeployments } from './ethereumDeployments'
import { ethereumChainId, validateEndpoint, type RothbitWalletConfig, type WalletNetwork } from './walletConfig'
import { isEthereumFeeRejected, type SubmissionJournal } from './ethereumSubmission'
import type { createWalletOperations, WalletTransactionStatus } from './walletOperations'


// ABI del contratto di conversione.
export const conversionAbi = new Interface([
    'function TAGtoProperty(address,uint256,uint256)',
    'event TAGConvertedToProperty(address indexed user,address indexed property,uint256 tagAmount,uint256 propertyAmount)',
    'function propertyToTAG(address,uint256,uint256)', 'function approve(address,uint256) returns (bool)',
    'function allowance(address,address) view returns (uint256)',
    'function allowedProperties(address) view returns (bool)', 'function depositedProperties(address) view returns (uint256)',
    'function poolTAG() view returns (string)', 'function TAG() view returns (address)',
    'function getTAG() view returns (string)', 'function pool() view returns (address)',
    'function balanceOf(address) view returns (uint256)', 'function totalSupply() view returns (uint256)',
    'function getValue() view returns (uint256)', 'function decimals() view returns (uint8)',
    'event PropertyConvertedToTAG(address indexed user,address indexed property,uint256 propertyAmount,uint256 tagAmount)'
])


const legacyConversionEvents = new Interface([
    'event TAGConvertedToProperty(address indexed user,address indexed property,uint256 tagAmount,uint256 propertyAmount,uint256 feeTAG)',
    'event PropertyConvertedToTAG(address indexed user,address indexed property,uint256 propertyAmount,uint256 tagAmount,uint256 feeTAG)'
])


export type ConversionDirection = 'property-to-tag' | 'tag-to-property'


export type ConversionState = {
    property: string; pool: string; tag: string; category: string; balance: bigint; supply: bigint; value: bigint
    tagSupply: bigint; tagValue: bigint; deposited: bigint; allowance: bigint; poolPropertyBalance?: bigint
}
export type ConversionCall = { to: string; data: string; value: bigint }
export type ConversionQuote = {
    direction?: ConversionDirection
    propertyAmount: bigint; amountEuroCents: bigint; tagAmount: bigint; feeTAG: bigint; netTAG: bigint; euro: Ratio
    fee: bigint; maxFee: bigint; feeBalance: bigint; feeToken: string; expires: number
    property: string; pool: string; tag: string; category: string
}
export type ConversionRecord = {
    direction?: ConversionDirection; tagAmount?: string; feeTAG?: string; receivedProperty?: string
    propertyEuro?: { numerator: string; denominator: string }
    status: 'submitting' | 'pending' | 'uncertain' | 'confirmed' | 'failed'
    property: string; pool: string; tag: string; category: string; account: string; amount: string; propertyAmount: string
    fee: string; maxFee: string; hash?: string; transactionHash?: string; receivedTAG?: string; confirmedBlockHash?: string
}
export type ConversionSession = {
    direction?: ConversionDirection; sourceTag?: string; sourcePool?: string
    identity: string; selection: string; ready: boolean; supported: boolean; network: WalletNetwork; address: string
    property: string; category: string; amount: string; configuration: RothbitWalletConfig
    ethereum: ReturnType<typeof createWalletOperations>['ethereum']
}


function sameAddress(a: string, b: string) { return a.toLowerCase() === b.toLowerCase() }


class ConversionPreflightError extends Error {}


export class PropertyUnavailableError extends Error {
    constructor() { super('indirizzo immobile non disponibile') }
}


export function conversionPool(network: WalletNetwork, category: string, configuration: RothbitWalletConfig) {

    const deployed = sepoliaConversionDeployments.find(deployment =>
        deployment.chainId === ethereumChainId(network) && category === deployment.category &&
        configuration.ethereum?.pools?.some(pool => pool.category === category && sameAddress(pool.address, deployment.pool) &&
            pool.deploymentBlock === deployment.deploymentBlock))
    if (!deployed) {
        throw new Error('Conversione non disponibile: nessun deployment verificato per questa categoria e rete')
    }
    return deployed
}


// Le letture prima della firma usano un unico blocco recente, senza scansione dei log.
export async function readConversionState(network: WalletNetwork, address: string, property: string,
    category: string, configuration: RothbitWalletConfig, signal?: AbortSignal, fetcher = fetch, direction: ConversionDirection = 'property-to-tag'): Promise<ConversionState> {

    const deployed = conversionPool(network, category, configuration)
    if (!isValidEthereumAddress(address) || !isValidEthereumAddress(property)) throw new Error('Indirizzo Ethereum non valido')
    const endpoint = validateEndpoint(configuration.ethereum?.provider ?? '').href
    const controller = new AbortController()
    const abort = () => controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    const timer = setTimeout(abort, 15000)
    let requestId = 0
    const request = async (method: string, params: unknown[]) => {
        const response = await fetcher(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: ++requestId, method, params }), signal: controller.signal, redirect: 'error' })
        const payload = await response.json()
        if (!response.ok || payload.error || payload.result === undefined) throw new Error('Lettura del preventivo immobiliare non disponibile')
        return payload.result
    }
    try {
        if (BigInt(await request('eth_chainId', [])) !== BigInt(ethereumChainId(network))) throw new Error('Rete Ethereum errata')
        const block = await request('eth_getBlockByNumber', ['latest', false])
        if (!block || !/^0x[0-9a-f]+$/i.test(block.number) || BigInt(block.number) < BigInt(deployed.linkedBlock)) {
            throw new Error('Deployment immobiliare non disponibile')
        }
        const call = async (to: string, name: string, params: unknown[] = []) => {
            const data = await request('eth_call', [{ to, data: conversionAbi.encodeFunctionData(name, params) }, block.number])
            return conversionAbi.decodeFunctionResult(name, data)[0]
        }
        // Il riscatto usa solo il collaterale registrato per l'indirizzo richiesto.
        const redemptionDeposit = direction === 'tag-to-property' ? await call(deployed.pool, 'depositedProperties', [property]) : undefined
        if (redemptionDeposit !== undefined && BigInt(redemptionDeposit) <= 0n) throw new PropertyUnavailableError()
        const allowed = await call(deployed.pool, 'allowedProperties', [property])
        if (direction === 'tag-to-property' && allowed !== true) throw new PropertyUnavailableError()
        const [poolCategory, tag, propertyCategory, propertyPool, tagCategory, tagPool] = await Promise.all([
            call(deployed.pool, 'poolTAG'), call(deployed.pool, 'TAG'),
            call(property, 'getTAG'), call(property, 'pool'),
            call(deployed.tag, 'getTAG'), call(deployed.tag, 'pool')
        ])
        if (poolCategory !== category || propertyCategory !== category || tagCategory !== category || allowed !== true ||
            !sameAddress(tag, deployed.tag) ||
            !sameAddress(propertyPool, deployed.pool) || !sameAddress(tagPool, deployed.pool)) {
            if (direction === 'tag-to-property') throw new PropertyUnavailableError()
            throw new Error('Immobile non autorizzato o categoria e collegamenti incompatibili con il fondo')
        }
        const [balance, supply, value, decimals, tagSupply, tagValue, tagDecimals, deposited, allowance] = await Promise.all([
            call(direction === 'tag-to-property' ? tag : property, 'balanceOf', [address]), call(property, 'totalSupply'), call(property, 'getValue'), call(property, 'decimals'),
            call(tag, 'totalSupply'), call(tag, 'getValue'), call(tag, 'decimals'),
            redemptionDeposit ?? call(deployed.pool, 'depositedProperties', [property]),
            direction === 'tag-to-property' ? 0n : call(property, 'allowance', [address, deployed.pool])
        ])
        if (Number(decimals) !== 6 || Number(tagDecimals) !== 6) throw new Error('Decimali Property o TAG incompatibili')
        return { property, pool: deployed.pool, tag, category, balance: BigInt(balance), supply: BigInt(supply), value: BigInt(value),
            tagSupply: BigInt(tagSupply), tagValue: BigInt(tagValue), deposited: BigInt(deposited), allowance: BigInt(allowance),
            ...(direction === 'tag-to-property' ? { poolPropertyBalance: BigInt(await call(property, 'balanceOf', [deployed.pool])) } : {}) }
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort) }
}


// La prima conferma usa lo stesso provider dei saldi, verificando anche il blocco canonico.
export async function readConversionConfirmation(initial: ConversionSession, transactionHash: string, fetcher = fetch): Promise<string | null> {

    if (!/^0x[0-9a-fA-F]{64}$/.test(transactionHash)) throw new Error('Hash della transazione Ethereum non valido')
    const endpoint = validateEndpoint(initial.configuration.ethereum?.provider ?? '').href
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    let requestId = 0
    const request = async (method: string, params: unknown[]) => {
        const response = await fetcher(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: ++requestId, method, params }), signal: controller.signal, redirect: 'error' })
        const payload = await response.json()
        if (!response.ok || payload.error || payload.result === undefined) throw new Error('Conferma dello scambio non verificabile')
        return payload.result
    }
    try {
        if (BigInt(await request('eth_chainId', [])) !== BigInt(ethereumChainId(initial.network))) throw new Error('Rete Ethereum errata')
        const [receipt, latest] = await Promise.all([
            request('eth_getTransactionReceipt', [transactionHash]), request('eth_getBlockByNumber', ['latest', false])
        ])
        if (!receipt || !latest) return null
        if (receipt.transactionHash?.toLowerCase() !== transactionHash.toLowerCase() ||
            !/^0x[0-9a-f]+$/i.test(receipt.blockNumber) || !/^0x[0-9a-f]+$/i.test(latest.number) ||
            !/^0x[0-9a-fA-F]{64}$/.test(receipt.blockHash)) throw new Error('Ricevuta dello scambio non valida')
        if (receipt.status !== '0x1' || BigInt(receipt.blockNumber) > BigInt(latest.number)) return null
        const canonical = await request('eth_getBlockByNumber', [receipt.blockNumber, false])
        return canonical?.number === receipt.blockNumber && canonical?.hash?.toLowerCase() === receipt.blockHash.toLowerCase()
            ? receipt.blockHash : null
    } finally { clearTimeout(timer) }
}


// EUR -> unità Property; le divisioni seguono Math.mulDiv del contratto deployato.
export function estimatePropertyConversion(state: ConversionState, amount: string, euroPerUsd: Ratio) {

    const cents = parseSellAmount(amount, 2)
    if (!cents || state.supply <= 0n || state.value <= 0n || euroPerUsd.numerator <= 0n || euroPerUsd.denominator <= 0n) throw new Error('Importo o valutazione immobiliare non valido')
    const propertyAmount = BigInt(cents) * state.supply * 1000000n * euroPerUsd.denominator / (100n * state.value * euroPerUsd.numerator)
    return { ...estimatePropertyDeposit(state, propertyAmount, euroPerUsd), amountEuroCents: BigInt(cents) }
}


export function estimatePropertyDeposit(state: ConversionState, propertyAmount: bigint, euroPerUsd: Ratio) {

    if (state.balance <= 0n || state.supply <= 0n || state.value <= 0n || state.balance > state.supply ||
        state.tagSupply < 0n || state.tagValue < 0n || state.deposited < 0n || state.allowance < 0n ||
        euroPerUsd.numerator <= 0n || euroPerUsd.denominator <= 0n) throw new Error('Importo o valutazione immobiliare non valido')
    if (propertyAmount <= 0n || propertyAmount > state.balance) throw new Error('Importo superiore al saldo Property o troppo piccolo')
    const collateral = propertyAmount * state.value / state.supply
    if ((state.tagSupply === 0n) !== (state.tagValue === 0n)) throw new Error('Valutazione TAG non valida')
    const tagAmount = state.tagSupply === 0n ? collateral : collateral * state.tagSupply / state.tagValue
    const feeTAG = 0n
    if (tagAmount <= 0n) throw new Error('Importo troppo piccolo per ricevere TAG')
    const netTAG = tagAmount
    const newValue = state.tagValue + (state.deposited + propertyAmount) * state.value / state.supply - state.deposited * state.value / state.supply
    const euro = ratio(netTAG * newValue * euroPerUsd.numerator, (state.tagSupply + tagAmount) * 1000000n * euroPerUsd.denominator)
    const maximum = state.balance * state.value * euroPerUsd.numerator * 100n / (state.supply * 1000000n * euroPerUsd.denominator)
    return { propertyAmount, tagAmount, feeTAG, netTAG, euro, maximum, newValue }
}


// EUR -> TAG; il riscatto segue gli arrotondamenti e l'ultimo rilascio del contratto deployato.
export function estimateTAGConversion(state: ConversionState, amount: string, euroPerUsd: Ratio) {

    if (state.deposited <= 0n) throw new PropertyUnavailableError()
    const cents = parseSellAmount(amount, 2)
    if (!cents || state.tagValue <= 0n || euroPerUsd.numerator <= 0n) throw new Error('Importo o valutazione del fondo non valido')
    const tagAmount = BigInt(cents) * state.tagSupply * 1000000n * euroPerUsd.denominator / (100n * state.tagValue * euroPerUsd.numerator)
    return { ...estimateTAGRedemption(state, tagAmount, euroPerUsd), amountEuroCents: BigInt(cents) }
}


// Il riscatto brucia l’intero importo TAG selezionato.
export function estimateTAGRedemption(state: ConversionState, tagAmount: bigint, euroPerUsd: Ratio) {

    if (state.deposited <= 0n) throw new PropertyUnavailableError()
    if (state.balance <= 0n || state.tagSupply <= 0n || state.tagValue <= 0n || state.balance > state.tagSupply ||
        state.supply <= 0n || state.value <= 0n || state.deposited > state.supply || state.allowance < 0n ||
        state.poolPropertyBalance === undefined || state.poolPropertyBalance < 0n ||
        euroPerUsd.numerator <= 0n || euroPerUsd.denominator <= 0n) throw new Error('Importo o valutazione del fondo non valido')
    if (tagAmount <= 0n || tagAmount > state.balance) throw new Error('Importo superiore al saldo TAG o troppo piccolo')
    const feeTAG = 0n
    const netTAG = tagAmount
    const collateral = netTAG * state.tagValue / state.tagSupply
    let propertyAmount = collateral * state.supply / state.value
    if (propertyAmount > state.deposited) throw new Error('Quote dell’immobile insufficienti nel fondo')
    const previousCollateral = state.deposited * state.value / state.supply
    if (netTAG === state.tagSupply) {
        if (previousCollateral !== state.tagValue) throw new Error('Il collaterale residuo comprende altri immobili')
        propertyAmount = state.deposited
    }
    if (propertyAmount <= 0n) throw new Error('Importo troppo piccolo per ricevere quote dell’immobile')
    if (propertyAmount > state.poolPropertyBalance) throw new Error('Saldo dell’immobile insufficiente nella pool')
    const newValue = state.tagValue - (previousCollateral - (state.deposited - propertyAmount) * state.value / state.supply)
    if (newValue < 0n || (newValue === 0n) !== (netTAG === state.tagSupply)) throw new Error('Precisione del collaterale insufficiente')
    const euro = ratio(propertyAmount * state.value * euroPerUsd.numerator, state.supply * 1000000n * euroPerUsd.denominator)
    const maximum = state.balance * state.tagValue * euroPerUsd.numerator * 100n / (state.tagSupply * 1000000n * euroPerUsd.denominator)
    return { propertyAmount, tagAmount, feeTAG, netTAG, euro, maximum, newValue }
}


export function tagConversionCalls(state: ConversionState, tagAmount: bigint, minPropertyAmount: bigint): ConversionCall[] {

    return [{ to: state.pool, value: 0n,
        data: conversionAbi.encodeFunctionData('TAGtoProperty', [state.property, tagAmount, minPropertyAmount]) }]

}


function quoteCalls(state: ConversionState, quote: Pick<ConversionQuote, 'direction' | 'tagAmount' | 'propertyAmount'>) {

    return quote.direction === 'tag-to-property' ? tagConversionCalls(state, quote.tagAmount, quote.propertyAmount)
        : conversionCalls(state, quote.propertyAmount, quote.tagAmount)
}


export function conversionCalls(state: ConversionState, propertyAmount: bigint, minTAGAmount: bigint): ConversionCall[] {

    return [
        ...(state.allowance < propertyAmount ? [{ to: state.property, value: 0n,
            data: conversionAbi.encodeFunctionData('approve', [state.pool, propertyAmount]) }] : []),
        { to: state.pool, value: 0n, data: conversionAbi.encodeFunctionData('propertyToTAG', [state.property, propertyAmount, minTAGAmount]) }
    ]
}


function receivedTokens(record: ConversionRecord, receipt: unknown): string | undefined {

    const logs = (receipt as { logs?: { address: string; topics: string[]; data: string }[] } | undefined)?.logs
    for (const log of logs ?? []) {
        if (!sameAddress(log.address, record.pool)) continue
        try {
            const event = conversionAbi.parseLog(log) ?? legacyConversionEvents.parseLog(log)
            if (record.direction === 'tag-to-property' && event?.name === 'TAGConvertedToProperty' &&
                sameAddress(event.args.user, record.account) && sameAddress(event.args.property, record.property) &&
                event.args.tagAmount === BigInt(record.tagAmount!) && (event.args.length === 5 ? event.args.feeTAG : 0n) === BigInt(record.feeTAG!) &&
                event.args.propertyAmount >= BigInt(record.propertyAmount)) return event.args.propertyAmount.toString()
            if (record.direction !== 'tag-to-property' && event?.name === 'PropertyConvertedToTAG' && sameAddress(event.args.user, record.account) &&
                sameAddress(event.args.property, record.property) && event.args.propertyAmount === BigInt(record.propertyAmount)) {
                return (event.args.tagAmount - (event.args.length === 5 ? event.args.feeTAG : 0n)).toString()
            }
        } catch { /* Gli altri eventi della transazione non descrivono la conversione selezionata. */ }
    }
}


// Un diario per smart account, indipendente dalla coppia selezionata nella schermata.
export function createPropertyConversion({ session, journal, readState, readMarket, resolveToken, readConfirmation = readConversionConfirmation, now = Date.now }: {
    session(): ConversionSession; journal: SubmissionJournal
    readState(initial: ConversionSession): Promise<ConversionState>
    readMarket(): Promise<Ratio>
    resolveToken(): Promise<{ address: string; decimals: number }>
    readConfirmation?(initial: ConversionSession, transactionHash: string): Promise<string | null>
    now?(): number
}) {

    let running = false
    let approval: { quote: ConversionQuote; identity: string; selection: string; amount: string; fingerprint: string; calls: ConversionCall[] } | undefined
    const key = (identity: string) => 'property-to-tag:v1:' + identity
    const fingerprint = (state: ConversionState, price: Ratio) => JSON.stringify({ ...state, allowance: undefined, price },
        (_, value) => typeof value === 'bigint' ? value.toString() : value)
    const saved = (identity = session().identity): ConversionRecord | null => {
        const raw = journal.get(key(identity))
        if (!raw) return null
        const record = JSON.parse(raw) as ConversionRecord
        if (!record || !['submitting', 'pending', 'uncertain', 'confirmed', 'failed'].includes(record.status) ||
            ![record.property, record.pool, record.tag, record.account].every(isValidEthereumAddress) || !record.category ||
            ![record.amount, record.propertyAmount, record.fee, record.maxFee].every(value => typeof value === 'string' && /^\d+$/.test(value)) ||
            (record.hash !== undefined && !/^0x[0-9a-fA-F]{64}$/.test(record.hash)) ||
            (record.transactionHash !== undefined && !/^0x[0-9a-fA-F]{64}$/.test(record.transactionHash)) ||
            (record.receivedTAG !== undefined && !/^\d+$/.test(record.receivedTAG)) ||
            (record.direction !== undefined && !['property-to-tag', 'tag-to-property'].includes(record.direction)) ||
            (record.direction === 'tag-to-property' && (![record.tagAmount, record.feeTAG, record.propertyEuro?.numerator,
                record.propertyEuro?.denominator].every(value => typeof value === 'string' && /^\d+$/.test(value)) ||
                BigInt(record.propertyEuro!.denominator) <= 0n)) ||
            (record.receivedProperty !== undefined && !/^\d+$/.test(record.receivedProperty))) throw new Error('Stato dell’ultima conversione non leggibile')
        return record
    }
    const write = (identity: string, record: ConversionRecord) => journal.set(key(identity), JSON.stringify(record))
    const assertCurrent = (initial: ConversionSession, selection = true) => {
        const current = session()
        if (!current.ready || current.identity !== initial.identity || current.configuration !== initial.configuration ||
            (selection && (!current.supported || current.selection !== initial.selection || current.property !== initial.property ||
                current.category !== initial.category || current.amount !== initial.amount ||
                current.direction !== initial.direction || current.sourceTag !== initial.sourceTag || current.sourcePool !== initial.sourcePool))) {
            throw new Error('Conversione annullata: wallet, rete o selezione cambiati')
        }
    }
    const prepare = async () => {
        const initial = { ...session() }
        assertCurrent(initial)
        conversionPool(initial.network, initial.category, initial.configuration)
        if (saved()) throw new Error('Conversione già registrata: controlla il suo esito')
        const [state, price, token] = await Promise.all([readState(initial), readMarket(), resolveToken()])
        assertCurrent(initial)
        if (!sameAddress(state.property, initial.property) || state.category !== initial.category || token.decimals !== 6 ||
            !isValidEthereumAddress(token.address) || !sameAddress(token.address, initial.configuration.ethereum?.usdtAddress ?? '')) {
            throw new Error('Property o token USDT non verificato')
        }
        const expected = conversionPool(initial.network, initial.category, initial.configuration)
        if (!sameAddress(state.pool, expected.pool) || !sameAddress(state.tag, expected.tag)) throw new Error('Deployment del fondo incompatibile')
        if (initial.direction === 'tag-to-property' && (!sameAddress(initial.sourceTag ?? '', expected.tag) ||
            !sameAddress(initial.sourcePool ?? '', expected.pool))) throw new Error('Fondo posseduto incompatibile con il deployment')
        const estimate = initial.direction === 'tag-to-property' ? estimateTAGConversion(state, initial.amount, price)
            : estimatePropertyConversion(state, initial.amount, price)
        const calls = quoteCalls(state, { ...estimate, direction: initial.direction })
        const [quote, feeBalance] = await Promise.all([
            initial.ethereum.quoteSendTransaction(calls), initial.ethereum.getTokenBalance(token.address)
        ])
        assertCurrent(initial)
        if (typeof quote.fee !== 'bigint' || quote.fee < 0n) throw new Error('Commissione USDT non valida')
        const result: ConversionQuote = Object.freeze({ ...estimate, direction: initial.direction, fee: quote.fee, maxFee: quote.fee, feeBalance, feeToken: token.address,
            expires: now() + 60000, property: state.property, pool: state.pool, tag: state.tag, category: state.category })
        approval = { quote: result, identity: initial.identity, selection: initial.selection, amount: initial.amount, fingerprint: fingerprint(state, price), calls }
        return result
    }

    return {
        saved,
        prepare,
        invalidate() { approval = undefined },
        reset() {
            const record = saved()
            if (running || (record && !['confirmed', 'failed'].includes(record.status))) throw new Error('L’ultima conversione è ancora in verifica')
            journal.set(key(session().identity), '')
            approval = undefined
        },
        async submit(quote: ConversionQuote) {
            if (running) throw new Error('Conversione già in corso')
            running = true
            const initial = { ...session() }
            let record: ConversionRecord | null = null
            try {
                assertCurrent(initial)
                if (saved()) throw new Error('Conversione già registrata: controlla il suo esito')
                const approved = approval
                if (!approved || approved.quote !== quote || approved.identity !== initial.identity || approved.selection !== initial.selection || approved.amount !== initial.amount ||
                    !sameAddress(quote.property, initial.property) || quote.category !== initial.category ||
                    (quote.direction ?? 'property-to-tag') !== (initial.direction ?? 'property-to-tag') ||
                    (quote.direction === 'tag-to-property' && (!sameAddress(initial.sourceTag ?? '', quote.tag) ||
                        !sameAddress(initial.sourcePool ?? '', quote.pool))) ||
                    quote.expires <= now()) throw new Error('Aggiorna e approva il preventivo USDT prima di confermare')
                const [state, price, token] = await Promise.all([readState(initial), readMarket(), resolveToken()])
                assertCurrent(initial)
                if (initial.direction === 'tag-to-property' && state.deposited <= 0n) throw new PropertyUnavailableError()
                if (fingerprint(state, price) !== approved.fingerprint || token.decimals !== 6 || !sameAddress(token.address, quote.feeToken) ||
                    JSON.stringify(quoteCalls(state, quote), (_, value) => typeof value === 'bigint' ? value.toString() : value) !==
                    JSON.stringify(approved.calls, (_, value) => typeof value === 'bigint' ? value.toString() : value)) {
                    throw new Error('Valutazione o autorizzazione cambiata: aggiorna il preventivo')
                }
                const [fresh, feeBalance] = await Promise.all([
                    initial.ethereum.quoteSendTransaction(approved.calls), initial.ethereum.getTokenBalance(quote.feeToken)
                ])
                assertCurrent(initial)
                if (quote.expires <= now() || typeof fresh.fee !== 'bigint' || fresh.fee < 0n || fresh.fee > quote.maxFee) {
                    throw new Error('Preventivo scaduto o commissione aumentata: aggiorna il preventivo')
                }
                if (feeBalance < quote.maxFee) throw new Error('Saldo USDT insufficiente per le commissioni')
                record = { status: 'submitting', property: quote.property, pool: quote.pool, tag: quote.tag, category: quote.category,
                    account: initial.address, amount: parseSellAmount(initial.amount, 2)!, propertyAmount: quote.propertyAmount.toString(),
                    fee: quote.fee.toString(), maxFee: quote.maxFee.toString(), direction: quote.direction,
                    ...(quote.direction === 'tag-to-property' ? { tagAmount: quote.tagAmount.toString(), feeTAG: quote.feeTAG.toString(),
                        propertyEuro: { numerator: quote.euro.numerator.toString(),
                            denominator: (quote.euro.denominator * quote.propertyAmount).toString() } } : {}) }
                write(initial.identity, record)
                assertCurrent(initial)
                const result = await initial.ethereum.sendTransaction(approved.calls, quote.maxFee, () => {
                    try {
                        assertCurrent(initial)
                        if (quote.expires <= now()) throw new Error('Preventivo scaduto: aggiorna il preventivo')
                    } catch (cause) {
                        throw new ConversionPreflightError(cause instanceof Error ? cause.message : 'Conversione annullata')
                    }
                })
                if (!/^0x[0-9a-fA-F]{64}$/.test(result.hash)) throw new Error('Hash UserOperation non disponibile')
                record = { ...record, status: 'pending', hash: result.hash, fee: result.fee.toString() }
                write(initial.identity, record)
                approval = undefined
                return record
            } catch (cause) {
                approval = undefined
                if (record) write(initial.identity, { ...record, status: cause instanceof ConversionPreflightError || isEthereumFeeRejected(cause) ||
                    (cause instanceof Error && cause.message === 'Smart account con operazione in verifica: non ripetere l’invio') ? 'failed' : 'uncertain' })
                throw cause
            } finally { running = false }
        },
        async refresh() {
            const initial = { ...session() }
            const record = saved(initial.identity)
            if (!record?.hash || ['confirmed', 'failed'].includes(record.status)) return record
            assertCurrent(initial, false)
            const result: WalletTransactionStatus = await initial.ethereum.getTransaction(record.hash)
            assertCurrent(initial, false)
            if (result.hash !== record.hash) throw new Error('Hash della conversione non corrispondente')
            const settled = ['confirmed', 'final'].includes(result.finality)
            const failed = result.finality === 'dropped' || (settled && result.success === false)
            const confirmedBlockHash = settled && result.success === true && result.transactionHash
                ? await readConfirmation(initial, result.transactionHash) : null
            assertCurrent(initial, false)
            const received = confirmedBlockHash ? receivedTokens(record, result.userOperationReceipt ?? result.receipt) : undefined
            const confirmed = !!confirmedBlockHash && (record.direction !== 'tag-to-property' || received !== undefined)
            const updated: ConversionRecord = { ...record, status: failed ? 'failed' : confirmed ? 'confirmed' : 'pending',
                transactionHash: result.transactionHash, confirmedBlockHash: confirmedBlockHash ?? undefined,
                receivedTAG: confirmed && record.direction !== 'tag-to-property'
                    ? received : undefined,
                receivedProperty: confirmed && record.direction === 'tag-to-property'
                    ? received : undefined }
            write(initial.identity, updated)
            return updated
        }
    }
}
