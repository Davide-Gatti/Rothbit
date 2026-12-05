import { spawn } from 'node:child_process'
import { mkdir, open } from 'node:fs/promises'
import { join } from 'node:path'
import { readLocalEnv } from './dev-ethereum.mjs'
import { createMoonpayServer } from '../backend/moonpayServer.mjs'


export async function prepareMoonpay(root, env, { fetcher = fetch, launch = spawn } = {}) {

    let endpoint = env.EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT
    let url
    try { url = endpoint ? new URL(endpoint) : null }
    catch { throw new Error('Endpoint MoonPay non valido.') }
    const local = !url || ['localhost', '127.0.0.1', '10.0.2.2', '[::1]'].includes(url.hostname)
    let server
    if (local) {
        server = await readLocalEnv(join(root, '.env.moonpay'))
        if (!server.MOONPAY_API_KEY || !server.MOONPAY_API_SECRET || !server.MOONPAY_ACCESS_TOKEN) {
            console.log('MoonPay non configurato; wallet disponibile.'); return env
        }
        const environment = server.MOONPAY_ENVIRONMENT ?? 'sandbox'
        const network = server.MOONPAY_WALLET_NETWORK ?? 'testnet'
        const validation = createMoonpayServer({
            apiKey: server.MOONPAY_API_KEY, apiSecret: server.MOONPAY_API_SECRET,
            accessToken: server.MOONPAY_ACCESS_TOKEN, environment, walletNetwork: network
        })
        validation.close()
        if (network !== (env.EXPO_PUBLIC_WALLET_NETWORK ?? 'testnet')) {
            throw new Error('La rete del backend MoonPay deve coincidere con quella del wallet.')
        }
        const port = Number(server.MOONPAY_PORT ?? 8788)
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Porta MoonPay non valida.')
        if ((server.MOONPAY_HOST ?? '127.0.0.1') !== '127.0.0.1') throw new Error('Il backend di sviluppo deve ascoltare su 127.0.0.1.')
        endpoint = 'http://127.0.0.1:' + port + '/sign'
        env = { ...env, EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT: endpoint,
            EXPO_PUBLIC_MOONPAY_API_KEY: server.MOONPAY_API_KEY,
            EXPO_PUBLIC_MOONPAY_ACCESS_TOKEN: server.MOONPAY_ACCESS_TOKEN,
            EXPO_PUBLIC_MOONPAY_ENVIRONMENT: environment }
        url = new URL(endpoint)
    }
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/sign' ||
        (!local && url.protocol !== 'https:')) throw new Error('Endpoint firma MoonPay non valido.')
    const environment = env.EXPO_PUBLIC_MOONPAY_ENVIRONMENT
    const network = env.EXPO_PUBLIC_WALLET_NETWORK ?? 'testnet'
    if (!['sandbox', 'production'].includes(environment) ||
        !new RegExp('^pk_' + (environment === 'sandbox' ? 'test' : 'live') + '_[a-zA-Z0-9]+$').test(env.EXPO_PUBLIC_MOONPAY_API_KEY ?? '') ||
        !['testnet', 'mainnet'].includes(network) || (environment === 'production' && network !== 'mainnet') ||
        (env.EXPO_PUBLIC_MOONPAY_ACCESS_TOKEN?.length ?? 0) < 32) throw new Error('Configurazione pubblica MoonPay non valida.')
    const request = () => fetcher(new URL('/health', endpoint).toString(), {
        headers: { Accept: 'application/json', Authorization: 'Bearer ' + env.EXPO_PUBLIC_MOONPAY_ACCESS_TOKEN },
        signal: AbortSignal.timeout(15000), redirect: 'error'
    })
    let response
    try { response = await request() }
    catch (error) {
        if (!local || error.cause?.code !== 'ECONNREFUSED') throw new Error('Backend MoonPay non raggiungibile durante l’avvio.')
        await mkdir(join(root, '.expo'), { recursive: true })
        const log = await open(join(root, '.expo/moonpay.log'), 'a', 0o600)
        try {
            const child = launch(process.execPath, ['backend/startMoonpayServer.mjs'], {
                cwd: root, env: { ...process.env, ...server }, detached: true, stdio: ['ignore', log.fd, log.fd]
            })
            await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject) })
            child.unref()
        } finally { await log.close() }
        for (let attempt = 0; attempt < 30; attempt++) {
            await new Promise(resolve => setTimeout(resolve, 100))
            try { response = await request(); break }
            catch (error) { if (error.cause?.code !== 'ECONNREFUSED') break }
        }
    }
    if (!response?.ok) throw new Error('Backend MoonPay non pronto' + (response ? ': HTTP ' + response.status : '') + '. Controllare .expo/moonpay.log.')
    let health
    try { health = await response.json() } catch { throw new Error('Risposta del backend MoonPay non valida.') }
    if (health?.ipMatching !== true || health?.environment !== environment || health?.walletNetwork !== network || health?.apiKey !== env.EXPO_PUBLIC_MOONPAY_API_KEY) {
        throw new Error('Chiave pubblica, ambiente o rete del backend MoonPay incoerenti; riavviare il server.')
    }
    return env
}
