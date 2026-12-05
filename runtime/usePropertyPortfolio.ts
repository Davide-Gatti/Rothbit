import { useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { createMMKV, type MMKV } from 'react-native-mmkv'
import { useRothbitWallet } from './useRothbitWallet'
import { useWalletConfiguration } from './RothbitWdkProvider'
import { observeAutomaticBalance } from '../frontend/automaticBalance'
import { realEstateValueUsd, readRealEstateSnapshots, restorePropertyDiscovery, propertyDiscoveryKey, type PropertyPortfolioState, type PropertyDiscovery } from './propertyPortfolio'


let storage: MMKV | undefined
function cache() {

    storage ??= createMMKV({ id: 'rothbit-property-discovery-ethereum-v1' })
    return storage
}


export function usePropertyPortfolio(accountIndex = 0, revision = 0): PropertyPortfolioState {

    const wallet = useRothbitWallet(accountIndex)
    const configuration = useWalletConfiguration()
    const address = wallet.ethereumAccount.address
    const endpoint = configuration.walletConfig?.ethereum?.provider ?? ''
    const identity = JSON.stringify([wallet.activeWalletId, configuration.network, accountIndex, address, endpoint, configuration.walletConfig?.ethereum?.pools])
    const discoveryKey = propertyDiscoveryKey(configuration.network, address ?? '', configuration.walletConfig?.ethereum?.pools ?? [])
    const current = useRef(identity)
    current.current = identity
    const gate = useRef({ busy: false })
    const known = useRef<{ identity: string; discovery: PropertyDiscovery }>({ identity, discovery: { addresses: [] } })
    const [active, setActive] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive')
    const unlocked = wallet.walletStatus === 'UNLOCKED' && Boolean(wallet.activeWalletId)
    const ready = Boolean(wallet.ethereumAccount.account) && !wallet.configurationError
    const [saved, setSaved] = useState<{ identity: string; state: PropertyPortfolioState }>()

    useEffect(() => {
        const subscription = AppState.addEventListener('change', state => setActive(state === 'active'))
        return () => subscription.remove()
    }, [])

    useEffect(() => {

        if (!active || !unlocked || !ready || !address) return
        setSaved(previous => previous?.identity === identity ? { identity, state: { ...previous.state,
            status: previous.state.valueUsd ? 'stale' : 'unavailable' } } : previous)
        const controller = new AbortController()
        let stopped = false
        const valid = () => !stopped && current.current === identity
        const stop = observeAutomaticBalance(async () => {
            const actualAddress = await wallet.ethereum.getAddress()
            if (actualAddress !== address) throw new Error('Indirizzo wallet cambiato')
            if (known.current.identity !== identity || (known.current.discovery.scannedBlock === undefined && known.current.discovery.block === undefined)) {
                let saved: string | undefined
                try { saved = cache().getString(discoveryKey) ?? cache().getString(identity) } catch {}
                known.current = { identity, discovery: restorePropertyDiscovery(saved) }
            }
            const discovery = known.current.discovery
            return readRealEstateSnapshots(configuration.network, actualAddress, endpoint, controller.signal, fetch,
                configuration.walletConfig?.ethereum?.pools, discovery, progress => {
                    if (!valid()) return
                    try { cache().set(discoveryKey, JSON.stringify({ version: 1, ...progress })) } catch {}
                })
        }, update => {
            if (!valid()) return
            const pending = known.current.discovery.pending === true
            setSaved(previous => ({ identity, state: update.status === 'ready'
                ? { ...update.value, valueUsd: realEstateValueUsd(update.value.snapshots, update.value.funds),
                    status: pending ? 'stale' : 'ready', pending, timestamp: Date.now() }
                : { ...(previous?.identity === identity ? previous.state : {}),
                    status: previous?.identity === identity && previous.state.valueUsd ? 'stale' : 'unavailable' } }))
        }, gate.current)
        return () => { stopped = true; controller.abort(); stop() }
    }, [identity, discoveryKey, active, unlocked, ready, revision])

    return useMemo(() => {
        if (saved?.identity !== identity) return { status: 'unavailable' }
        return active && unlocked && ready ? saved.state : { ...saved.state, status: saved.state.valueUsd ? 'stale' : 'unavailable' }
    }, [saved, identity, active, unlocked, ready])
}
