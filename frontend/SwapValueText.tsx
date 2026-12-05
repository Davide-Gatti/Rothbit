import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'


// Android disattiva ellipsize quando adjustsFontSizeToFit è attivo.
// Misura il testo al limite minimo prima di scegliere il troncamento.
export function SwapValueText({ style, children, ...props }: React.ComponentProps<typeof Text>) {

    const [overflow, setOverflow] = useState(false)
    const { marginTop, paddingHorizontal, borderWidth, borderColor, borderRadius, backgroundColor, minHeight,
        ...typography } = StyleSheet.flatten(style) ?? {}
    const minimum = (typography.fontSize ?? 16) * (props.minimumFontScale ?? 0.75)
    // Il ridimensionamento Android usa la larghezza della view senza sottrarre il padding.
    return <View style={{ marginTop, paddingHorizontal, borderWidth, borderColor, borderRadius, backgroundColor, minHeight, justifyContent: 'center' }}>
        <View>
            <Text accessible={false} importantForAccessibility="no-hide-descendants" pointerEvents="none"
                onTextLayout={({ nativeEvent }) => setOverflow(nativeEvent.lines.length > 1)}
                style={[typography, { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0, fontSize: minimum }]}>
                {children}
            </Text>
            <Text {...props} adjustsFontSizeToFit={!overflow} style={[typography, overflow && { fontSize: minimum }]}>
                {children}
            </Text>
        </View>
    </View>
}
