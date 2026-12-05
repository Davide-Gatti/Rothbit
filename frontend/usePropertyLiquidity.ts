import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { useRothbitWallet } from '../runtime/useRothbitWallet'
import { useWalletConfiguration } from '../runtime/RothbitWdkProvider'
import { readLiquiditySnapshot, type LiquiditySnapshot } from '../runtime/liquidity'


export function usePropertyLiquidity(property: string | undefined, category: string, revision: number) {
    const wallet = useRothbitWallet(), configuration = useWalletConfiguration()
    const [active, setActive] = useState(AppState.currentState === 'active')
    const identity = JSON.stringify([wallet.activeWalletId, wallet.ethereumAccount.address, configuration.network,
        configuration.walletConfig?.ethereum, property, category, revision])
    const [saved, setSaved] = useState<{ identity: string; snapshot?: LiquiditySnapshot; error?: string }>()
    useEffect(() => {
        const subscription = AppState.addEventListener('change', value => setActive(value === 'active'))
        return () => subscription.remove()
    }, [])
    const ready = active && wallet.walletStatus === 'UNLOCKED' && !!wallet.ethereumAccount.account && !wallet.configurationError
    useEffect(() => {
        if (!property || !category || !ready) return
        const abort = new AbortController()
        let timer: ReturnType<typeof setTimeout>
        const read = async () => {
            try {
                const snapshot = await readLiquiditySnapshot(configuration.network, wallet.ethereumAccount.address ?? '', category,
                    configuration.walletConfig ?? {}, abort.signal, fetch, [], property, 'deposit')
                if (!abort.signal.aborted) setSaved({ identity, snapshot })
            } catch (cause) {
                if (!abort.signal.aborted) setSaved({ identity, error: cause instanceof Error ? cause.message : 'Immobile non disponibile' })
            }
            if (!abort.signal.aborted) timer = setTimeout(() => void read(), 15000)
        }
        void read()
        return () => { abort.abort(); clearTimeout(timer) }
    }, [identity, ready])
    return { snapshot: ready && saved?.identity === identity ? saved.snapshot : undefined,
        error: ready && saved?.identity === identity ? saved.error : undefined }
}
