import { useEffect, useState } from 'react'
import { AppState, useWindowDimensions } from 'react-native'
import { requireOptionalNativeModule } from 'expo-modules-core'


type NavigationInsets = { left: number; right: number; bottom: number }
const empty: NavigationInsets = { left: 0, right: 0, bottom: 0 }
const systemBars = requireOptionalNativeModule<{
    getNavigationInsets(): Promise<NavigationInsets>
    addListener(event: string, listener: (value: NavigationInsets) => void): { remove(): void }
}>('RothbitSystemBars')


export function useNavigationInsets() {

    const [insets, setInsets] = useState(empty)
    const { width, height } = useWindowDimensions()
    useEffect(() => {
        if (!systemBars) return
        let active = true
        const update = (value: NavigationInsets) => { if (active) setInsets(value) }
        const refresh = () => { void systemBars.getNavigationInsets().then(update).catch(() => {}) }
        const subscription = systemBars.addListener('navigationInsetsChanged', update)
        const foreground = AppState.addEventListener('change', state => { if (state === 'active') refresh() })
        refresh()
        return () => { active = false; subscription.remove(); foreground.remove() }
    }, [width, height])
    return insets
}
