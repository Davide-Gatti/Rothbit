import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { WdkAppProvider, useAccount, WorkletLifecycleService } from '@tetherto/wdk-react-native-core'
import type { WalletAccountEvmErc4337 } from '@tetherto/wdk-wallet-evm-erc-4337'
import type { WalletAccountBtc, BtcUtxo } from '@tetherto/wdk-wallet-btc'
import { bundle } from '../.wdk'
import { secureStorage, walletSession, androidCustody, type WalletProtection } from './androidCustody'
import { buildWalletConfig, resolveWalletConfig, type WalletNetwork, type RothbitWalletConfig } from './walletConfig'


export type { WalletNetwork, RothbitWalletConfig } from './walletConfig'

export type BitcoinAccount = WalletAccountBtc & {
    getUtxos(): Promise<BtcUtxo[]>
}

export type RothbitWdkProviderProps = {
    children: React.ReactNode
    network: WalletNetwork
    walletConfig?: RothbitWalletConfig
}

const SecurityContext = createContext<{ protection?: WalletProtection; session: typeof walletSession; selectWallet: typeof androidCustody.selectWallet }>({ session: walletSession, selectWallet: androidCustody.selectWallet })

const MoonpayContext = createContext<{ error: Error | null; network: WalletNetwork; environment?: 'sandbox' | 'production' }>({ error: new Error('MoonPay non configurato'), network: 'testnet' })

const ConfigurationContext = createContext<{
    error: Error | null; pending: boolean; retry(): void
    network: WalletNetwork; walletConfig?: RothbitWalletConfig
} | undefined>(undefined)


// Ospita un solo worklet; seed, storage e firma restano nelle API ufficiali WDK.
export function RothbitWdkProvider({ children, network, walletConfig }: RothbitWdkProviderProps): React.JSX.Element {

    const initial = useMemo(
        () => buildWalletConfig(network, walletConfig),
        [network, walletConfig]
    )
    const [resolved, setResolved] = useState<{
        network: WalletNetwork
        walletConfig: RothbitWalletConfig | undefined
        configuration: ReturnType<typeof buildWalletConfig>
    } | null>(null)

    const [protection, setProtection] = useState<WalletProtection>()
    useEffect(() => androidCustody.subscribe(() => setProtection(androidCustody.protection())), [])
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined
        const subscription = AppState.addEventListener('change', state => {
            if (androidCustody.isAuthenticating()) return
            clearTimeout(timer)
            if (state === 'active') {
                if (!walletSession.canResume()) void walletSession.lock()
            } else {
                timer = setTimeout(() => { if (!walletSession.canResume()) void walletSession.lock() }, 30000)
            }
        })
        return () => { clearTimeout(timer); subscription.remove(); void walletSession.lock() }
    }, [])

    const [attempt, setAttempt] = useState(0)
    const [pending, setPending] = useState(true)
    const [active, setActive] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive')
    const retry = useCallback(() => setAttempt(value => value + 1), [])

    const configuration = resolved?.network === network && resolved.walletConfig === walletConfig
        ? resolved.configuration
        : initial

    const workletConfiguration = JSON.stringify(configuration.wdkConfigs)
    const installedConfiguration = useRef(workletConfiguration)
    useEffect(() => {
        if (installedConfiguration.current === workletConfiguration) return
        installedConfiguration.current = workletConfiguration
        // WDK Core conserva il primo config: termina il worklet prima di cambiare rete/account.
        // La custodia conserva il wallet e richiede un nuovo sblocco sotto controllo dell’utente.
        void walletSession.lock().then(() => WorkletLifecycleService.startWorklet(configuration.wdkConfigs, { bundle }))
            .catch(cause => setResolved({ network, walletConfig, configuration: {
                ...configuration, error: cause instanceof Error ? cause : new Error('Riavvio WDK non riuscito')
            } }))
    }, [workletConfiguration])

    useEffect(() => {

        const controller = new AbortController()
        setPending(true)
        resolveWalletConfig(network, walletConfig, { signal: controller.signal }).then(
            configuration => {
                if (!controller.signal.aborted) {
                    setResolved({ network, walletConfig, configuration })
                    setPending(false)
                }
            },
            cause => {
                if (!controller.signal.aborted) {
                    const error = cause instanceof Error ? cause : new Error(String(cause))
                    setResolved(previous => ({ network, walletConfig, configuration: {
                        ...(previous?.network === network && previous.walletConfig === walletConfig ? previous.configuration : initial), error
                    } }))
                    setPending(false)
                }
            }
        )
        return () => controller.abort()

    }, [network, walletConfig, initial, attempt])

    // Recupera automaticamente una connessione interrotta, senza richieste sovrapposte.
    useEffect(() => {

        if (!active || pending || !configuration.error) return
        const timer = setTimeout(retry, Math.min(2000 * 2 ** Math.min(attempt, 4), 30000))
        return () => clearTimeout(timer)
    }, [active, pending, configuration.error, attempt, retry])

    // Un errore di avvio non deve rimanere definitivo dopo il ritorno nell’app.
    useEffect(() => {

        const subscription = AppState.addEventListener('change', state => {
            setActive(state === 'active')
            if (state === 'active' && configuration.error && !pending) retry()
        })
        return () => subscription.remove()
    }, [configuration.error, pending, retry])

    return (
        <MoonpayContext.Provider value={{ error: configuration.moonpayError, network, environment: walletConfig?.moonpay?.environment }}>
            <ConfigurationContext.Provider value={{ error: configuration.error, pending, retry, network, walletConfig: "resolvedConfig" in configuration ? configuration.resolvedConfig as RothbitWalletConfig : walletConfig }}>
                <WdkAppProvider
                    bundle={{ bundle }}
                    wdkConfigs={configuration.wdkConfigs}
                    secureStorage={secureStorage}
                    enableAutoInitialization={false}
                    clearSensitiveDataOnBackground={false}
                >
                    <SecurityContext.Provider value={{ protection, session: walletSession, selectWallet: androidCustody.selectWallet }}>
                        {children}
                    </SecurityContext.Provider>
                </WdkAppProvider>
            </ConfigurationContext.Provider>
        </MoonpayContext.Provider>
    )
}


export function useWalletConfiguration() {

    const configuration = useContext(ConfigurationContext)
    if (configuration === undefined) {
        throw new Error('Il wallet richiede RothbitWdkProvider')
    }
    return configuration
}


export function useWalletConfigurationError(): Error | null {

    return useWalletConfiguration().error
}


export function useBitcoinAccount(accountIndex = 0) {

    return useAccount<BitcoinAccount>({ network: 'bitcoin', accountIndex })
}


export function useEthereumAccount(accountIndex = 0) {

    return useAccount<WalletAccountEvmErc4337>({ network: 'ethereum', accountIndex })
}


export function useMoonpayConfiguration() {

    return useContext(MoonpayContext)
}


export function useWalletSecurity() {

    return useContext(SecurityContext)
}
