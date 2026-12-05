import { createEthereumSubmission } from './ethereumSubmission'
import { sendTransactionJournal } from './sendTransactionJournal'
import { useMemo, useRef } from 'react'
import { useWalletManager, useProtocol } from '@tetherto/wdk-react-native-core'
import { useBitcoinAccount, useEthereumAccount, useWalletConfiguration, useWalletSecurity } from './RothbitWdkProvider'
import { useMoonpayConfiguration } from './RothbitWdkProvider'
import { createFiatOperations, type FiatProxy } from './fiatOperations'
import { createWalletOperations } from './walletOperations'
import { sellDepositJournal } from './sellDepositJournal'


// API applicativa; nessun WalletManager o storage parallelo sul thread della UI.
export function useRothbitWallet(accountIndex = 0) {

    const manager = useWalletManager()
    const security = useWalletSecurity()
    const walletManager = useMemo(() => ({
        ...manager,
        unlock: (id?: string) => security.session.unlockWallet(
            id ?? manager.activeWalletId ?? 'default',
            () => manager.unlock(id),
            Boolean(id && manager.activeWalletId && id !== manager.activeWalletId),
            () => security.selectWallet(id ?? manager.activeWalletId ?? undefined)
        ),
        restoreWallet: async (seed: string, id: string) => { await security.session.lock(); security.selectWallet(id); await security.session.unlock(); return manager.restoreWallet(seed, id) },
        lock: () => security.session.lock()
    }), [manager, security.session])
    const bitcoinAccount = useBitcoinAccount(accountIndex)
    const ethereumAccount = useEthereumAccount(accountIndex)
    const moonpay = useMoonpayConfiguration()
    const bitcoinFiat = useProtocol<FiatProxy>({ network: 'bitcoin', accountIndex, protocolType: 'fiat', protocolName: 'moonpay' })
    const ethereumFiat = useProtocol<FiatProxy>({ network: 'ethereum', accountIndex, protocolType: 'fiat', protocolName: 'moonpay' })
    const fiatCurrent = useRef({ moonpay, walletId: walletManager.activeWalletId, accountIndex })
    fiatCurrent.current = { moonpay, walletId: walletManager.activeWalletId, accountIndex }
    const configuration = useWalletConfiguration()
    const configurationError = configuration.error ?? (configuration.pending ? new Error('Verifica Ethereum in corso') : null)
    const submissionIdentity = useRef('')
    submissionIdentity.current = JSON.stringify([accountIndex,
        configuration.network === 'mainnet' ? 1 : 11155111, ethereumAccount.address])
    const submission = useMemo(() => createEthereumSubmission(sendTransactionJournal, () => submissionIdentity.current), [])

    // Anche un riferimento alle operazioni conservato dal chiamante legge lo stato attuale.
    const current = useRef({ configurationError, status: walletManager.status, ready: { bitcoin: false, ethereum: false } })
    current.current = {
        configurationError,
        status: walletManager.status,
        ready: { bitcoin: Boolean(bitcoinAccount.account), ethereum: Boolean(ethereumAccount.account) }
    }

    const operations = useMemo(() => createWalletOperations({
        walletManager, submission, feeToken: () => configuration.walletConfig?.ethereum?.usdtAddress ?? '',
        bitcoin: bitcoinAccount.extension(),
        ethereum: ethereumAccount.extension(),
        requireReady: (network) => {
            security.session.assertSession()
            if (network === 'ethereum' && current.current.configurationError) throw current.current.configurationError
            if (current.current.status !== 'UNLOCKED') {
                throw new Error('Sbloccare il wallet prima di utilizzare gli account')
            }
            if (!current.current.ready[network]) {
                throw new Error('Account WDK non ancora disponibili')
            }
        }
    }), [walletManager, bitcoinAccount, ethereumAccount, configurationError, configuration.walletConfig])

    const fiat = useMemo(() => createFiatOperations({
        bitcoin: bitcoinFiat, ethereum: ethereumFiat,
        deposits: sellDepositJournal, submission, confirmEthereum: hash => operations.ethereum.waitForTransaction(hash),
        identity: () => JSON.stringify([fiatCurrent.current.walletId, fiatCurrent.current.accountIndex, fiatCurrent.current.moonpay.network, submissionIdentity.current, configuration.walletConfig?.ethereum?.usdtAddress, configuration.walletConfig?.ethereum?.paymasterAddress]),
        requireReady: asset => {
            security.session.assertSession()
            if (fiatCurrent.current.moonpay.error) throw fiatCurrent.current.moonpay.error
            if (asset !== 'btc' && current.current.configurationError) throw current.current.configurationError
            if (current.current.status !== 'UNLOCKED') throw new Error('Sbloccare il wallet')
            if (!current.current.ready[asset === 'btc' ? 'bitcoin' : 'ethereum']) throw new Error('Account in caricamento')
        }
    }), [bitcoinFiat, ethereumFiat, operations, submission])

    return {
        fiat,
        moonpayError: moonpay.error,
        moonpayEnvironment: moonpay.environment,
        network: moonpay.network,
        activeWalletId: walletManager.activeWalletId,
        walletStatus: walletManager.status,
        wallets: walletManager.wallets,
        configurationError,
        configurationPending: configuration.pending,
        retryWalletConfiguration: configuration.retry,
        bitcoinAccount,
        ethereumAccount,
        ...operations,
        protection: security.protection,
        lockWallet: async () => {
            current.current.status = 'LOCKED'
            await security.session.lock()
        }
    }
}
