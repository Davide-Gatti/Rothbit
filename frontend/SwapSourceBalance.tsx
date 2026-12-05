import React from 'react'
import { Text, type StyleProp, type TextStyle } from 'react-native'
import { useSwapSourceBalance } from './useSwapSourceBalance'


export function SwapSourceBalance({ asset, network, visible, style }: {
    asset: string; network: string | null; visible: boolean; style: StyleProp<TextStyle>
}) {

    const balance = useSwapSourceBalance({ asset, network, visible })
    return <Text accessibilityLiveRegion="polite" style={style}>{balance.label}</Text>
}
