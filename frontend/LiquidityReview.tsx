import { useResponsiveStyles } from './useResponsiveStyles'
import React, { useEffect, useState } from 'react'
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import MaskedView from '@react-native-masked-view/masked-view'
import { useLiquidity } from './useLiquidity'
import { quantityText, formatRatio, ratio } from './walletSummary'
import { swapPercent } from './swapMetrics'
import type { LiquidityRequest } from '../runtime/liquidity'


function DetailRow({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
    const styles = useResponsiveStyles(designStyles)

    return <View style={styles.row}>
        <Text style={styles.label}>{label}</Text>
        <Text selectable style={[styles.rowValue, accent && styles.cyan]}>{value}</Text>
    </View>
}


function TokenAmount({ amount, unit, fund = false }: { amount: bigint; unit: string; fund?: boolean }) {
    const styles = useResponsiveStyles(designStyles)

    return <View style={styles.tokenCard}>
        <View style={styles.tokenHeader}>
            <View style={[styles.tokenIcon, fund && styles.fundIcon]}>
                <Image source={fund ? require('./images/rothbit-ui.png') : require('./images/usdt-ui.png')} style={styles.iconImage} />
            </View>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.tokenUnit}>{unit}</Text>
        </View>
        <Text selectable numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={styles.tokenAmount}>
            {quantityText(amount, 6)}
        </Text>
    </View>
}


export function LiquidityReview({ request, visible, onClose, onConfirmed }: {
    request: LiquidityRequest; visible: boolean; onClose(): void; onConfirmed(): void
}) {
    const styles = useResponsiveStyles(designStyles)

    const flow = useLiquidity(request, visible, onConfirmed)
    const [details, setDetails] = useState(false)
    useEffect(() => { if (visible) { setDetails(false); void flow.execute() } }, [visible])
    const quote = flow.quote, record = flow.record
    const delta = quote && quote.existingTAG > 0n && quote.tagSupply > 0n && quote.tagValue > 0n
        ? ratio((quote.existingUSDT * quote.tagSupply - quote.existingTAG * quote.tagValue) * 100n,
            quote.existingTAG * quote.tagValue) : null
    const adding = (record?.action ?? request.action) === 'add'
    const category = record?.category ?? request.category
    const pending = !!record && !['confirmed', 'failed'].includes(record.status)
    const confirmed = record?.status === 'confirmed'
    const action = quote ? 'Conferma operazione' : 'Aggiorna preventivo'

    return <Modal transparent animationType="fade" visible={visible} onRequestClose={onClose} statusBarTranslucent>
        <View style={styles.backdrop}>
            <LinearGradient colors={['#65E6FF', '#00BFFF', '#258CFF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.frame}>
                <View style={styles.panel}>
                    <LinearGradient pointerEvents="none" colors={['#071322', '#070D20', '#0D0B1C', '#050E1B']}
                        locations={[0, 0.35, 0.7, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                    <LinearGradient pointerEvents="none" colors={['rgba(0,214,255,0.06)', 'rgba(32,100,255,0.02)', 'rgba(0,184,255,0)']}
                        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.headerLight} />
                    <LinearGradient pointerEvents="none" colors={['rgba(108,73,255,0)', 'rgba(108,73,255,0.035)', 'rgba(14,175,235,0.025)']}
                        start={{ x: 1, y: 0 }} end={{ x: 0, y: 1 }} style={styles.bottomLight} />
                    <View style={styles.header}>
                        <View style={styles.heading}>
                            <View accessible accessibilityRole="header" accessibilityLabel={adding ? 'Aggiungi liquidità' : 'Rimuovi liquidità'}>
                                <MaskedView accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
                                    maskElement={<Text numberOfLines={1} adjustsFontSizeToFit style={styles.title}>{adding ? 'Aggiungi liquidità' : 'Rimuovi liquidità'}</Text>}>
                                    <LinearGradient colors={['#F4FCFF', '#BDEFFF', '#51CFFF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
                                        <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.title, { opacity: 0 }]}>{adding ? 'Aggiungi liquidità' : 'Rimuovi liquidità'}</Text>
                                    </LinearGradient>
                                </MaskedView>
                            </View>
                        </View>
                        <Pressable accessibilityRole="button" accessibilityLabel="Chiudi riepilogo liquidità" onPress={onClose} hitSlop={8} style={styles.closeIcon}>
                            <Text accessible={false} style={styles.closeGlyph}>×</Text>
                        </Pressable>
                    </View>
                    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
                        {quote && <>
                            <LinearGradient colors={['#091B30', '#0B132B', '#060F1F']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
                                <View pointerEvents="none" accessible={false} style={StyleSheet.absoluteFill}>
                                    <LinearGradient colors={['rgba(0,207,255,0.09)', 'rgba(48,93,255,0)', 'rgba(92,64,230,0.06)']}
                                        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                                </View>
                                <View style={styles.row}>
                                    <Text style={styles.overline}>{adding ? 'VALORE DEL DEPOSITO' : 'VALORE DEL RITIRO'}</Text>
                                    <View style={styles.fundBadge}><Text style={styles.fundText}>{quote.category}</Text></View>
                                </View>
                                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} style={styles.total}>
                                    {formatRatio(quote.euro)}<Text style={styles.totalUnit}> EUR</Text>
                                </Text>
                                <View style={styles.tokenPair}>
                                    <TokenAmount amount={quote.amountUSDT} unit="USDT" />
                                    <View accessible={false} style={styles.plusBadge}><Text style={styles.plus}>+</Text></View>
                                    <TokenAmount amount={quote.amountTAG} unit={quote.category} fund />
                                </View>
                            </LinearGradient>
                            <View style={styles.feeCard}>
                                <View style={styles.sectionHeading}><View style={styles.sectionMark} /><Text numberOfLines={1} adjustsFontSizeToFit style={styles.sectionTitle}>Riepilogo operazione</Text></View>
                                <DetailRow label="Commissione di rete" value={`${quantityText(quote.fee, 6)} USDT`} />
                                <DetailRow label="Tolleranza sugli importi" value="0,5%" />
                                {!adding && <View style={styles.minimumBox}>
                                    <Text style={styles.label}>Minimo ricevuto</Text>
                                    <Text style={styles.minimumValue}>{quantityText(quote.minUSDT, 6)} USDT + {quantityText(quote.minTAG, 6)} {quote.category}</Text>
                                </View>}
                            </View>
                            <View style={styles.detailCard}>
                                <Pressable accessibilityRole="button" accessibilityLabel={details ? 'Nascondi dettagli liquidità' : 'Mostra dettagli liquidità'}
                                    accessibilityState={{ expanded: details }} onPress={() => setDetails(!details)} style={styles.detailToggle}>
                                    <View style={styles.detailTitle}><Text style={styles.detailSymbol}>≡</Text><Text style={styles.detailLabel}>Dettagli della posizione</Text></View>
                                    <Text accessible={false} style={styles.detailChevron}>{details ? '−' : '+'}</Text>
                                </Pressable>
                                {details && <View style={styles.detailContent}>
                                    <DetailRow label="Delta attuale" value={swapPercent(delta, true)} />
                                    {adding ? <>
                                        <DetailRow label="Massimo USDT da versare" value={`${quantityText(quote.maxUSDT, 6)} USDT`} />
                                        <DetailRow label="Massimo TAG da versare" value={`${quantityText(quote.maxTAG, 6)} ${quote.category}`} />
                                        <DetailRow label="Quote liquidità previste" value={quantityText(quote.shares, 0)} />
                                    </> : <DetailRow label="Quote da riscattare" value={quantityText(quote.shares, 0)} />}
                                    <DetailRow label="Riserve TAG" value={`${quantityText(quote.existingTAG, 6)} ${quote.category}`} />
                                    <DetailRow label="Riserve USDT" value={`${quantityText(quote.existingUSDT, 6)} USDT`} />
                                </View>}
                            </View>
                        </>}
                        {record && <View accessibilityLiveRegion="polite" style={[styles.statusCard, confirmed && styles.confirmedCard]}>
                            {confirmed ? <View style={styles.successMark}>
                                <View accessible={false} style={styles.successHalo}><Text style={styles.successCheck}>✓</Text></View>
                                <Text style={styles.successBadge}>CONFERMATO</Text>
                            </View> : <View style={styles.statusSymbol}>
                                {pending ? <ActivityIndicator size="large" color="#67DFFF" /> : <Text style={styles.statusGlyph}>!</Text>}
                            </View>}
                            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.statusTitle}>{confirmed ? 'Liquidità aggiornata' : record.status === 'failed' ? 'Operazione non riuscita' : 'Verifica in corso'}</Text>
                            {!(confirmed && adding) && <Text style={styles.statusNote}>{confirmed ? 'I token sono stati restituiti al tuo wallet.'
                                : pending ? record.status === 'uncertain' || record.status === 'submitting' ? 'Non ripetere l’invio. L’operazione è da verificare.' : 'Attendi la conferma dell’operazione sulla rete.'
                                    : 'Controlla l’esito prima di preparare una nuova operazione.'}</Text>}
                            {confirmed && <View style={styles.tokenPair}>
                                <TokenAmount amount={BigInt(record.amountUSDT!)} unit="USDT" />
                                <TokenAmount amount={BigInt(record.amountTAG!)} unit={record.category} fund />
                            </View>}
                            {confirmed && record.mode === 'single-property' && <>
                                <DetailRow label="Property convertite" value={quantityText(BigInt(record.propertyAmount!), 6)} />
                                <DetailRow label="Commissione di conversione" value={`${quantityText(BigInt(record.actualConversionFeeTAG!), 6)} ${record.category}`} />
                                <DetailRow label="TAG rimasti nel wallet" value={`${quantityText(BigInt(record.actualResidualTAG!), 6)} ${record.category}`} />
                            </>}
                        </View>}
                        {!!flow.error && <View accessibilityLiveRegion="polite" style={styles.errorBox}><Text style={styles.error}>{flow.error}</Text></View>}
                        {flow.working && <View accessibilityLiveRegion="polite" style={styles.loading}><ActivityIndicator color="#67DFFF" /><Text style={styles.statusNote}>Preparazione dell’operazione…</Text></View>}
                    </ScrollView>
                    <View style={styles.footer}>
                        {(!record || !pending) && <Pressable accessibilityRole="button" disabled={flow.working}
                            accessibilityState={{ disabled: flow.working }} onPress={() => {
                                if (record) { flow.reset(); onClose() } else void flow.execute()
                            }} style={({ pressed }) => [styles.primary, flow.working && styles.disabled, pressed && styles.pressed]}>
                            <LinearGradient colors={['#56E5FC', '#1BB8EF', '#1680D7']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.primaryGradient}>
                                <Text style={styles.primaryText}>{record ? 'Nuova operazione' : flow.working ? 'Attendi…' : action}</Text>
                            </LinearGradient>
                        </Pressable>}
                    </View>
                </View>
            </LinearGradient>
        </View>
    </Modal>
}


const styles = StyleSheet.create({
    backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(1,5,15,0.92)', paddingHorizontal: 16, paddingVertical: 38 },
    frame: { width: '100%', maxWidth: 440, maxHeight: '100%', padding: 1.5, borderRadius: 30.5,
        boxShadow: '0 0 10px rgba(0,191,255,0.7), 0 0 30px rgba(0,153,255,0.4), 0 20px 70px rgba(0,0,0,0.6)' },
    panel: { flexShrink: 1, backgroundColor: '#070D20', borderRadius: 29, overflow: 'hidden' },
    headerLight: { position: 'absolute', top: 0, right: 0, left: 0, height: 300 },
    bottomLight: { position: 'absolute', bottom: 0, right: 0, left: 0, height: 350 },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 54, paddingTop: 13, paddingBottom: 25 },
    heading: { flex: 1, transform: [{ translateY: 6 }] },
    title: { color: '#FFFFFF', fontSize: 32, lineHeight: 37, fontWeight: '800', letterSpacing: -0.9, textAlign: 'center' },
    closeIcon: { position: 'absolute', top: 20, right: 14, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#263A51', backgroundColor: 'rgba(17,35,56,0.7)' },
    closeGlyph: { color: '#99AEC6', fontSize: 25, lineHeight: 28 }, scroll: { flexShrink: 1 }, content: { paddingHorizontal: 20, paddingBottom: 18, gap: 14 },
    hero: { padding: 17, borderRadius: 22, borderWidth: 1, borderColor: '#28516D', gap: 9, overflow: 'hidden' },
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 14 },
    overline: { color: '#8CA9C5', fontSize: 9, fontWeight: '700', letterSpacing: 1.5, flexShrink: 1 },
    fundBadge: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6, borderWidth: 1, borderColor: '#477189', backgroundColor: 'rgba(74,185,228,0.08)' },
    fundText: { color: '#A8E6FF', fontSize: 11, fontWeight: '700', letterSpacing: 1 },
    total: { color: '#F4FAFF', fontSize: 40, letterSpacing: -1.7, fontWeight: '700', fontVariant: ['tabular-nums'], marginTop: 4 },
    totalUnit: { color: '#88A9C9', fontSize: 18, fontWeight: '500', letterSpacing: 0 },
    tokenPair: { flexDirection: 'row', gap: 9, alignItems: 'stretch', marginTop: 10 },
    tokenCard: { flex: 1, minWidth: 0, padding: 12, borderRadius: 15, backgroundColor: 'rgba(3,13,28,0.58)', borderWidth: 1, borderColor: '#203E59', gap: 9 },
    tokenHeader: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 27, flexShrink: 0 },
    tokenIcon: { width: 27, height: 27, borderRadius: 9, backgroundColor: 'rgba(38,161,123,0.15)', alignItems: 'center', justifyContent: 'center' },
    fundIcon: { backgroundColor: 'rgba(211,174,77,0.1)' }, iconImage: { width: 23, height: 23, resizeMode: 'contain' },
    tokenUnit: { color: '#CCDEEE', fontSize: 12, fontWeight: '600', flexShrink: 1 },
    tokenAmount: { color: '#F0F9FF', fontSize: 23, lineHeight: 32, minHeight: 36, flexShrink: 0,
        includeFontPadding: true, textAlignVertical: 'center', fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -0.5 },
    plusBadge: { position: 'absolute', top: '50%', left: '50%', width: 22, height: 22, marginLeft: -11, marginTop: -11, borderRadius: 11, backgroundColor: '#173451', borderWidth: 1, borderColor: '#305673', zIndex: 1, alignItems: 'center', justifyContent: 'center' },
    plus: { color: '#84CDE9', fontSize: 16, lineHeight: 19 },
    feeCard: { borderRadius: 18, padding: 16, borderWidth: 1, borderColor: '#203348', backgroundColor: '#0B1A2C', gap: 10 },
    sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 3 }, sectionMark: { width: 3, height: 11, borderRadius: 2, backgroundColor: '#50CFF3' },
    sectionTitle: { color: '#DAE7F4', fontSize: 12, fontWeight: '600' }, label: { color: '#8FA7C2', fontSize: 12, flex: 1 },
    rowValue: { color: '#DCEBFA', fontSize: 12, fontWeight: '600', textAlign: 'right', flexShrink: 1, maxWidth: '60%', fontVariant: ['tabular-nums'] }, cyan: { color: '#67DFFF' },
    minimumBox: { gap: 7 }, minimumValue: { color: '#CADDEF', fontSize: 12, lineHeight: 19 },
    detailCard: { borderWidth: 1, borderColor: '#1D3045', borderRadius: 14 },
    detailToggle: { minHeight: 48, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    detailTitle: { flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 }, detailSymbol: { color: '#6D8CA8', fontSize: 20 }, detailLabel: { color: '#9EB4CB', fontSize: 12, flexShrink: 1 },
    detailChevron: { color: '#76B6D7', fontSize: 21 }, detailContent: { padding: 14, paddingTop: 2, gap: 15 },
    footer: { borderTopWidth: 1, borderTopColor: 'rgba(83,157,224,0.2)', backgroundColor: 'rgba(7,19,43,0.45)', paddingHorizontal: 20, paddingTop: 18, paddingBottom: 30 },
    primary: { minHeight: 52, borderRadius: 15, overflow: 'hidden', borderWidth: 1, borderColor: '#68DAFF', boxShadow: '0 5px 22px rgba(9,158,226,0.2)' },
    primaryGradient: { minHeight: 52, paddingHorizontal: 19, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
    primaryText: { color: '#032440', fontSize: 15, fontWeight: '800', flexShrink: 1, textAlign: 'center' },
    disabled: { opacity: 0.5 }, pressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
    statusCard: { padding: 20, gap: 14, borderRadius: 20, borderWidth: 1, borderColor: '#29435E', backgroundColor: '#0D2035' },
    confirmedCard: { borderColor: '#28584F' }, statusSymbol: { alignSelf: 'center', width: 58, height: 58, borderRadius: 29, backgroundColor: '#15334F', alignItems: 'center', justifyContent: 'center' },
    successMark: { alignItems: 'center', gap: 10 },
    successHalo: { width: 70, height: 70, borderRadius: 35, borderWidth: 1.5, borderColor: '#68E5BA88',
        backgroundColor: '#68E5BA16', alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
    successCheck: { color: '#68E5BA', fontSize: 38, fontWeight: '700' },
    successBadge: { color: '#68E5BA', fontSize: 10, fontWeight: '800', letterSpacing: 1.3, textAlign: 'center' },
    statusGlyph: { color: '#75E6CB', fontSize: 30 }, statusTitle: { color: '#E8F3FD', fontSize: 20, fontWeight: '700', textAlign: 'center' },
    statusNote: { color: '#96AEC7', fontSize: 12, lineHeight: 19, textAlign: 'center' },
    errorBox: { borderRadius: 13, padding: 13, borderWidth: 1, borderColor: '#683B48', backgroundColor: 'rgba(168,61,87,0.09)' },
    error: { color: '#F1A1B1', fontSize: 12, lineHeight: 19 }, loading: { padding: 24, gap: 12, alignItems: 'center' }
})


const designStyles = styles
