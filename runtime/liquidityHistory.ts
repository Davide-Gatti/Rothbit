import { add, decimalRatio, ratio, type Ratio } from '../frontend/walletSummary'
import { liquidityAbi, liquidityEuro, liquidityPosition, liquidityValue, type LiquiditySnapshot } from './liquidity'
import { conversionPool } from './propertyConversion'
import { ethereumChainId, validateEndpoint, type RothbitWalletConfig, type WalletNetwork } from './walletConfig'


export type LiquidityMovement = {
    block: number; hash: string; transaction: string; index: number; action: 'add' | 'remove'
    usdt: string; tag: string; shares: string; timestamp: number; euro: [string, string]
}
export type LiquidityHistory = { version: 1; block?: number; hash?: string; pageSize: number; movements: LiquidityMovement[] }
const verified = new WeakMap<LiquidityHistory, string>()
const hex = (value: number) => '0x' + value.toString(16)
const hash = (value: unknown): value is string => typeof value === 'string' && /^0x[0-9a-f]{64}$/i.test(value)


export function restoreLiquidityHistory(saved?: string): LiquidityHistory {

    try {
        const value = JSON.parse(saved ?? '')
        if (value.version !== 1 || !Number.isSafeInteger(value.block) || value.block < 0 || !hash(value.hash) ||
            !Number.isInteger(value.pageSize) || value.pageSize < 1 || value.pageSize > 2000 || !Array.isArray(value.movements)) throw new Error()
        for (const item of value.movements) {
            if (!Number.isSafeInteger(item.block) || item.block < 0 || item.block > value.block || !hash(item.hash) || !hash(item.transaction) ||
                !Number.isSafeInteger(item.index) || item.index < 0 || !['add', 'remove'].includes(item.action) ||
                ![item.usdt, item.tag, item.shares].every(number => typeof number === 'string' && /^\d+$/.test(number)) ||
                !Number.isSafeInteger(item.timestamp) || item.timestamp <= 0 || !Array.isArray(item.euro) || item.euro.length !== 2 ||
                !item.euro.every((number: unknown) => typeof number === 'string' && /^\d+$/.test(number)) || BigInt(item.euro[1]) === 0n) throw new Error()
        }
        return value
    } catch { return { version: 1, pageSize: 2000, movements: [] } }
}


// Ultima candela di un minuto già chiusa al momento dell'operazione; mai il cambio di oggi.
// Schema e limiti: https://docs.bitfinex.com/reference/rest-public-candles
export function historicalEuro(payload: unknown, timestamp: number): Ratio {

    const end = Math.floor(timestamp / 60000) * 60000 - 60000
    if (!Array.isArray(payload)) throw new Error('Cambio storico non disponibile')
    const rows = payload.filter(row => Array.isArray(row) && Number.isSafeInteger(row[0]) && row[0] <= end &&
        row[0] >= end - 86400000 && typeof row[2] === 'number' && Number.isFinite(row[2]) && row[2] > 0)
    rows.sort((a, b) => b[0] - a[0])
    if (!rows.length) throw new Error('Cambio storico non disponibile')
    const price = decimalRatio(rows[0][2])
    return ratio(price.denominator, price.numerator)
}


// Utile cumulativo in EUR: posizione attuale + ritiri storici - versamenti storici.
// La percentuale semplice rapporta l'utile a tutti i versamenti, senza annualizzazione.
export function liquidityReturn(snapshot: LiquiditySnapshot, movements: LiquidityMovement[], price: Ratio) {

    let shares = 0n, deposited = ratio(0n), withdrawn = ratio(0n), since: number | undefined
    const seen = new Set<string>()
    for (const item of [...movements].sort((a, b) => a.block - b.block || a.index - b.index)) {
        const key = item.transaction.toLowerCase() + ':' + item.index
        if (seen.has(key) || item.block > snapshot.block) throw new Error('Storico liquidità incoerente')
        seen.add(key)
        const amount = BigInt(item.shares), euro = ratio(BigInt(item.euro[0]), BigInt(item.euro[1]))
        if (amount <= 0n || euro.numerator < 0n) throw new Error('Movimento liquidità non valido')
        if (item.action === 'add') { shares += amount; deposited = add(deposited, euro); since ??= item.timestamp }
        else {
            if (amount > shares) throw new Error('Storico liquidità incompleto')
            shares -= amount; withdrawn = add(withdrawn, euro)
        }
    }
    if (shares !== snapshot.shares || deposited.numerator <= 0n) throw new Error('Storico liquidità incompleto')
    const position = liquidityPosition(snapshot)
    const current = liquidityEuro(liquidityValue(snapshot, position.usdt, position.tag), price)
    const gain = add(add(current, withdrawn), ratio(-deposited.numerator, deposited.denominator))
    const percent = ratio(gain.numerator * deposited.denominator * 100n, gain.denominator * deposited.numerator)
    return { gain, percent, deposited, withdrawn, since }
}


export async function readLiquidityHistory(snapshot: LiquiditySnapshot, network: WalletNetwork, configuration: RothbitWalletConfig,
    history: LiquidityHistory, checkpoint: (value: LiquidityHistory) => void, signal: AbortSignal, fetcher = fetch) {

    const deployed = conversionPool(network, snapshot.category, configuration)
    if (deployed.pool.toLowerCase() !== snapshot.pool.toLowerCase()) throw new Error('Pool non valida')
    const endpoint = validateEndpoint(configuration.ethereum?.provider ?? '').href
    let id = 0
    const pause = (delay: number) => new Promise<void>((resolve, reject) => {
        const cancel = () => { clearTimeout(timer); reject(new Error('Storico annullato')) }
        const timer = setTimeout(() => { signal.removeEventListener('abort', cancel); resolve() }, delay)
        signal.addEventListener('abort', cancel, { once: true }); if (signal.aborted) cancel()
    })
    const request = async (url: string, body?: unknown) => {
        for (let attempt = 0;; attempt++) {
            const controller = new AbortController(), cancel = () => controller.abort()
            signal.addEventListener('abort', cancel, { once: true }); if (signal.aborted) cancel()
            const timer = setTimeout(cancel, 15000)
            try {
                if (signal.aborted) throw new Error('Storico annullato')
                const response = await fetcher(url, { signal: controller.signal, redirect: 'error', ...(body ? {
                    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
                } : {}) })
                const value = await response.json()
                if ((response.status === 429 || value.error?.code === 429 || value.error?.code === -32005 && /rate|limit exceeded/i.test(value.error.message)) && attempt < 3) {
                    await pause(1000 * 2 ** attempt); continue
                }
                // Alcuni RPC segnalano un intervallo troppo ampio anche con HTTP 400.
                if (!response.ok && !(body && value.error)) throw new Error('Storico temporaneamente non disponibile')
                return value
            } finally { clearTimeout(timer); signal.removeEventListener('abort', cancel) }
        }
    }
    const rpc = async (method: string, params: unknown[]) => {
        const value = await request(endpoint, { jsonrpc: '2.0', id: ++id, method, params })
        if (value.error || value.result === undefined) {
            const error = new Error(value.error?.message ?? 'Storico non disponibile')
            throw error
        }
        return value.result
    }
    const blockAt = async (number: number) => {
        const block = await rpc('eth_getBlockByNumber', [hex(number), false])
        if (!hash(block?.hash) || block.number !== hex(number) || !/^0x[0-9a-f]+$/i.test(block.timestamp)) throw new Error('Blocco storico non disponibile')
        return block
    }
    if (BigInt(await rpc('eth_chainId', [])) !== BigInt(ethereumChainId(network))) throw new Error('Rete errata')
    if (snapshot.blockHash && (await blockAt(snapshot.block)).hash.toLowerCase() !== snapshot.blockHash.toLowerCase()) throw new Error('Blocco riorganizzato')
    if (history.block !== undefined && (history.block > snapshot.block || history.block < deployed.deploymentBlock ||
        (await blockAt(history.block)).hash.toLowerCase() !== history.hash?.toLowerCase())) {
        history = { version: 1, pageSize: history.pageSize, movements: [] }
    }
    const identity = JSON.stringify([network, endpoint, snapshot.account.toLowerCase(), snapshot.pool.toLowerCase(), snapshot.block, snapshot.blockHash, String(snapshot.shares)])
    if (history.block === snapshot.block && verified.get(history) === identity) return history
    const original = history
    const first = history.block === undefined ? deployed.deploymentBlock : Math.max(deployed.deploymentBlock, history.block - 63)
    let marketAt = 0
    const rates = new Map<number, Ratio>()
    const values = new Map<number, { timestamp: number; euro: Ratio; hash: string; value: bigint; supply: bigint }>()
    const events = [liquidityAbi.getEvent('LiquidityAdded')!.topicHash, liquidityAbi.getEvent('LiquidityRemoved')!.topicHash]
    const account = '0x' + snapshot.account.slice(2).toLowerCase().padStart(64, '0')
    const logsAt = (start: number, end: number) => rpc('eth_getLogs', [{ address: deployed.pool, fromBlock: hex(start), toBlock: hex(end), topics: [events, account] }])
    const scan = async (indexed?: Map<number, unknown>) => {
        history = original
        let movements = history.movements.filter(item => item.block < first)
        let pageSize = history.pageSize, lastCheckpoint = first - 1
        const candidates = [...(indexed?.keys() ?? [])].sort((a, b) => a - b)
        let cursor = 0
        const tail = Math.max(first, snapshot.block - 63)
        for (let start = indexed ? candidates[0] ?? tail : first; start <= snapshot.block;) {
            const candidate = !!indexed && cursor < candidates.length
            const end = candidate ? start : Math.min(snapshot.block, start + pageSize - 1)
            let logs: any
            try { logs = candidate ? indexed!.get(start) : await logsAt(start, end) }
            catch (error) {
                const message = error instanceof Error ? error.message : ''
                if (end === start || !/block range|blocks? range|range.*blocks?/i.test(message)) throw error
                const maximum = Number(/up to (?:a )?(\d+) block range/i.exec(message)?.[1])
                pageSize = maximum > 0 && maximum < pageSize ? maximum : Math.max(1, Math.floor(pageSize / 2))
                continue
            }
            if (!Array.isArray(logs)) throw new Error('Eventi liquidità non validi')
            const page: LiquidityMovement[] = []
            const seen = new Set(movements.map(item => item.transaction.toLowerCase() + ':' + item.index))
            for (const log of logs) {
                const number = Number(BigInt(log.blockNumber)), index = Number(BigInt(log.logIndex))
                const event = liquidityAbi.parseLog(log)
                if (log.removed || log.address?.toLowerCase() !== deployed.pool.toLowerCase() || !hash(log.blockHash) || !hash(log.transactionHash) ||
                    !Number.isSafeInteger(number) || number < start || number > end || !Number.isSafeInteger(index) || index < 0 ||
                    !event || !['LiquidityAdded', 'LiquidityRemoved'].includes(event.name) || event.args.user.toLowerCase() !== snapshot.account.toLowerCase()) throw new Error('Evento liquidità non valido')
                const key = log.transactionHash.toLowerCase() + ':' + index
                if (seen.has(key)) continue
                seen.add(key)
                if (event.args.liquidityAmount <= 0n || event.args.amountUSDT <= 0n || event.args.amountTAG <= 0n) throw new Error('Movimento liquidità non valido')
                let valuation = values.get(number)
                if (!valuation) {
                    const block = await blockAt(number), timestamp = Number(BigInt(block.timestamp)) * 1000
                    if (!Number.isSafeInteger(timestamp) || timestamp <= 0) throw new Error('Data operazione non valida')
                    const old = original.movements.find(item => item.block === number && item.hash.toLowerCase() === block.hash.toLowerCase())
                    const call = async (name: string) => liquidityAbi.decodeFunctionResult(name, await rpc('eth_call', [
                        { to: deployed.tag, data: liquidityAbi.encodeFunctionData(name) }, hex(number)]))[0] as bigint
                    const [value, supply] = await Promise.all([call('getValue'), call('totalSupply')])
                    let euro: Ratio
                    if (old) {
                        // Le valutazioni storiche già verificate vengono riusate per lo stesso blocco canonico.
                        const usd = liquidityValue({ ...snapshot, tagValue: value, tagSupply: supply }, BigInt(old.usdt), BigInt(old.tag))
                        euro = ratio(BigInt(old.euro[0]) * usd.denominator, BigInt(old.euro[1]) * usd.numerator)
                    } else if (rates.has(Math.floor(timestamp / 60000))) {
                        euro = rates.get(Math.floor(timestamp / 60000))!
                    } else {
                        if (Date.now() - marketAt < 2100) await pause(2100 - (Date.now() - marketAt))
                        marketAt = Date.now()
                        const endTime = Math.floor(timestamp / 60000) * 60000 - 60000
                        euro = historicalEuro(await request('https://api-pub.bitfinex.com/v2/candles/trade:1m:tEURUST/hist?limit=1&sort=-1&start=' +
                            (endTime - 86400000) + '&end=' + endTime), timestamp)
                    }
                    rates.set(Math.floor(timestamp / 60000), euro)
                    valuation = { timestamp, euro, value, supply, hash: block.hash }; values.set(number, valuation)
                }
                if (valuation.hash.toLowerCase() !== log.blockHash.toLowerCase()) throw new Error('Blocco riorganizzato')
                const euro = liquidityEuro(liquidityValue({ ...snapshot, tagValue: valuation.value, tagSupply: valuation.supply }, event.args.amountUSDT, event.args.amountTAG), valuation.euro)
                page.push({ block: number, hash: log.blockHash, transaction: log.transactionHash, index,
                    action: event.name === 'LiquidityAdded' ? 'add' : 'remove', usdt: String(event.args.amountUSDT), tag: String(event.args.amountTAG),
                    shares: String(event.args.liquidityAmount), timestamp: valuation.timestamp, euro: [String(euro.numerator), String(euro.denominator)] })
            }
            movements = [...movements, ...page]
            if (end - lastCheckpoint >= 100 || end === snapshot.block || page.length) {
                const block = await blockAt(end)
                if (end === snapshot.block && snapshot.blockHash && block.hash.toLowerCase() !== snapshot.blockHash.toLowerCase()) throw new Error('Blocco riorganizzato')
                history = { version: 1, block: end, hash: block.hash, pageSize, movements: [...movements] }
                if (!indexed && end !== snapshot.block) checkpoint(history)
                lastCheckpoint = end
            }
            if (candidate) { cursor++; start = candidates[cursor] ?? tail }
            else start = end + 1
            if (!candidate && start <= snapshot.block) await pause(100)
        }
        // Anche con zero eventi la ricostruzione deve spiegare esattamente le quote attuali.
        const shares = movements.reduce((sum, item) => sum + (item.action === 'add' ? 1n : -1n) * BigInt(item.shares), 0n)
        if (shares !== snapshot.shares) throw new Error('Storico liquidità incompleto')
        let balance = 0n
        for (const item of movements.sort((a, b) => a.block - b.block || a.index - b.index)) {
            balance += (item.action === 'add' ? 1n : -1n) * BigInt(item.shares)
            if (balance < 0n) throw new Error('Storico liquidità incompleto')
        }
        if (signal.aborted) throw new Error('Storico annullato')
        verified.set(history, identity)
        checkpoint(history)
        return history
    }

    // L'indice suggerisce blocchi; gli importi e le quote provengono soltanto dai log RPC.
    // https://www.alchemy.com/docs/data/transfers-api/transfers-endpoints/alchemy-get-asset-transfers
    if ((original.block === undefined || snapshot.block - first + 1 > 256) &&
        ['eth-mainnet.g.alchemy.com', 'eth-sepolia.g.alchemy.com'].includes(new URL(endpoint).hostname)) {
        try {
            const blocks = new Set<number>(), tail = Math.max(first, snapshot.block - 63)
            for (const [fromAddress, toAddress] of [[snapshot.account, deployed.pool], [deployed.pool, snapshot.account]]) {
                const pages = new Set<string>()
                let pageKey: string | undefined
                do {
                    const result = await rpc('alchemy_getAssetTransfers', [{ fromBlock: hex(first), toBlock: hex(snapshot.block),
                        fromAddress, toAddress, contractAddresses: [deployed.usdt], category: ['erc20'], withMetadata: false,
                        excludeZeroValue: true, maxCount: '0x3e8', order: 'asc', ...(pageKey ? { pageKey } : {}) }])
                    if (!Array.isArray(result?.transfers) || result.transfers.length > 1000 ||
                        result.pageKey !== undefined && typeof result.pageKey !== 'string') throw new Error('Indice liquidità non valido')
                    for (const item of result.transfers) {
                        if (item.category !== 'erc20' || item.from?.toLowerCase() !== fromAddress.toLowerCase() ||
                            item.to?.toLowerCase() !== toAddress.toLowerCase() || item.rawContract?.address?.toLowerCase() !== deployed.usdt.toLowerCase() ||
                            !hash(item.hash) || !/^0x[0-9a-f]+$/i.test(item.blockNum ?? '') ||
                            !/^0x[0-9a-f]+$/i.test(item.rawContract?.value ?? '') || BigInt(item.rawContract.value) <= 0n ||
                            BigInt(item.blockNum) < BigInt(first) || BigInt(item.blockNum) > BigInt(snapshot.block)) throw new Error('Trasferimento indicizzato non valido')
                        const number = Number(BigInt(item.blockNum))
                        if (number < tail) blocks.add(number)
                    }
                    pageKey = result.pageKey || undefined
                    if (pageKey && pages.has(pageKey)) throw new Error('Paginazione liquidità non valida')
                    if (pageKey) pages.add(pageKey)
                } while (pageKey)
            }
            const indexed = new Map<number, unknown>(), candidates = [...blocks]
            // Al massimo tre richieste contemporanee; valutazioni e cambio vengono letti dopo i log.
            for (let offset = 0; offset < candidates.length; offset += 3) {
                const batch = candidates.slice(offset, offset + 3)
                const results = await Promise.allSettled(batch.map(number => logsAt(number, number)))
                for (let index = 0; index < results.length; index++) {
                    const result = results[index]
                    if (result.status === 'rejected') throw result.reason
                    indexed.set(batch[index], result.value)
                }
            }
            return await scan(indexed)
        } catch (error) {
            if (signal.aborted) throw error
            values.clear()
            // Nessun checkpoint indicizzato parziale: riparte dalla cache RPC verificata.
        }
    }
    return scan()
}
