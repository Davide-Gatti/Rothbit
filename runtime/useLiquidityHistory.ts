import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { createMMKV, type MMKV } from 'react-native-mmkv'
import { useRothbitWallet } from './useRothbitWallet'
import { useWalletConfiguration } from './RothbitWdkProvider'
import { readLiquidityHistory, restoreLiquidityHistory, type LiquidityHistory } from './liquidityHistory'
import type { LiquiditySnapshot } from './liquidity'


let storage: MMKV | undefined
function cache() {

    storage ??= createMMKV({ id: 'rothbit-liquidity-history-ethereum-v1' })
    return storage
}


export function useLiquidityHistory(snapshot?: LiquiditySnapshot) {

    const wallet = useRothbitWallet(), configuration = useWalletConfiguration()
    const identity = JSON.stringify([wallet.activeWalletId, configuration.network, snapshot?.account.toLowerCase(), snapshot?.pool.toLowerCase(), configuration.walletConfig?.ethereum])
    const [active, setActive] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive')
    const current = useRef({ identity, snapshot, configuration }); current.current = { identity, snapshot, configuration }
    const [saved, setSaved] = useState<{ identity: string; history?: LiquidityHistory; error?: boolean; scanned?: number }>()
    const nudge = useRef<(() => void) | undefined>(undefined)
    const unlocked = wallet.walletStatus === 'UNLOCKED' && !!wallet.ethereumAccount.account && !wallet.configurationError &&
        snapshot?.account.toLowerCase() === wallet.ethereumAccount.address?.toLowerCase()
    useEffect(() => {
        const subscription = AppState.addEventListener('change', state => setActive(state === 'active'))
        setActive(AppState.currentState !== 'background' && AppState.currentState !== 'inactive')
        return () => subscription.remove()
    }, [])
    useEffect(() => {
        if (!active || !unlocked || !snapshot) return
        const abort = new AbortController()
        let stopped = false, busy = false, timer: ReturnType<typeof setTimeout> | undefined
        let history = restoreLiquidityHistory()
        try { history = restoreLiquidityHistory(cache().getString(identity)) } catch {}
        const tick = async () => {
            if (busy || stopped) return
            const initial = current.current
            if (initial.identity !== identity || !initial.snapshot) return
            busy = true; clearTimeout(timer)
            try {
                const result = await readLiquidityHistory(initial.snapshot, initial.configuration.network, initial.configuration.walletConfig ?? {},
                    history, progress => {
                        if (stopped || current.current.identity !== identity) return
                        history = progress
                        try { cache().set(identity, JSON.stringify(progress)) } catch {}
                        setSaved({ identity, scanned: progress.block })
                    }, abort.signal)
                if (!stopped && current.current.identity === identity) setSaved({ identity, history: result, scanned: result.block })
            } catch {
                if (!stopped && current.current.identity === identity) setSaved(previous => ({ identity,
                    scanned: previous?.identity === identity ? previous.scanned : undefined, error: true }))
            }
            busy = false
            if (!stopped) timer = setTimeout(() => void tick(), current.current.snapshot?.block !== initial.snapshot.block ? 0 : 15000)
        }
        nudge.current = () => void tick()
        void tick()
        return () => { stopped = true; abort.abort(); clearTimeout(timer); nudge.current = undefined }
    }, [identity, active, unlocked])
    useEffect(() => { nudge.current?.() }, [snapshot?.block])
    const state = saved?.identity === identity && active && unlocked ? saved : undefined
    const first = configuration.walletConfig?.ethereum?.pools?.find(item => item.address.toLowerCase() === snapshot?.pool.toLowerCase())?.deploymentBlock
    const progress = snapshot && first !== undefined && state?.scanned !== undefined && snapshot.block > first
        ? Math.min(99, Math.max(0, Math.floor((state.scanned - first) * 100 / (snapshot.block - first)))) : undefined
    return { history: state?.history?.block === snapshot?.block ? state?.history : undefined,
        error: state?.error, progress }
}
