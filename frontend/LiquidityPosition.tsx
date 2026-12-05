import { useResponsiveStyles } from './useResponsiveStyles'
import React from 'react'
import { ImageBackground, Pressable, StyleSheet, Text, View } from 'react-native'
import { formatRatio, type Ratio } from './walletSummary'
import { liquidityEuro, liquidityPosition, liquidityValue, type LiquiditySnapshot } from '../runtime/liquidity'
import { liquidityReturn } from '../runtime/liquidityHistory'
import { useLiquidityHistory } from '../runtime/useLiquidityHistory'


export function LiquidityPosition({ snapshots, selected, onSelect, ready, price, removeButton }: {
    snapshots: LiquiditySnapshot[]; selected: string; onSelect(pool: string): void
    ready: boolean; price?: Ratio; removeButton?: React.ReactNode
}) {
    const styles = useResponsiveStyles(designStyles)

    const positions = snapshots.filter(item => item.shares > 0n)
    const snapshot = positions.find(item => item.pool === selected) ?? positions[0] ?? snapshots[0]
    const position = snapshot ? liquidityPosition(snapshot) : { usdt: 0n, tag: 0n }
    const history = useLiquidityHistory(snapshot && snapshot.shares > 0n ? snapshot : undefined)
    let performance: ReturnType<typeof liquidityReturn> | undefined
    try { if (ready && snapshot && price && history.history) performance = liquidityReturn(snapshot, history.history.movements, price) } catch {}
    const euro = (usdt: bigint, tag: bigint) => {
        if (!price || !snapshot) return snapshot ? '—' : '0,00'
        try { return formatRatio(liquidityEuro(liquidityValue(snapshot, usdt, tag), price)) } catch { return '—' }
    }
    const sign = performance && performance.gain.numerator > 0n ? '+' : ''
    const negative = performance && performance.gain.numerator < 0n
    const statusNote = performance?.since ? 'Dal ' + new Date(performance.since).toLocaleDateString('it-IT') : snapshot?.shares
        ? !ready || !price ? 'Valutazione non aggiornata' : history.error ? 'Storico temporaneamente non disponibile'
            : 'Ricostruzione dello storico in corso…' + (history.progress !== undefined ? ' ' + history.progress + '%' : '')
        : ''
    return <View style={styles.content}>
        <ImageBackground source={require('./images/blueChat.png')} resizeMode="cover" style={styles.hero} imageStyle={styles.heroImage}>
            <View style={styles.heroHeader}>
                <Text style={styles.eyebrow}>LA TUA POSIZIONE</Text>
                <View style={styles.pairs}>{positions.map(item => <Pressable key={item.pool} accessibilityRole="button"
                    accessibilityState={{ selected: item.pool === snapshot?.pool }} onPress={() => onSelect(item.pool)}
                    style={[styles.pair, item.pool === snapshot?.pool && styles.selected]}>
                    <View style={styles.dot} /><Text style={styles.pairText}>USDT / {item.category}</Text>
                </Pressable>)}</View>
            </View>
            <Text adjustsFontSizeToFit numberOfLines={1} style={styles.amount}>{euro(position.usdt, position.tag)} <Text style={styles.currency}>EUR</Text></Text>
            <View style={styles.performance}>
                <Text style={styles.label}>Rendimento totale</Text>
                <View style={styles.gainLine}>
                    <Text style={[styles.gain, negative && styles.negative]}>{performance ? sign + formatRatio(performance.gain) + ' EUR' : '—'}</Text>
                    {performance && <View style={[styles.badge, negative && styles.negativeBadge]}><Text style={[styles.badgeText, negative && styles.negative]}>{sign}{formatRatio(performance.percent)}%</Text></View>}
                </View>
                <Text adjustsFontSizeToFit style={[styles.note, styles.statusNote]} numberOfLines={1} accessible={!!statusNote}
                    accessibilityElementsHidden={!statusNote} importantForAccessibility={statusNote ? 'auto' : 'no-hide-descendants'}>{statusNote || ' '}</Text>
            </View>
        </ImageBackground>
        {removeButton}
    </View>
}
const styles = StyleSheet.create({
    content: { gap: 14, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16 },
    heroHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 28 },
    pairs: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 1, gap: 6, marginLeft: 'auto' },
    pair: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: '#474368', borderRadius: 9, paddingHorizontal: 8, paddingVertical: 6, backgroundColor: '#1B1932' },
    pairText: { color: '#D0D9F7', fontSize: 10, fontWeight: '700' }, dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#3BD9F9' },
    selected: { borderColor: '#6370A3', backgroundColor: '#242247' },
    hero: { borderRadius: 22, borderWidth: 1, borderColor: '#41738C', paddingHorizontal: 20, paddingVertical: 9, gap: 4, marginTop: -8, backgroundColor: 'transparent' },
    heroImage: { borderRadius: 21 },
    eyebrow: { color: '#89A9C3', fontSize: 10, letterSpacing: 1.8, fontWeight: '800' },
    amount: { color: '#EDF8FF', fontSize: 38, fontWeight: '800', letterSpacing: -1, transform: [{ translateY: -10 }] }, currency: { color: '#8EB1CD', fontSize: 17, letterSpacing: 0 },
    performance: { gap: 4, marginTop: 0 }, label: { color: '#B9CEDF', fontSize: 12 }, gainLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    gain: { color: '#68E5BA', fontSize: 23, fontWeight: '700' }, badge: { backgroundColor: '#68E5BA16', paddingVertical: 4, paddingHorizontal: 8, borderRadius: 8 },
    badgeText: { color: '#68E5BA', fontSize: 12, fontWeight: '700' }, negative: { color: '#FF9DAE' }, negativeBadge: { backgroundColor: '#FF9DAE16' },
    note: { color: '#8FAEC7', fontSize: 11, lineHeight: 16 },
    statusNote: { minHeight: 16 },
})


const designStyles = styles
