import { useResponsiveStyles } from './useResponsiveStyles'
import React, { useEffect, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { LiquidityPercentSlider } from './LiquidityPercentSlider'
import { formatRatio, type Ratio } from './walletSummary'
import { estimateLiquidity, liquidityEuro, liquidityValue, type LiquiditySnapshot } from '../runtime/liquidity'


export function LiquidityWithdrawAmount({ visible, snapshot, percent, onPercent, price, ready, onClose, onContinue }: {
    visible: boolean; snapshot?: LiquiditySnapshot; percent: string; onPercent(value: string): void
    price?: Ratio; ready: boolean; onClose(): void; onContinue(): void
}) {
    const styles = useResponsiveStyles(designStyles)

    const [sliding, setSliding] = useState(false)
    useEffect(() => { if (!visible) setSliding(false) }, [visible])
    let euro = '—', totalEuro = '—', available = false
    try {
        if (snapshot && price) totalEuro = formatRatio(liquidityEuro(liquidityValue(snapshot, snapshot.reserveUSDT, snapshot.reserveTAG), price))
    } catch {}
    let notice = !ready || !price ? 'Attendi l’aggiornamento della posizione.' : 'Seleziona una percentuale maggiore di zero.'
    try {
        if (snapshot && ready && price) {
            const amounts = estimateLiquidity(snapshot, { action: 'remove', percent, pool: snapshot.pool, category: snapshot.category,
                amount: '', source: 'usdt' }, price)
            euro = formatRatio(liquidityEuro(liquidityValue(snapshot, amounts.amountUSDT, amounts.amountTAG), price))
            available = true
        }
    } catch (cause) { notice = cause instanceof Error ? cause.message : 'Importo non disponibile' }
    return <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
        <View style={styles.backdrop}>
            <LinearGradient colors={['#65E6FF', '#00BFFF', '#258CFF']} style={styles.frame}>
                <View style={styles.panel}>
                    <View style={styles.header}>
                        <Text numberOfLines={1} adjustsFontSizeToFit accessibilityRole="header" style={styles.title}>Scegli l’importo</Text>
                        <Pressable accessibilityRole="button" accessibilityLabel="Chiudi selezione importo" hitSlop={10} onPress={onClose} style={styles.close}>
                            <Text style={styles.closeText}>×</Text>
                        </Pressable>
                    </View>
                    <ScrollView scrollEnabled={!sliding} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
                        <View style={styles.poolMetrics}>
                            <View style={styles.poolShare}>
                                <Text style={styles.notice}>Quota della pool</Text>
                                <Text style={styles.poolShareValue}>{snapshot?.totalLiquidity ? formatRatio({ numerator: snapshot.shares * 100n, denominator: snapshot.totalLiquidity }, 4) : '—'}%</Text>
                            </View>
                            <View style={styles.poolShare}>
                                <Text style={styles.notice}>Liquidità totale</Text>
                                <Text style={styles.poolShareValue}>{totalEuro} EUR</Text>
                            </View>
                        </View>
                        <View style={styles.valueBox}>
                            <Text style={styles.caption}>VALORE DEL RITIRO</Text>
                            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.amount}>{euro} <Text style={styles.currency}>EUR</Text></Text>
                        </View>
                        <LiquidityPercentSlider percent={percent} onPercent={onPercent} onSlidingChange={setSliding} />
                        {!available && <Text style={styles.notice}>{notice}</Text>}
                    </ScrollView>
                    <Pressable accessibilityRole="button" accessibilityLabel="Continua al riepilogo del ritiro" disabled={!available}
                        accessibilityState={{ disabled: !available }} onPress={() => { if (available) onContinue() }} style={[styles.button, !available && styles.disabled]}>
                        <LinearGradient pointerEvents="none" colors={['#44DBF2', '#128AD9']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.buttonFill}>
                            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.buttonText}>Continua</Text>
                        </LinearGradient>
                    </Pressable>
                </View>
            </LinearGradient>
        </View>
    </Modal>
}
const styles = StyleSheet.create({
    backdrop: { flex: 1, justifyContent: 'center', padding: 18, backgroundColor: '#000916CC' },
    frame: { borderRadius: 28, padding: 1.5, maxHeight: '90%' }, panel: { borderRadius: 26.5, backgroundColor: '#071322', overflow: 'hidden', flexShrink: 1 },
    header: { flexDirection: 'row', alignItems: 'center', paddingLeft: 24, paddingRight: 14, paddingTop: 20, paddingBottom: 12, gap: 8 },
    title: { flex: 1, color: '#DDF7FF', fontSize: 26, fontWeight: '800' }, close: { padding: 7 }, closeText: { color: '#AAC6D9', fontSize: 30, lineHeight: 32 },
    content: { padding: 24, gap: 22 },
    poolMetrics: { gap: 8 },
    poolShare: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    poolShareValue: { color: '#D3E7F6', fontSize: 14, fontWeight: '600' },
    valueBox: { padding: 20, gap: 14, backgroundColor: '#0C2036', borderRadius: 20, borderWidth: 1, borderColor: '#284C67' },
    caption: { color: '#8FAEC7', fontSize: 10, fontWeight: '800', letterSpacing: 1.5 }, amount: { color: '#EDF8FF', fontSize: 38, fontWeight: '800' },
    currency: { color: '#8EB1CD', fontSize: 17 }, notice: { color: '#AAC6D9', fontSize: 12, lineHeight: 18 },
    button: { marginHorizontal: 24, marginBottom: 24, borderRadius: 16, overflow: 'hidden' },
    buttonFill: { minHeight: 54, justifyContent: 'center', alignItems: 'center' }, buttonText: { color: '#042C40', fontSize: 17, fontWeight: '800' }, disabled: { opacity: 0.4 }
})


const designStyles = styles
