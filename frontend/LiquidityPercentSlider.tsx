import { useResponsiveStyles } from './useResponsiveStyles'
import React, { useMemo, useRef } from 'react'
import { PanResponder, StyleSheet, Text, View } from 'react-native'


export function LiquidityPercentSlider({ percent, onPercent, onSlidingChange }: {
    percent: string; onPercent(value: string): void; onSlidingChange?(sliding: boolean): void
}) {
    const styles = useResponsiveStyles(designStyles)


    const value = Math.min(100, Math.max(0, Number(percent.replace(',', '.')) || 0))
    const current = useRef({ width: 0, start: 0, onPercent, onSlidingChange })
    current.current.onPercent = onPercent
    current.current.onSlidingChange = onSlidingChange
    const responder = useMemo(() => {
        const update = (x: number) => {
            const width = current.current.width - 24
            if (width <= 0) return
            current.current.onPercent(String(Math.round(Math.min(1, Math.max(0, (x - 12) / width)) * 100)))
        }
        return PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > Math.abs(gesture.dy),
            onPanResponderGrant: event => {
                current.current.onSlidingChange?.(true)
                current.current.start = event.nativeEvent.locationX; update(current.current.start)
            },
            onPanResponderMove: (_, gesture) => update(current.current.start + gesture.dx),
            onPanResponderRelease: () => current.current.onSlidingChange?.(false),
            onPanResponderTerminate: () => current.current.onSlidingChange?.(false),
            onPanResponderTerminationRequest: () => false,
            onShouldBlockNativeResponder: () => true
        })
    }, [])
    return <View style={styles.container}>
        <View style={styles.heading}><Text numberOfLines={1} adjustsFontSizeToFit style={styles.title}>Quanto vuoi ritirare?</Text><Text style={styles.value}>{value.toLocaleString('it-IT')}%</Text></View>
        <View collapsable={false} accessible accessibilityRole="adjustable" accessibilityLabel="Percentuale da ritirare"
            accessibilityValue={{ min: 0, max: 100, now: value, text: `${value}%` }}
            accessibilityActions={[{ name: 'increment', label: 'Aumenta' }, { name: 'decrement', label: 'Diminuisci' }]}
            onAccessibilityAction={event => {
                if (event.nativeEvent.actionName === 'increment') onPercent(String(Math.min(100, value + 1)))
                if (event.nativeEvent.actionName === 'decrement') onPercent(String(Math.max(0, value - 1)))
            }}
            onLayout={event => { current.current.width = event.nativeEvent.layout.width }} style={styles.touch} {...responder.panHandlers}>
            <View pointerEvents="none" style={styles.track}>
                <View style={[styles.fill, { width: `${value}%` }]} />
                <View style={[styles.thumb, { left: `${value}%` }]} />
            </View>
        </View>
        <View style={styles.ends}><Text style={[styles.label, styles.startLabel]}>0%</Text><Text style={styles.label}>100%</Text></View>
    </View>
}
const styles = StyleSheet.create({
    container: { gap: 2, marginTop: 8 }, heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    title: { color: '#DDF1FF', fontSize: 14, fontWeight: '700' }, value: { color: '#36DBFF', fontSize: 20, fontWeight: '700' },
    touch: { height: 48, justifyContent: 'center', paddingHorizontal: 12 },
    track: { height: 6, borderRadius: 3, backgroundColor: '#24425C' }, fill: { height: 6, borderRadius: 3, backgroundColor: '#18CFF5' },
    thumb: { position: 'absolute', top: -9, marginLeft: -12, width: 24, height: 24, borderRadius: 12, borderWidth: 3,
        borderColor: '#9CEFFF', backgroundColor: '#10BFE9', boxShadow: '0 0 10px rgba(24,207,245,0.45)' },
    ends: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 3, marginTop: -6 }, label: { color: '#8FAEC7', fontSize: 12, fontWeight: '600' },
    startLabel: { transform: [{ translateX: 4 }] }
})


const designStyles = styles
