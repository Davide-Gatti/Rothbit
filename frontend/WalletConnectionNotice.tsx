import { useResponsiveStyles } from './useResponsiveStyles'
import React, { useEffect, useState } from 'react'
import { AppState, StyleSheet, Text, View } from 'react-native'
import { useWalletConfiguration } from '../runtime/RothbitWdkProvider'
import { resolveWalletConfig } from '../runtime/walletConfig'


export function WalletConnectionNotice() {
    const styles = useResponsiveStyles(designStyles)


    const { error, pending, network, walletConfig } = useWalletConfiguration()
    const [active, setActive] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive')
    const [connection, setConnection] = useState<{
        network: typeof network; walletConfig: typeof walletConfig; available: boolean
    } | null>(null)

    useEffect(() => {

        const subscription = AppState.addEventListener('change', state => setActive(state === 'active'))
        return () => subscription.remove()
    }, [])

    useEffect(() => {

        if (!active) return
        const controller = new AbortController()
        let timer: ReturnType<typeof setTimeout>
        const check = async () => {
            let available = false
            try {
                await resolveWalletConfig(network, walletConfig, { signal: controller.signal, timeoutMs: 5000, verifyConnection: true })
                available = true
            } catch {}
            if (controller.signal.aborted) return
            setConnection({ network, walletConfig, available })
            timer = setTimeout(check, available ? 15000 : 5000)
        }
        void check()
        return () => { controller.abort(); clearTimeout(timer) }
    }, [active, network, walletConfig])

    const disconnected = connection?.network === network && connection.walletConfig === walletConfig
        ? !connection.available
        : false
    if (!disconnected && (pending || !error)) return null

    return <View pointerEvents="none" style={styles.notice}>
        <Text accessibilityLiveRegion="polite" style={styles.text}>{error?.message ?? 'Nessuna connessione'}</Text>
    </View>
}


const styles = StyleSheet.create({
    notice: { position: 'absolute', top: 72, left: 56, right: 96, paddingVertical: 6, paddingHorizontal: 10,
        borderRadius: 12, backgroundColor: 'rgba(89, 24, 37, 0.95)', borderWidth: 1, borderColor: '#FF8A8A', zIndex: 10 },
    text: { color: '#FFE4E4', fontSize: 13, fontWeight: '700', textAlign: 'center' }
})


const designStyles = styles
