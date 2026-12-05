import { writeFile } from 'node:fs/promises'
import { readLocalEnv } from './dev-ethereum.mjs'
import { loadTypescript } from '../tests/helpers/load-typescript.mjs'


// Sola lettura: il report contiene conteggi e durata, mai URL RPC o credenziali.
const { sepoliaITA03A: deployed, localEthereumPools } = await loadTypescript(new URL('../runtime/ethereumDeployments.ts', import.meta.url))
const { liquidityAbi, readLiquiditySnapshot } = await loadTypescript(new URL('../runtime/liquidity.ts', import.meta.url))
const { readLiquidityHistory, restoreLiquidityHistory, liquidityReturn } = await loadTypescript(new URL('../runtime/liquidityHistory.ts', import.meta.url))
const { ratio } = await loadTypescript(new URL('../frontend/walletSummary.ts', import.meta.url))
let stage = 'configurazione'
try {
    const env = await readLocalEnv(new URL('../.env.android', import.meta.url))
    const response = await fetch(env.EXPO_PUBLIC_ETHEREUM_PROXY_URL + '/health', {
        headers: { Authorization: 'Bearer ' + env.EXPO_PUBLIC_ETHEREUM_ACCESS_TOKEN }, signal: AbortSignal.timeout(60000) })
    if (!response.ok) throw new Error()
    const ethereum = await response.json()
    ethereum.pools = localEthereumPools('testnet')
    const config = { ethereum }
    const rpc = async (method, params) => {
        const response = await fetch(ethereum.provider, { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15000) })
        const data = await response.json()
        if (!response.ok || data.error) throw new Error()
        return data.result
    }
    // Individua un account da un evento pubblico, senza leggere la custodia dell'utente.
    stage = 'scoperta account'
    const transfers = await rpc('alchemy_getAssetTransfers', [{ fromBlock: '0x' + deployed.deploymentBlock.toString(16),
        toAddress: deployed.pool, contractAddresses: [deployed.usdt], category: ['erc20'], maxCount: '0x3e8', order: 'asc', excludeZeroValue: true }])
    let account
    for (const transfer of transfers.transfers) {
        const logs = await rpc('eth_getLogs', [{ address: deployed.pool, fromBlock: transfer.blockNum, toBlock: transfer.blockNum,
            topics: [[liquidityAbi.getEvent('LiquidityAdded').topicHash]] }])
        if (logs.length) { account = liquidityAbi.parseLog(logs[0]).args.user; break }
    }
    if (!account) throw new Error()
    stage = 'snapshot'
    const snapshot = await readLiquiditySnapshot('testnet', account, deployed.category, config)
    const measure = async saved => {
        const requests = {}, started = Date.now()
        const fetcher = async (url, options) => {
            const method = options?.body ? JSON.parse(options.body).method : 'historicalEuro'
            requests[method] = (requests[method] ?? 0) + 1
            return fetch(url, options)
        }
        const history = await readLiquidityHistory(snapshot, 'testnet', config, saved, () => {}, new AbortController().signal, fetcher)
        // Esegue anche il controllo sequenziale delle quote e la formula del rendimento.
        if (history.movements.length) liquidityReturn(snapshot, history.movements, ratio(1n))
        return { history, report: { elapsedMs: Date.now() - started, requests, movements: history.movements.length } }
    }
    stage = 'storico iniziale'
    const initial = await measure(restoreLiquidityHistory())
    stage = 'ripresa cache'
    const cached = await measure(restoreLiquidityHistory(JSON.stringify(initial.history)))
    const identical = await measure(cached.history)
    const report = { network: 'sepolia', block: snapshot.block, blocks: snapshot.block - deployed.deploymentBlock + 1,
        account, shares: String(snapshot.shares), initial: initial.report, cached: cached.report, identical: identical.report,
        verifiedAt: new Date().toISOString(), transactionsSent: 0 }
    await writeFile(new URL('../.expo/apk/liquidity-history-0.1.12.json', import.meta.url), JSON.stringify(report, null, 2) + '\n')
    console.log(JSON.stringify(report))
} catch (error) {
    console.error('Fase: ' + stage + '; tipo: ' + error.name)
    console.error('Verifica storico non completata; nessuna transazione inviata. Dettagli RPC omessi per proteggere le credenziali.')
    process.exitCode = 1
}
