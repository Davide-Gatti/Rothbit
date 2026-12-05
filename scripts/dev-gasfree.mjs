import { spawn, spawnSync } from 'node:child_process'
import { readFile, mkdir, open, access } from 'node:fs/promises'
import { parseEnv } from 'node:util'
import { join } from 'node:path'


export async function readLocalEnv(path) {

    try { return parseEnv(await readFile(path, 'utf8')) }
    catch (error) { if (error.code === 'ENOENT') return {}; throw error }
}


// Solo sviluppo: il servizio resta disponibile anche dopo la chiusura di Metro.
export async function prepareGasfree(root, env, { fetcher = fetch, launch = spawn } = {}) {

    const endpoint = env.EXPO_PUBLIC_GASFREE_PROVIDER
    const url = endpoint ? new URL(endpoint) : null
    const local = !url || ['localhost', '127.0.0.1', '10.0.2.2', '[::1]'].includes(url.hostname)
    let probe = endpoint
    let token = env.EXPO_PUBLIC_GASFREE_ACCESS_TOKEN
    let server

    if (local) {
        server = await readLocalEnv(join(root, '.env.gasfree'))
        if (!server.GASFREE_API_KEY?.trim() || !server.GASFREE_API_SECRET?.trim() ||
            !server.GASFREE_PROXY_TOKEN || server.GASFREE_PROXY_TOKEN.length < 32) {
            throw new Error('Configurare le credenziali del backend in .env.gasfree prima di avviare lo sviluppo.')
        }
        const network = server.GASFREE_NETWORK ?? 'testnet'
        if (!['testnet', 'mainnet'].includes(network) || network !== (env.EXPO_PUBLIC_WALLET_NETWORK ?? 'testnet')) {
            throw new Error('La rete del backend GasFree deve coincidere con quella del wallet.')
        }
        const port = Number(server.GASFREE_PROXY_PORT ?? 8787)
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Porta GasFree non valida.')
        if ((server.GASFREE_PROXY_HOST ?? '127.0.0.1') !== '127.0.0.1') {
            throw new Error('Il backend di sviluppo deve ascoltare su 127.0.0.1.')
        }
        probe = 'http://127.0.0.1:' + port + '/' + (network === 'mainnet' ? 'tron' : 'nile')
        token = server.GASFREE_PROXY_TOKEN
        env = { ...env, EXPO_PUBLIC_GASFREE_PROVIDER: probe, EXPO_PUBLIC_GASFREE_ACCESS_TOKEN: token }
    } else if (url.protocol !== 'https:') {
        throw new Error('Il backend remoto richiede HTTPS.')
    }

    const request = () => fetcher(probe.replace(/\/+$/, '') + '/api/v1/config/provider/all', {
        headers: { Accept: 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        signal: AbortSignal.timeout(20000), redirect: 'error'
    })

    let response
    try { response = await request() }
    catch (error) {
        // Non avvia un secondo server se il primo risponde lentamente o rifiuta l'accesso.
        if (!local || error.cause?.code !== 'ECONNREFUSED') {
            throw new Error('Backend GasFree non raggiungibile durante l’avvio dello sviluppo.')
        }
        await mkdir(join(root, '.expo'), { recursive: true })
        const log = await open(join(root, '.expo/gasfree.log'), 'a', 0o600)
        try {
            const child = launch(process.execPath, ['backend/startGasfreeProxy.mjs'], {
                cwd: root, env: { ...process.env, ...server }, detached: true,
                stdio: ['ignore', log.fd, log.fd]
            })
            await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject) })
            child.unref()
        } finally { await log.close() }
        for (let attempt = 0; attempt < 30; attempt++) {
            await new Promise(resolve => setTimeout(resolve, 100))
            try { response = await request(); break }
            catch (error) {
                if (error.cause?.code !== 'ECONNREFUSED') break
            }
        }
    }
    if (!response?.ok) throw new Error('Backend GasFree non pronto' + (response ? ': HTTP ' + response.status : '') + '. Controllare .expo/gasfree.log.')
    const payload = await response.json()
    const providers = payload?.data?.providers
    if (payload?.code !== 200 || !Array.isArray(providers) || !providers.length ||
        providers.some(provider => !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(provider?.address ?? ''))) {
        throw new Error('Il backend GasFree non ha restituito provider validi.')
    }
    const addresses = [...new Set(providers.map(provider => provider.address))]
    const chosen = env.EXPO_PUBLIC_GASFREE_SERVICE_PROVIDER
    if (chosen ? !addresses.includes(chosen) : addresses.length !== 1) {
        throw new Error('Configurare un service provider presente nella risposta del backend.')
    }
    // Indirizzo pubblico verificato all'avvio: il wallet non dipende da una seconda scoperta.
    return { ...env, EXPO_PUBLIC_GASFREE_SERVICE_PROVIDER: chosen ?? addresses[0] }
}


export async function connectAndroid(env, { run = spawnSync } = {}) {

    const ports = [...new Set([env.EXPO_PUBLIC_GASFREE_PROVIDER, env.EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT]
        .filter(Boolean).map(endpoint => new URL(endpoint))
        .filter(url => ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
        .map(url => 'tcp:' + (url.port || (url.protocol === 'https:' ? '443' : '80'))))]
    if (!ports.length) return
    const candidates = [
        process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT,
        process.env.HOME ? join(process.env.HOME, 'Android/Sdk') : null
    ].filter(Boolean).map(root => join(root, 'platform-tools/adb'))
    let adb = 'adb'
    for (const path of candidates) {
        try { await access(path); adb = path; break } catch {}
    }
    const devices = run(adb, ['devices'], { encoding: 'utf8' })
    if (devices.error || devices.status !== 0) throw new Error('ADB non disponibile per collegare il backend locale ad Android.')
    const connected = devices.stdout.split('\n').map(line => line.match(/^(\S+)\s+device$/)?.[1]).filter(Boolean)
    for (const serial of connected) for (const port of ports) {
        const result = run(adb, ['-s', serial, 'reverse', port, port], { encoding: 'utf8' })
        if (result.error || result.status !== 0) throw new Error('Impossibile collegare il backend locale al dispositivo Android.')
    }
}
