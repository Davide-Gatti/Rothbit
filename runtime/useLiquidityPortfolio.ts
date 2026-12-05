import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useRothbitWallet } from './useRothbitWallet'
import { useWalletConfiguration } from './RothbitWdkProvider'
import { conversionPool } from './propertyConversion'
import { readLiquiditySnapshot, type LiquiditySnapshot } from './liquidity'
import { observeAutomaticBalance } from '../frontend/automaticBalance'
import type { PropertySnapshot } from './propertyPortfolio'


export function useLiquidityPortfolio(refreshKey = 0, properties: PropertySnapshot[] = []) {
    const wallet = useRothbitWallet(), configuration = useWalletConfiguration()
    const identity = JSON.stringify([wallet.activeWalletId, wallet.ethereumAccount.address, configuration.network, configuration.walletConfig?.ethereum])
    const current = useRef(identity); current.current = identity
    const [active, setActive] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive')
    const [revision, setRevision] = useState(0)
    const [saved, setSaved] = useState<{ identity: string; snapshots: LiquiditySnapshot[]; ready: boolean; timestamp: number }>()
    const gate = useRef({ busy: false })
    const propertyKey = JSON.stringify(properties.map(item => [item.address, item.tag]))
    const unlocked = wallet.walletStatus === 'UNLOCKED' && !!wallet.activeWalletId && !!wallet.ethereumAccount.account && !wallet.configurationError
    useEffect(() => {
        const subscription = AppState.addEventListener('change', value => setActive(value === 'active'))
        setActive(AppState.currentState !== 'background' && AppState.currentState !== 'inactive')
        return () => subscription.remove()
    }, [])
    useEffect(() => {
        if (!active || !unlocked) return
        const abort = new AbortController()
        let stopped = false
        setSaved(previous => previous?.identity === identity ? { ...previous, ready: false } : undefined)
        const stop = observeAutomaticBalance(async () => {
            const account = await wallet.ethereum.getAddress()
            if (account !== wallet.ethereumAccount.address) throw new Error('Indirizzo wallet cambiato')
            const pools = (configuration.walletConfig?.ethereum?.pools ?? []).filter(pool => {
                try { return conversionPool(configuration.network, pool.category, configuration.walletConfig ?? {}).pool.toLowerCase() === pool.address.toLowerCase() }
                catch { return false }
            })
            const unique = [...new Map(pools.map(pool => [pool.address.toLowerCase(), pool])).values()]
            return Promise.all(unique.map(pool => readLiquiditySnapshot(configuration.network, account, pool.category,
                configuration.walletConfig ?? {}, abort.signal, fetch, properties)))
        }, update => {
            if (stopped || current.current !== identity) return
            if (update.status === 'ready') setSaved({ identity, snapshots: update.value, ready: true, timestamp: Date.now() })
            else setSaved(previous => previous?.identity === identity ? { ...previous, ready: false } : undefined)
        }, gate.current)
        return () => { stopped = true; abort.abort(); stop() }
    }, [identity, active, unlocked, revision, refreshKey, propertyKey])
    return { snapshots: saved?.identity === identity ? saved.snapshots : [],
        ready: saved?.identity === identity && saved.ready && active && unlocked,
        timestamp: saved?.identity === identity ? saved.timestamp : undefined,
        refresh() { setRevision(value => value + 1) } }
}
