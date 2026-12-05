import { Interface, id } from 'ethers'
import { liquidityPosition, liquidityValue, type LiquiditySnapshot } from './liquidity'
import { isValidEthereumAddress, ethereumAddressParameter } from '../frontend/ethereumAddress'
import { ratio, add, formatRatio, type Ratio, type SummaryStatus } from '../frontend/walletSummary'
import type { RealEstatePortfolio } from '../frontend/realEstate'
import type { EthereumPool, WalletNetwork } from './walletConfig'


export type PropertyDiscovery = { addresses: string[]; block?: number; scannedBlock?: number; pageSize?: number; pending?: boolean }
export type PropertySnapshot = { address: string; tag: string; balance: bigint; supply: bigint; value: bigint; decimals: number; block: number }
export type FundSnapshot = PropertySnapshot & { pool: string }
export type PropertyPortfolioState = { liquidities?: LiquiditySnapshot[]; liquidityReady?: boolean; liquidityAt?: number; snapshots?: PropertySnapshot[]; funds?: FundSnapshot[]; valueUsd?: Ratio; status: SummaryStatus; timestamp?: number; pending?: boolean }
export const EMPTY_PROPERTY_PORTFOLIO: RealEstatePortfolio = {
    'my-properties': [], 'real-estate-funds': [], 'liquidity-mining': []
}


class PropertyLogRangeError extends Error {

    constructor(readonly maxBlocks?: number) {
        super('Intervallo log Property troppo ampio')
    }
}


// La cache contiene soltanto la scoperta dei contratti, mai saldi certificati.
export function restorePropertyDiscovery(saved?: string): PropertyDiscovery {

    try {
        const value = JSON.parse(saved ?? '')
        if (value.version !== 1 || !Array.isArray(value.addresses) || value.addresses.some((address: unknown) =>
            typeof address !== 'string' || !isValidEthereumAddress(address)) ||
            [value.block, value.scannedBlock].some(block => block !== undefined && (!Number.isSafeInteger(block) || block < 0)) ||
            (value.pageSize !== undefined && (!Number.isInteger(value.pageSize) || value.pageSize < 1 || value.pageSize > 2000)) ||
            (value.block !== undefined && value.scannedBlock !== undefined && value.scannedBlock < value.block)) throw new Error()
        return { addresses: [...new Set<string>(value.addresses)], block: value.block,
            scannedBlock: value.scannedBlock, pageSize: value.pageSize }
    } catch { return { addresses: [] } }
}


// La scoperta dipende dall'indirizzo sulla rete, non dall'identificativo locale creato al recupero.
export function propertyDiscoveryKey(network: WalletNetwork, address: string, pools: EthereumPool[]) {

    return JSON.stringify(['property-discovery:v2', network, address.toLowerCase(),
        pools.map(pool => [pool.address.toLowerCase(), pool.category, pool.deploymentBlock]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))])
}


export function propertyValueUsd(snapshot: PropertySnapshot): Ratio {

    if (snapshot.balance < 0n || snapshot.supply <= 0n || snapshot.balance > snapshot.supply || snapshot.value <= 0n || snapshot.decimals !== 6) {
        throw new Error('Dati Property non validi')
    }
    return ratio(snapshot.balance * snapshot.value, snapshot.supply * 1000000n)
}


export function propertyEuro(valueUsd: Ratio | undefined, euroPerUsd?: Ratio): Ratio | undefined {

    if (!valueUsd) return undefined
    if (valueUsd.numerator === 0n) return ratio(0n)
    return euroPerUsd ? ratio(valueUsd.numerator * euroPerUsd.numerator, valueUsd.denominator * euroPerUsd.denominator) : undefined
}


export function fundValueUsd(snapshot: FundSnapshot): Ratio {

    if (snapshot.balance === 0n && snapshot.supply === 0n && snapshot.value === 0n && snapshot.decimals === 6) return ratio(0n)
    return propertyValueUsd(snapshot)
}


export function realEstateValueUsd(snapshots: PropertySnapshot[], funds: FundSnapshot[]): Ratio {

    return funds.reduce((total, snapshot) => add(total, fundValueUsd(snapshot)), propertiesValueUsd(snapshots))
}


export function withLiquidityPortfolio(property: PropertyPortfolioState, liquidity: { snapshots: LiquiditySnapshot[]; ready: boolean; timestamp?: number }): PropertyPortfolioState {
    let value = property.valueUsd
    let funds = property.funds
    let snapshots = property.snapshots
    try {
        snapshots = property.snapshots?.map(item => {
            const pool = liquidity.snapshots.find(pool => pool.category === item.tag)
            if (!pool) return item
            const aligned = pool.properties?.find(aligned => aligned.address.toLowerCase() === item.address.toLowerCase())
            if (!aligned) throw new Error('Allineamento dei saldi immobiliari in corso')
            if (value) {
                const previous = propertyValueUsd(item)
                value = add(add(value, ratio(-previous.numerator, previous.denominator)), propertyValueUsd(aligned))
            }
            return aligned
        })
        // Fondi liberi e quota LP usano lo stesso blocco, anche prima della finalizzazione.
        funds = property.funds?.map(fund => {
            const snapshot = liquidity.snapshots.find(item => item.pool.toLowerCase() === fund.pool.toLowerCase() &&
                item.tag.toLowerCase() === fund.address.toLowerCase() && item.category === fund.tag)
            if (!snapshot) return fund
            const updated = { ...fund, balance: snapshot.balanceTAG, supply: snapshot.tagSupply, value: snapshot.tagValue, block: snapshot.block }
            if (value) {
                const previous = fundValueUsd(fund)
                value = add(add(value, ratio(-previous.numerator, previous.denominator)), fundValueUsd(updated))
            }
            return updated
        })
        if (value) value = liquidity.snapshots.reduce((total, item) => {
            const position = liquidityPosition(item)
            return add(total, liquidityValue(item, position.usdt, position.tag))
        }, value)
    } catch { return { ...property, valueUsd: undefined, status: 'stale', liquidities: liquidity.snapshots } }
    return { ...property, funds, snapshots, liquidities: liquidity.snapshots, liquidityReady: liquidity.ready, liquidityAt: liquidity.timestamp, valueUsd: value,
        status: property.status === 'ready' && liquidity.ready ? 'ready' : value ? 'stale' : 'unavailable',
        timestamp: property.timestamp && liquidity.timestamp ? Math.min(property.timestamp, liquidity.timestamp) : property.timestamp }
}


export function propertyPortfolio(state: PropertyPortfolioState, euroPerUsd?: Ratio, notice = ''): RealEstatePortfolio {

    return { ...EMPTY_PROPERTY_PORTFOLIO, 'liquidity-mining': (state.liquidities ?? []).filter(item => item.shares > 0n).map(item => {
        const position = liquidityPosition(item), value = liquidityValue(item, position.usdt, position.tag)
        const euro = propertyEuro(value, euroPerUsd)
        return { id: item.pool, baseToken: 'USDT', propertyToken: item.category, initialValueUsd: 0,
            currentValueUsd: Number(value.numerator) / Number(value.denominator),
            valueText: euro ? `${formatRatio(euro)} EUR` : '— EUR', notice,
            positionText: `${position.usdt / 1000000n},${(position.usdt % 1000000n).toString().padStart(6, '0')} USDT + ${position.tag / 1000000n},${(position.tag % 1000000n).toString().padStart(6, '0')} ${item.category}` }
    }), 'my-properties': (state.snapshots ?? []).filter(snapshot => snapshot.balance > 0n).map(snapshot => {
        const usd = propertyValueUsd(snapshot)
        const euro = propertyEuro(usd, euroPerUsd)
        return { id: snapshot.address, address: snapshot.address, code: snapshot.tag,
            tokenBalance: snapshot.balance, tokenSupply: snapshot.supply, propertyValue: snapshot.value,
            sharePercent: Number(snapshot.balance * 100000000n / snapshot.supply) / 1000000,
            valueUsd: Number(usd.numerator) / Number(usd.denominator),
            valueEuro: euro, valueText: euro ? `${formatRatio(euro, 0)} EUR` : '— EUR', notice }
    }), 'real-estate-funds': (state.funds ?? []).filter(snapshot => snapshot.balance > 0n).map(snapshot => {
        const usd = fundValueUsd(snapshot)
        const euro = propertyEuro(usd, euroPerUsd)
        return { id: snapshot.pool + ':' + snapshot.address, code: snapshot.tag, address: snapshot.address, pool: snapshot.pool,
            tokenBalance: snapshot.balance, tokenSupply: snapshot.supply, fundValue: snapshot.value,
            valueUsd: Number(usd.numerator) / Number(usd.denominator), valueEuro: euro,
            valueText: euro ? `${formatRatio(euro, 0)} EUR` : '— EUR', notice }
    }) }
}


export function propertiesValueUsd(snapshots: PropertySnapshot[]): Ratio {

    return snapshots.reduce((total, snapshot) => add(total, propertyValueUsd(snapshot)), ratio(0n))
}


export function decodePropertyTAG(encoded: string): string {

    if (!/^(?:[0-9a-fA-F]{64})+$/.test(encoded)) throw new Error('TAG Property non valido')
    const offset = BigInt('0x' + encoded.slice(0, 64))
    if (offset !== 32n || encoded.length < 128) throw new Error('TAG Property non valido')
    const length = BigInt('0x' + encoded.slice(64, 128))
    if (length <= 0n || length > 256n || encoded.length < 128 + Number(length) * 2) throw new Error('TAG Property non valido')
    const tag = decodeURIComponent(encoded.slice(128, 128 + Number(length) * 2).replace(/../g, byte => '%' + byte))
    if (!tag.length) throw new Error('TAG Property non valido')
    return tag
}


// Tutte le valutazioni sono lette allo stesso blocco confermato.
export async function readPropertySnapshots(network: WalletNetwork, address: string,
    endpoint: string, signal?: AbortSignal, fetcher = fetch, knownAddresses: string[] = [], pools: EthereumPool[] = [], discovery?: PropertyDiscovery,
    checkpoint?: (discovery: PropertyDiscovery) => void, scope: 'portfolio' | 'selected' = 'portfolio'): Promise<PropertySnapshot[]> {

    return readSnapshots(network, address, endpoint, signal, fetcher, knownAddresses, pools, discovery, checkpoint, scope)
}


export async function readRealEstateSnapshots(network: WalletNetwork, address: string,
    endpoint: string, signal?: AbortSignal, fetcher = fetch, pools: EthereumPool[] = [], discovery?: PropertyDiscovery,
    checkpoint?: (discovery: PropertyDiscovery) => void) {

    const funds: FundSnapshot[] = []
    const snapshots = await readSnapshots(network, address, endpoint, signal, fetcher, [], pools, discovery, checkpoint, 'portfolio', funds)
    return { snapshots, funds }
}


async function readSnapshots(network: WalletNetwork, address: string,
    endpoint: string, signal: AbortSignal | undefined, fetcher: typeof fetch, knownAddresses: string[], pools: EthereumPool[], discovery?: PropertyDiscovery,
    checkpoint?: (discovery: PropertyDiscovery) => void, scope: 'portfolio' | 'selected' = 'portfolio', funds?: FundSnapshot[]): Promise<PropertySnapshot[]> {

    if (!pools.length) throw new Error('Configurazione immobili Ethereum mancante')
    if (!isValidEthereumAddress(address) || knownAddresses.some(item => !isValidEthereumAddress(item))) throw new Error('Indirizzo Ethereum non valido')
    if (scope === 'selected' && !knownAddresses.length) throw new Error('Property non selezionata')
    const url = new URL(endpoint)
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('RPC Ethereum HTTPS richiesto')
    if (url.username || url.password || url.search || url.hash) throw new Error('RPC Ethereum non valido')
    const abi = new Interface([
        'function allowedProperties(address) view returns (bool)', 'function poolTAG() view returns (string)',
        'function TAG() view returns (address)', 'function USDT() view returns (address)',
        'function getTAG() view returns (string)', 'function pool() view returns (address)',
        'function balanceOf(address) view returns (uint256)', 'function totalSupply() view returns (uint256)',
        'function getValue() view returns (uint256)', 'function decimals() view returns (uint8)'
    ])
    const controller = new AbortController()
    const abort = () => controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    const timer = setTimeout(abort, 60000)
    let requestId = 0
    const pause = (delay: number) => new Promise<void>((resolve, reject) => {
        const cancelled = () => { clearTimeout(pending); reject(new Error('Lettura Property annullata')) }
        const pending = setTimeout(() => { controller.signal.removeEventListener('abort', cancelled); resolve() }, delay)
        controller.signal.addEventListener('abort', cancelled, { once: true })
        if (controller.signal.aborted) cancelled()
    })
    const request = async (method: string, params: unknown[]) => {
        let response: Response
        for (let attempt = 0;; attempt++) {
            response = await fetcher(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ jsonrpc: '2.0', id: ++requestId, method, params }), signal: controller.signal, redirect: 'error' })
            if (response.status !== 429 || attempt === 3) break
            await pause(1000 * 2 ** attempt)
        }
        const payload = await response.json()
        if (method === 'eth_getLogs' && [-32600, -32005, -32602].includes(payload.error?.code) &&
            /block range|blocks? range|range.*blocks?/i.test(payload.error?.message ?? '')) {
            const maximum = /up to (?:a )?(\d+) block range/i.exec(payload.error.message)
            throw new PropertyLogRangeError(maximum ? Number(maximum[1]) : undefined)
        }
        if (!response.ok) throw new Error('Property RPC HTTP ' + response.status)
        if (payload.error || payload.result === undefined) throw new Error('Lettura Property fallita')
        return payload.result
    }
    try {
        if (BigInt(await request('eth_chainId', [])) !== (network === 'mainnet' ? 1n : 11155111n)) throw new Error('Rete Property Ethereum errata')
        const confirmed = await request('eth_getBlockByNumber', ['latest', false])
        if (!confirmed || !/^0x[0-9a-f]+$/i.test(confirmed.number)) throw new Error('Blocco Ethereum confermato non disponibile')
        const block = Number(BigInt(confirmed.number))
        if (!Number.isSafeInteger(block) || block <= 0) throw new Error('Blocco Ethereum non valido')
        const blockTag = confirmed.number
        const call = async (contract: string, name: string, params: unknown[] = [], at = blockTag) => {
            const result = await request('eth_call', [{ to: contract, data: abi.encodeFunctionData(name, params) }, at])
            return abi.decodeFunctionResult(name, result)[0]
        }
        const candidates = new Set([...knownAddresses, ...(scope === 'portfolio' ? discovery?.addresses ?? [] : [])].map(item => item.toLowerCase()))
        if ([...candidates].some(item => !isValidEthereumAddress(item))) throw new Error('Indirizzo Property non valido')
        const first = Math.min(...pools.map(pool => pool.deploymentBlock))
        if (!Number.isSafeInteger(first) || first < 0) throw new Error('Blocco deployment Ethereum non valido')
        if (pools.some(pool => pool.deploymentBlock > block)) throw new Error('Deployment immobili Ethereum in attesa della prima conferma')
        // I log servono soltanto alla scoperta; whitelist e saldi vengono letti via eth_call.
        if (discovery?.block !== undefined && (!Number.isSafeInteger(discovery.block) || discovery.block < first)) {
            throw new Error('Blocco scoperta Property non valido')
        }
        const scanned = discovery?.scannedBlock ?? discovery?.block
        if (scanned !== undefined && (!Number.isSafeInteger(scanned) || scanned < first ||
            (discovery?.block !== undefined && scanned < discovery.block))) throw new Error('Blocco scansione Property non valido')
        let pageSize = discovery?.pageSize ?? 2000
        if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 2000) throw new Error('Intervallo scoperta Property non valido')
        // Con una sola conferma la testa può cambiare: ricontrolla anche i 64 blocchi recenti.
        let scanStart = scanned === undefined ? first : Math.max(first, Math.min(scanned, block) - 63)
        // Alchemy espone lo storico ERC20 indicizzato: evita migliaia di intervalli da 10 blocchi
        // al primo accesso. L'indice suggerisce solo contratti; whitelist, legami e saldi restano on-chain.
        // API: https://www.alchemy.com/docs/data/transfers-api/transfers-endpoints/alchemy-get-asset-transfers
        // Anche una cache verificata può avere giorni di arretrato: non ripartire
        // con migliaia di pagine da dieci blocchi dopo una lunga pausa dell'app.
        const indexedStart = discovery?.block === undefined ? first : scanStart
        if (scope === 'portfolio' && (discovery?.block === undefined || block - scanStart + 1 > 256) &&
            ['eth-mainnet.g.alchemy.com', 'eth-sepolia.g.alchemy.com'].includes(url.hostname)) {
            try {
                const indexed = new Set<string>(), pages = new Set<string>()
                let pageKey: string | undefined
                do {
                    const result = await request('alchemy_getAssetTransfers', [{ fromBlock: '0x' + indexedStart.toString(16), toBlock: blockTag,
                        toAddress: address, category: ['erc20'], withMetadata: false, excludeZeroValue: true, maxCount: '0x3e8', order: 'asc',
                        ...(pageKey ? { pageKey } : {}) }])
                    if (!Array.isArray(result?.transfers) || result.transfers.length > 1000 ||
                        result.pageKey !== undefined && typeof result.pageKey !== 'string') throw new Error('Indice Property non valido')
                    for (const transfer of result.transfers) {
                        if (transfer.category !== 'erc20' || !isValidEthereumAddress(transfer.rawContract?.address ?? '') ||
                            !isValidEthereumAddress(transfer.to ?? '') || transfer.to.toLowerCase() !== address.toLowerCase() ||
                            !/^0x[0-9a-f]+$/i.test(transfer.blockNum ?? '') || BigInt(transfer.blockNum) < BigInt(indexedStart) ||
                            BigInt(transfer.blockNum) > BigInt(block)) throw new Error('Trasferimento indicizzato non valido')
                        indexed.add(transfer.rawContract.address.toLowerCase())
                    }
                    pageKey = result.pageKey || undefined
                    if (pageKey && pages.has(pageKey)) throw new Error('Paginazione Property non valida')
                    if (pageKey) pages.add(pageKey)
                } while (pageKey)
                if (controller.signal.aborted) throw new Error('Lettura Property annullata')
                for (const contract of indexed) candidates.add(contract)
                // Ricontrolla sempre i blocchi recenti via RPC, anche se l'indice non è ancora aggiornato.
                scanStart = Math.max(first, block - 63)
                if (discovery && scanStart > first) {
                    discovery.addresses = [...candidates]; discovery.scannedBlock = scanStart - 1; discovery.pageSize = pageSize
                    checkpoint?.(discovery)
                }
            } catch (error) {
                if (controller.signal.aborted) throw error
                // Un indice non disponibile non attesta uno storico vuoto: prosegui con i log ordinari.
            }
        }
        for (let start = scanStart; scope === 'portfolio' && start <= block;) {
            const end = Math.min(start + pageSize - 1, block)
            let logs
            try {
                logs = await request('eth_getLogs', [{ fromBlock: '0x' + start.toString(16),
                    toBlock: '0x' + end.toString(16), topics: [id('Transfer(address,address,uint256)'), null,
                        '0x' + ethereumAddressParameter(address)] }])
            } catch (error) {
                if (!(error instanceof PropertyLogRangeError) || end === start) throw error
                const requested = end - start + 1
                const maximum = error.maxBlocks
                pageSize = maximum && Number.isSafeInteger(maximum) && maximum > 0 && maximum < requested
                    ? maximum : Math.max(1, Math.floor(requested / 2))
                continue
            }
            if (!Array.isArray(logs)) throw new Error('Log Property non validi')
            if (logs.some(log => log.removed || !isValidEthereumAddress(log.address))) throw new Error('Log Property non valido')
            if (controller.signal.aborted) throw new Error('Lettura Property annullata')
            for (const log of logs) candidates.add(log.address.toLowerCase())
            // Conserva la pagina letta; i blocchi recenti vengono ricontrollati alla lettura successiva.
            if (discovery) {
                discovery.addresses = [...candidates]; discovery.scannedBlock = Math.max(discovery.block ?? end, end); discovery.pageSize = pageSize
                checkpoint?.(discovery)
            }
            start = end + 1
            if (start <= block) await pause(200)
        }
        const output: PropertySnapshot[] = []
        const accepted = new Set<string>()
        for (const pool of pools) {
            if (!isValidEthereumAddress(pool.address) || !pool.category) throw new Error('Deployment Ethereum non valido')
            const category = await call(pool.address, 'poolTAG')
            const tagAddress = await call(pool.address, 'TAG')
            if (category !== pool.category || !isValidEthereumAddress(tagAddress) ||
                await call(tagAddress, 'getTAG') !== category ||
                (await call(tagAddress, 'pool')).toLowerCase() !== pool.address.toLowerCase()) throw new Error('Collegamento TAG/pool o categoria incompatibile')
            if (funds) {
                const [balance, supply, value, decimals] = await Promise.all([
                    call(tagAddress, 'balanceOf', [address]), call(tagAddress, 'totalSupply'), call(tagAddress, 'getValue'), call(tagAddress, 'decimals')
                ])
                const snapshot = { address: tagAddress, pool: pool.address, tag: category,
                    balance: BigInt(balance), supply: BigInt(supply), value: BigInt(value), decimals: Number(decimals), block }
                fundValueUsd(snapshot)
                if (funds.some(fund => fund.address.toLowerCase() === tagAddress.toLowerCase())) throw new Error('TAG collegato a più pool')
                funds.push(snapshot)
            }
            for (const contract of [...candidates].sort()) {
                if (contract === tagAddress.toLowerCase()) continue
                if (!await call(pool.address, 'allowedProperties', [contract])) continue
                if (accepted.has(contract)) throw new Error('Property collegata a più pool')
                const tag = await call(contract, 'getTAG')
                if (tag !== category || (await call(contract, 'pool')).toLowerCase() !== pool.address.toLowerCase()) throw new Error('Categoria o collegamento Property incompatibile')
                accepted.add(contract)
                const [balance, supply, value, decimals] = await Promise.all([
                    call(contract, 'balanceOf', [address]), call(contract, 'totalSupply'), call(contract, 'getValue'), call(contract, 'decimals')
                ])
                const snapshot = { address: contract, tag, balance: BigInt(balance), supply: BigInt(supply), value: BigInt(value), decimals: Number(decimals), block }
                propertyValueUsd(snapshot)
                if (snapshot.balance > 0n) output.push(snapshot)
            }
        }
        // Il cursore dei saldi verificati avanza soltanto dopo una lettura completa.
        if (discovery && scope === 'portfolio') {
            discovery.addresses = [...candidates]; discovery.block = block; discovery.scannedBlock = block; discovery.pageSize = pageSize
            discovery.pending = false
            checkpoint?.(discovery)
        }
        return output
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort) }
}


// Riunisce snapshot compatibili dello stesso immobile senza duplicare le card.
export function mergePropertySnapshots(...accounts: PropertySnapshot[][]): PropertySnapshot[] {

    const result = new Map<string, PropertySnapshot>()
    for (const snapshot of accounts.flat()) {
        const previous = result.get(snapshot.address)
        if (previous && (previous.tag !== snapshot.tag || previous.supply !== snapshot.supply || previous.value !== snapshot.value)) {
            throw new Error('Valutazione Property cambiata: aggiorna il saldo')
        }
        const combined = { ...snapshot, balance: (previous?.balance ?? 0n) + snapshot.balance }
        propertyValueUsd(combined)
        result.set(snapshot.address, combined)
    }
    return [...result.values()]
}
