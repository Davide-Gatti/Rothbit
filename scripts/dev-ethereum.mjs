import { spawn, spawnSync } from 'node:child_process'
import { readFile, mkdir, open, access } from 'node:fs/promises'
import { join } from 'node:path'


export async function readLocalEnv(path) {

    try {
        const source = await readFile(path, 'utf8')
        return Object.fromEntries(source.split(/\r?\n/).filter(line => /^\s*[A-Z][A-Z0-9_]*=/.test(line)).map(line => {
            const split = line.indexOf('=')
            return [line.slice(0, split).trim(), line.slice(split + 1).trim().replace(/^(['"])(.*)\1$/, '$2')]
        }))
    } catch (error) { if (error.code === 'ENOENT') return {}; throw error }
}


export async function prepareEthereum(root, env, { fetcher = fetch, launch = spawn } = {}) {

    let endpoint = env.EXPO_PUBLIC_ETHEREUM_PROXY_URL
    let token = env.EXPO_PUBLIC_ETHEREUM_ACCESS_TOKEN
    const url = endpoint ? new URL(endpoint) : null
    const local = !url || ['localhost', '127.0.0.1', '10.0.2.2', '[::1]'].includes(url.hostname)
    let server
    if (local) {
        server = await readLocalEnv(join(root, '.env.ethereum'))
        // La configurazione Ethereum mancante lascia disponibili custodia e Bitcoin.
        if (!server.PIMLICO_API_KEY || !server.ETHEREUM_RPC_URL || !server.ETHEREUM_PAYMASTER_ADDRESS ||
            !server.ETHEREUM_PROXY_TOKEN || (server.ETHEREUM_CHAIN_ID !== '1' && !server.ETHEREUM_TEST_USDT_ADDRESS)) {
            console.log('Configurazione Ethereum mancante; wallet locale e Bitcoin disponibili.')
            return env
        }
        if (Number(server.ETHEREUM_CHAIN_ID ?? 11155111) !== ((env.EXPO_PUBLIC_WALLET_NETWORK ?? 'testnet') === 'mainnet' ? 1 : 11155111)) throw new Error('Rete backend Ethereum diversa dal wallet')
        const port = Number(server.ETHEREUM_PROXY_PORT ?? 8787)
        if (!Number.isInteger(port) || port < 1 || port > 65535 || (server.ETHEREUM_PROXY_HOST ?? '127.0.0.1') !== '127.0.0.1') throw new Error('Indirizzo backend locale non valido')
        endpoint = 'http://127.0.0.1:' + port
        token = server.ETHEREUM_PROXY_TOKEN
        env = { ...env, EXPO_PUBLIC_ETHEREUM_PROXY_URL: endpoint, EXPO_PUBLIC_ETHEREUM_ACCESS_TOKEN: token }
    } else if (url.protocol !== 'https:') throw new Error('Backend remoto HTTPS richiesto')
    const request = () => fetcher(endpoint.replace(/\/+$/, '') + '/health', {
        headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(15000), redirect: 'error'
    })
    let response
    try { response = await request() }
    catch (error) {
        if (!local || error.cause?.code !== 'ECONNREFUSED') {
            console.log('Ethereum non raggiungibile; Bitcoin disponibile.')
            return env
        }
        await mkdir(join(root, '.expo'), { recursive: true })
        const log = await open(join(root, '.expo/ethereum.log'), 'a', 0o600)
        try {
            const child = launch(process.execPath, ['backend/startEthereumProxy.mjs'], { cwd: root,
                env: { ...process.env, ...server }, detached: true, stdio: ['ignore', log.fd, log.fd] })
            await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject) })
            child.unref()
        } finally { await log.close() }
        for (let attempt = 0; attempt < 30; attempt++) {
            await new Promise(resolve => setTimeout(resolve, 100))
            try { response = await request(); break } catch {}
        }
    }
    if (!response?.ok) console.log('Ethereum non pronto; controllare .expo/ethereum.log. Bitcoin disponibile.')
    return env
}


export async function connectAndroid(env, { run = spawnSync } = {}) {

    const ports = [...new Set([env.EXPO_PUBLIC_ETHEREUM_PROXY_URL, env.EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT]
        .filter(Boolean).map(endpoint => new URL(endpoint))
        .filter(url => ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
        .map(url => 'tcp:' + (url.port || (url.protocol === 'https:' ? '443' : '80'))))]
    if (!ports.length) return
    const candidates = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT,
        process.env.HOME ? join(process.env.HOME, 'Android/Sdk') : null].filter(Boolean).map(root => join(root, 'platform-tools/adb'))
    let adb = 'adb'
    for (const path of candidates) { try { await access(path); adb = path; break } catch {} }
    const devices = run(adb, ['devices'], { encoding: 'utf8', timeout: 5000 })
    if (devices.error || devices.status !== 0) throw new Error('ADB non disponibile')
    const connected = devices.stdout.split('\n').map(line => line.match(/^(\S+)\s+device$/)?.[1]).filter(Boolean)
    for (const serial of connected) for (const port of ports) {
        const result = run(adb, ['-s', serial, 'reverse', port, port], { encoding: 'utf8', timeout: 5000 })
        if (result.error || result.status !== 0) throw new Error('Collegamento ADB non riuscito')
    }
}


// Expo e le riconnessioni possono rimuovere gli inoltri dopo il primo collegamento.
export function keepAndroidConnected(env, { connect = connectAndroid, schedule = setInterval, cancel = clearInterval } = {}) {

    let running = false
    let stopped = false
    const check = async () => {
        if (running || stopped) return
        running = true
        try { await connect(env) }
        catch {} // L'avvio segnala gli errori; una disconnessione temporanea viene riprovata.
        finally { running = false }
    }
    const timer = schedule(check, 5000)
    timer.unref?.()
    return () => { stopped = true; cancel(timer) }
}
