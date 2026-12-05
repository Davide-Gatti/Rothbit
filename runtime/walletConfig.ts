import type { WdkConfigs } from '@tetherto/wdk-react-native-core'
import type { BtcWalletConfig } from '@tetherto/wdk-wallet-btc'
import { isValidEthereumAddress } from '../frontend/ethereumAddress'


export type WalletNetwork = 'mainnet' | 'testnet'
type BitcoinClient = Extract<NonNullable<BtcWalletConfig['client']>, { type: string }>
export type EthereumPool = { address: string; deploymentBlock: number; category: string }
export type RothbitWalletConfig = {
    moonpay?: { apiKey: string; environment: 'sandbox' | 'production'; signingEndpoint: string; accessToken: string }
    bitcoin?: { client?: BitcoinClient | BitcoinClient[]; bip?: 44 | 84; transactionMaxFee?: bigint }
    ethereum?: {
        provider?: string; proxyUrl?: string; proxyAccessToken?: string
        chainId?: number; bundlerUrl?: string; paymasterUrl?: string
        paymasterAddress?: string; usdtAddress?: string; pools?: EthereumPool[]
    }
}
export const MAINNET_USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7'
export const ENTRYPOINT_V07 = '0x0000000071727De22E5E9d8BAf0edAc6f37da032'
export class EthereumConfigurationPendingError extends Error {}
export const ethereumChainId = (network: WalletNetwork) => network === 'mainnet' ? 1 : 11155111


export function validateEndpoint(endpoint: string): URL {

    const url = new URL(endpoint)
    if (url.username || url.password || url.search || url.hash ||
        !['https:', 'http:'].includes(url.protocol) ||
        (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]', '10.0.2.2'].includes(url.hostname))) {
        throw new Error('Endpoint Ethereum non valido: il servizio remoto richiede HTTPS')
    }
    return url
}


export function buildWalletConfig(network: WalletNetwork, config: RothbitWalletConfig = {}) {

    const mainnet = network === 'mainnet'
    const wdkConfigs: WdkConfigs = { networks: { bitcoin: { blockchain: 'bitcoin', config: {
        network: mainnet ? 'bitcoin' : 'testnet', bip: config.bitcoin?.bip ?? 84,
        client: config.bitcoin?.client ?? { type: 'electrum', clientConfig: {
            host: 'electrum.blockstream.info', port: mainnet ? 50002 : 60002, protocol: 'tls'
        } }, transactionMaxFee: config.bitcoin?.transactionMaxFee?.toString()
    } } } }
    let error: Error | null = null
    try {
        if (!['mainnet', 'testnet'].includes(network)) throw new Error('Rete wallet non supportata')
        if (config.bitcoin?.transactionMaxFee !== undefined &&
            (typeof config.bitcoin.transactionMaxFee !== 'bigint' || config.bitcoin.transactionMaxFee < 0n)) throw new Error('Commissione Bitcoin non valida')
        const ethereum = config.ethereum
        if (!ethereum?.proxyUrl || !ethereum.proxyAccessToken || ethereum.proxyAccessToken.length < 32) {
            throw new EthereumConfigurationPendingError('Configurazione Ethereum mancante: impostare il proxy Pimlico autenticato')
        }
        validateEndpoint(ethereum.proxyUrl)
        if ('apiKey' in ethereum || 'pimlicoApiKey' in ethereum) throw new Error('La chiave Pimlico deve restare sul server')
        if (!ethereum.provider || !ethereum.paymasterAddress || !ethereum.usdtAddress) {
            throw new EthereumConfigurationPendingError('Configurazione pubblica Ethereum da verificare')
        }
        validateEndpoint(ethereum.provider)
        if (ethereum.chainId !== ethereumChainId(network) || !isValidEthereumAddress(ethereum.paymasterAddress) ||
            !isValidEthereumAddress(ethereum.usdtAddress) || (mainnet && ethereum.usdtAddress.toLowerCase() !== MAINNET_USDT.toLowerCase())) {
            throw new Error('Rete, paymaster o token USDT Ethereum incompatibili')
        }
        for (const pool of ethereum.pools ?? []) {
            if (!isValidEthereumAddress(pool.address) || !Number.isSafeInteger(pool.deploymentBlock) || pool.deploymentBlock < 0 || !pool.category) {
                throw new Error('Deployment immobili Ethereum non valido')
            }
        }
        const base = ethereum.proxyUrl.replace(/\/+$/, '')
        const headers = { Authorization: 'Bearer ' + ethereum.proxyAccessToken }
        wdkConfigs.networks.ethereum = { blockchain: 'ethereum', config: {
            chainId: ethereum.chainId, provider: ethereum.provider,
            bundlerUrl: base + '/pimlico/bundler', paymasterUrl: base + '/pimlico/paymaster',
            bundlerHeaders: headers, paymasterHeaders: headers,
            paymasterAddress: ethereum.paymasterAddress, paymasterToken: { address: ethereum.usdtAddress },
            safeModulesVersion: '0.3.0', isSponsored: false, useNativeCoins: false
        } }
    } catch (cause) { error = cause instanceof Error ? cause : new Error(String(cause)) }
    const moonpayError = validateMoonpayConfig(network, config.moonpay)
    if (config.moonpay && !moonpayError) {
        wdkConfigs.protocols = {}
        for (const blockchain of Object.keys(wdkConfigs.networks)) {
            wdkConfigs.protocols['moonpay_' + blockchain] = { blockchain, protocolName: 'moonpay', config: {
                ...config.moonpay, walletNetwork: network, chainId: ethereumChainId(network),
                ethereumProxyUrl: config.ethereum?.proxyUrl, proxyAccessToken: config.ethereum?.proxyAccessToken,
                usdtAddress: config.ethereum?.usdtAddress
            } }
        }
    }
    return { wdkConfigs, error, moonpayError }
}


export async function resolveWalletConfig(network: WalletNetwork, config: RothbitWalletConfig = {},
    { fetcher = fetch, signal, timeoutMs = 15000 }: { fetcher?: typeof fetch; signal?: AbortSignal; timeoutMs?: number; verifyConnection?: boolean } = {}) {

    if (!config.ethereum?.proxyUrl || !config.ethereum.proxyAccessToken || config.ethereum.proxyAccessToken.length < 32) {
        throw new EthereumConfigurationPendingError('Configurazione Ethereum mancante: impostare il proxy Pimlico autenticato')
    }
    const base = validateEndpoint(config.ethereum.proxyUrl).href.replace(/\/+$/, '')
    const controller = new AbortController()
    const abort = () => controller.abort()
    if (signal?.aborted) abort()
    signal?.addEventListener('abort', abort, { once: true })
    const timer = setTimeout(abort, timeoutMs)
    try {
        const response = await fetcher(base + '/config', { headers: {
            Authorization: 'Bearer ' + config.ethereum.proxyAccessToken
        }, signal: controller.signal, redirect: 'error' })
        if (!response.ok) throw new Error('Configurazione Ethereum HTTP ' + response.status)
        const publicConfig = await response.json()
        if (publicConfig.chainId !== ethereumChainId(network) || publicConfig.entryPoint?.toLowerCase() !== ENTRYPOINT_V07.toLowerCase() ||
            publicConfig.decimals !== 6 || publicConfig.verified !== true) throw new Error('Configurazione Ethereum non verificata o rete incompatibile')
        for (const field of ['provider', 'paymasterAddress', 'usdtAddress', 'chainId'] as const) {
            const expected = config.ethereum[field]
            if (expected !== undefined && String(expected).toLowerCase() !== String(publicConfig[field]).toLowerCase()) throw new Error('Configurazione Ethereum cambiata: ' + field)
        }
        const resolvedConfig = { ...config, ethereum: { ...config.ethereum, provider: publicConfig.provider,
            paymasterAddress: publicConfig.paymasterAddress, usdtAddress: publicConfig.usdtAddress, chainId: publicConfig.chainId } }
        const result = buildWalletConfig(network, resolvedConfig)
        if (result.error) throw result.error
        return { ...result, resolvedConfig }
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort) }
}


export function validateMoonpayConfig(network: WalletNetwork, config: RothbitWalletConfig['moonpay']): Error | null {

    if (!config) return new Error('Configura MoonPay per acquistare in euro')
    try {
        if (Object.keys(config).some(key => !['apiKey', 'environment', 'signingEndpoint', 'accessToken'].includes(key))) {
            throw new Error('Configurazione MoonPay: parametri non consentiti')
        }
        if ('apiSecret' in config || 'secret' in config || 'secretKey' in config) {
            throw new Error('Il Secret MoonPay deve restare sul backend')
        }
        if (!['sandbox', 'production'].includes(config.environment) ||
            !new RegExp('^pk_' + (config.environment === 'sandbox' ? 'test' : 'live') + '_[a-zA-Z0-9]+$').test(config.apiKey)) {
            throw new Error('Chiave pubblica e ambiente MoonPay incompatibili')
        }
        if (config.environment === 'production' && network !== 'mainnet') {
            throw new Error('MoonPay production richiede un wallet mainnet')
        }
        const endpoint = new URL(config.signingEndpoint)
        if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
            !['http:', 'https:'].includes(endpoint.protocol) ||
            (endpoint.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]', '10.0.2.2'].includes(endpoint.hostname))) {
            throw new Error('Endpoint firma MoonPay non valido: il servizio remoto richiede HTTPS')
        }
        if (typeof config.accessToken !== 'string' || config.accessToken.length < 32) {
            throw new Error('Token di accesso MoonPay non valido')
        }
        return null
    } catch (cause) {
        return cause instanceof Error ? cause : new Error('Configurazione MoonPay non valida')
    }
}


export async function resolveSummaryUsdt(network: WalletNetwork, config: RothbitWalletConfig = {},
    options: { fetcher?: typeof fetch; signal?: AbortSignal } = {}) {

    const verified = await resolveWalletConfig(network, config, options)
    return { address: verified.resolvedConfig.ethereum.usdtAddress as string, decimals: 6 as const }
}


// Contratti indicati dalle fonti ufficiali Tether e dalla guida sandbox MoonPay.
export async function resolveSummaryXaut(network: WalletNetwork, config: RothbitWalletConfig = {},
    { fetcher = fetch, signal }: { fetcher?: typeof fetch; signal?: AbortSignal } = {}) {

    const ethereum = config.ethereum
    if (!ethereum?.proxyUrl || !ethereum.proxyAccessToken) throw new Error('Configurazione Ethereum mancante')
    const test = network === 'testnet'
    const expected = test ? '0x699cfe8997d647d03325ef4bfd039d5bb0984a17' : '0x68749665ff8d2d112fa859aa293f07a622782f38'
    const controller = new AbortController()
    const abort = () => controller.abort()
    if (signal?.aborted) abort()
    signal?.addEventListener('abort', abort, { once: true })
    const timer = setTimeout(abort, 15000)
    try {
        const response = await fetcher(validateEndpoint(ethereum.proxyUrl).href.replace(/\/+$/, '') + (test ? '/moonpay-token' : '/xaut'), {
            headers: { Authorization: 'Bearer ' + ethereum.proxyAccessToken }, signal: controller.signal, redirect: 'error'
        })
        if (!response.ok) throw new Error('Verifica saldo XAUT non disponibile')
        const token = await response.json()
        const address = test ? token.tokenAddress : token.xautAddress
        if (token.verified !== true || token.chainId !== ethereumChainId(network) || token.decimals !== (test ? 18 : 6) ||
            typeof address !== 'string' || address.toLowerCase() !== expected) throw new Error('Token XAUT incompatibile con la rete')
        return { address, decimals: token.decimals as number }
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort) }
}
