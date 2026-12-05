import { createHash } from 'node:crypto'


const ethereumKeys = ['EXPO_PUBLIC_WALLET_NETWORK', 'EXPO_PUBLIC_ETHEREUM_PROXY_URL', 'EXPO_PUBLIC_ETHEREUM_ACCESS_TOKEN']
const moonpayKeys = ['EXPO_PUBLIC_MOONPAY_API_KEY', 'EXPO_PUBLIC_MOONPAY_ENVIRONMENT',
    'EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT', 'EXPO_PUBLIC_MOONPAY_ACCESS_TOKEN']
const publicKeys = [...ethereumKeys, ...moonpayKeys]
const entryPoint = '0x0000000071727De22E5E9d8BAf0edAc6f37da032'
const address = value => /^0x[0-9a-fA-F]{40}$/.test(value ?? '') && !/^0x0{40}$/.test(value)


export function androidBundleInputScript(fingerprint) {

    if (!/^[a-f0-9]{64}$/.test(fingerprint)) throw new Error('Digest della configurazione APK non valido')
    return `gradle.projectsEvaluated {
    def app = gradle.rootProject.findProject(':app')
    if (app == null) return
    app.tasks.named('createBundleReleaseJsAndAssets').configure {
        inputs.property('rothbitPublicConfiguration', '${fingerprint}')
        extraPackagerArgs.add('--reset-cache')
    }
}
`
}


export function remoteAndroidEndpoint(value) {

    let url
    try { url = new URL(value) } catch { throw new Error('Configurare il servizio Ethereum HTTPS online prima di creare l’APK') }
    const host = url.hostname.toLowerCase()
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
        ['localhost', '[::1]', '[::]', '0.0.0.0'].includes(host) || host.endsWith('.localhost') || host.endsWith('.local') ||
        /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ||
        /^\[(?:fc|fd|fe80:|::ffff:)/.test(host)) {
        throw new Error('L’APK autonomo richiede un servizio HTTPS online, raggiungibile senza il computer')
    }
    return url.href.replace(/\/+$/, '')
}


export async function verifyAndroidApkConfig(settings, { fetcher = fetch, timeoutMs = 60000, requireMoonpay = false } = {}) {

    if (Object.keys(settings).some(key => !publicKeys.includes(key))) throw new Error('Il file APK deve contenere solo la configurazione pubblica Ethereum prevista')
    if (ethereumKeys.some(key => !settings[key])) throw new Error('Completare .env.android con il collegamento Ethereum online prima di creare l’APK')
    if (settings.EXPO_PUBLIC_WALLET_NETWORK !== 'testnet') throw new Error('Questa build privata è riservata alla rete di test Sepolia')
    const endpoint = remoteAndroidEndpoint(settings.EXPO_PUBLIC_ETHEREUM_PROXY_URL)
    const token = settings.EXPO_PUBLIC_ETHEREUM_ACCESS_TOKEN
    if (typeof token !== 'string' || token.length < 32 || /\s/.test(token)) throw new Error('Configurare il token di accesso al servizio Ethereum')
    const response = await fetcher(endpoint + '/health', {
        headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(timeoutMs), redirect: 'error'
    })
    if (!response.ok) throw new Error('Servizio Ethereum non verificato o accesso negato: HTTP ' + response.status)
    const config = await response.json()
    if (config.chainId !== 11155111 || config.verified !== true || config.decimals !== 6 ||
        config.entryPoint?.toLowerCase() !== entryPoint.toLowerCase() ||
        !address(config.paymasterAddress) || !address(config.usdtAddress)) {
        throw new Error('Rete, EntryPoint, paymaster o token di test non verificati: APK non creato')
    }
    remoteAndroidEndpoint(config.provider)
    if (requireMoonpay || moonpayKeys.some(key => key in settings)) {
        if (moonpayKeys.some(key => !settings[key])) throw new Error('Completare .env.android con il collegamento MoonPay online')
        const signing = new URL(remoteAndroidEndpoint(settings.EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT))
        const access = settings.EXPO_PUBLIC_MOONPAY_ACCESS_TOKEN
        if (signing.pathname !== '/sign' || settings.EXPO_PUBLIC_MOONPAY_ENVIRONMENT !== 'sandbox' ||
            !/^pk_test_[a-zA-Z0-9]+$/.test(settings.EXPO_PUBLIC_MOONPAY_API_KEY) ||
            typeof access !== 'string' || access.length < 32 || /\s/.test(access)) throw new Error('Configurazione MoonPay sandbox non valida')
        const health = await fetcher(new URL('/health', signing).href, {
            headers: { Authorization: 'Bearer ' + access }, signal: AbortSignal.timeout(timeoutMs), redirect: 'error'
        })
        if (!health.ok) throw new Error('Servizio MoonPay non verificato: HTTP ' + health.status)
        const moonpay = await health.json()
        if (moonpay.ipMatching !== true || moonpay.environment !== 'sandbox' || moonpay.walletNetwork !== 'testnet' ||
            moonpay.apiKey !== settings.EXPO_PUBLIC_MOONPAY_API_KEY) throw new Error('Chiave, ambiente o rete MoonPay non verificati')
    }
    const env = { ...settings, EXPO_PUBLIC_ETHEREUM_PROXY_URL: endpoint }
    const fingerprint = createHash('sha256').update(JSON.stringify(env)).digest('hex')
    return { env, fingerprint }
}
