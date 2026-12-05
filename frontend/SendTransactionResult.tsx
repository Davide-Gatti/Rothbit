import { useResponsiveStyles } from './useResponsiveStyles'
import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import type { SendRecord } from '../runtime/sendTransaction'
import { quantityText } from './walletSummary'
import { parseSellAmount } from './sellAmount'
import { sendResultPresentation } from './sendResult'


type CopyField = 'recipient' | 'transaction' | 'ethereumTransaction' | 'property'


export function SendTransactionResult({ record, busy, error, amount, recipient, unit, decimals, network, copyText, onNewSend,
    operation = 'send', fund, property, received }: {
    record: SendRecord | null
    busy: boolean
    error: string
    amount: string
    recipient: string
    unit: string
    decimals: number
    network: string
    copyText(value: string): Promise<boolean | undefined>
    onNewSend(): void
    received?: { amount: string; unit: string }
    operation?: 'send' | 'swap'
    fund?: { code: string; receivedTAG?: string }
    property?: { code: string; address: string; receivedProperty?: string; receivedEuro?: string }
}) {
    const styles = useResponsiveStyles(designStyles)


    const [details, setDetails] = useState(false)
    const [copied, setCopied] = useState<CopyField | null>(null)
    const generation = useRef(0)
    const swapping = operation === 'swap'
    const presentation = sendResultPresentation(record, busy, error, operation)
    const value = record?.amount ?? parseSellAmount(amount, decimals)
    const to = record?.recipient ?? recipient.trim()
    useEffect(() => {
        setDetails(false)
        setCopied(null)
        return () => { generation.current++ }
    }, [record?.hash, record?.transactionHash, to])
    const copy = async (field: CopyField) => {
        const text = field === 'property' ? property?.address : field === 'recipient' ? to : field === 'ethereumTransaction' ? record?.transactionHash : record?.hash
        if (!text) return
        const version = ++generation.current
        setCopied(null)
        try {
            const success = await copyText(text)
            if (success === true && version === generation.current) setCopied(field)
        } catch { if (version === generation.current) setCopied(null) }
    }
    const copyButton = (field: CopyField, inDetails = false) => <Pressable accessibilityRole="button"
        accessibilityLabel={field === 'property' ? 'Copia indirizzo dell’immobile' : field === 'recipient' ? swapping ? 'Copia indirizzo della pool' : 'Copia indirizzo del destinatario' : field === 'ethereumTransaction' ? 'Copia hash della transazione Ethereum' : 'Copia ID della transazione'}
        accessibilityHint={copied === field ? 'Copiato negli appunti' : 'Copia il valore completo negli appunti'}
        hitSlop={6} onPress={() => void copy(field)} style={[styles.copyButton, inDetails && styles.detailCopyButton]}>
        {copied === field ? <Text accessibilityLiveRegion="polite" style={styles.copyCheck}>✓</Text>
            : <View accessible={false} style={styles.copyIcon}><View style={styles.copyBack} /><View style={styles.copyFront} /></View>}
    </Pressable>
    return <LinearGradient colors={['#102C53', '#07182F']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={[styles.card, { borderColor: presentation.color + '66' }]}>
        <View accessibilityLiveRegion="polite" style={styles.hero}>
            <View style={[styles.halo, { borderColor: presentation.color + '88', backgroundColor: presentation.color + '16' }]}>
                {busy ? <ActivityIndicator size="large" color={presentation.color} />
                    : <Text accessible={false} style={[styles.icon, { color: presentation.color }]}>{presentation.icon}</Text>}
            </View>
            <Text style={[styles.badge, { color: presentation.color }]}>{presentation.label}</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit accessibilityRole="header" style={styles.title}>{presentation.title}</Text>
            <Text style={styles.description}>{presentation.description}</Text>
        </View>
        {value != null && <View style={styles.amountBox}>
            <Text style={styles.label}>{record?.status === 'confirmed' ? swapping ? 'Hai convertito' : 'Hai inviato' : 'Importo richiesto'}</Text>
            <Text adjustsFontSizeToFit minimumFontScale={0.6} numberOfLines={1} style={styles.amount}>
                {quantityText(BigInt(value), decimals)} <Text style={styles.unit}>{unit}</Text>
            </Text>
        </View>}
        <View style={styles.summary}>
            <View style={styles.row}><Text style={styles.label}>Rete</Text><Text style={styles.value}>{network}</Text></View>
            {received && record?.status === 'confirmed' && <View style={styles.row}>
                <Text style={styles.label}>Token ricevuti</Text>
                <Text style={styles.value}>{quantityText(BigInt(received.amount), 6)} {received.unit}</Text>
            </View>}
            {fund && <View style={styles.row}><Text style={styles.label}>Fondo</Text><Text style={styles.value}>{fund.code}</Text></View>}
            {fund?.receivedTAG !== undefined && record?.status === 'confirmed' && <View style={styles.row}>
                <Text style={styles.label}>Quote ricevute</Text>
                <Text style={styles.value}>{quantityText(BigInt(fund.receivedTAG), 6)} {fund.code}</Text>
            </View>}
            {property?.receivedEuro !== undefined && record?.status === 'confirmed' && <View style={styles.row}>
                <Text style={styles.label}>Valore quota immobile ricevuta</Text>
                <Text style={styles.value}>{property.receivedEuro} EUR</Text>
            </View>}
            {record && <View style={styles.row}>
                <Text style={styles.label}>{swapping ? 'Commissione preventivata' : 'Commissione'}</Text>
                <Text style={styles.value}>{quantityText(BigInt(record.fee), record.feeUnit === 'USDT' ? 6 : decimals)} {record.feeUnit ?? unit}</Text>
            </View>}
            {!!to && <View style={styles.recipient}>
                <Text style={styles.label}>{swapping ? 'Pool del fondo' : 'Destinatario'}</Text>
                <View style={styles.copyRow}>
                    <Text style={[styles.address, styles.copyValue]}>{to.length > 22 ? to.slice(0, 10) + '…' + to.slice(-8) : to}</Text>
                    {copyButton('recipient')}
                </View>
            </View>}
        </View>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: details }}
            accessibilityLabel={details ? swapping ? 'Nascondi dettagli dello scambio' : 'Nascondi dettagli dell’invio'
                : swapping ? 'Mostra dettagli dello scambio' : 'Mostra dettagli dell’invio'}
            onPress={() => setDetails(!details)} style={styles.detailsButton}>
            <Text style={styles.detailsLabel}>{details ? 'Nascondi dettagli' : swapping ? 'Dettagli dello scambio' : 'Dettagli dell’invio'}</Text>
            <Text accessible={false} style={styles.detailsLabel}>{details ? '−' : '+'}</Text>
        </Pressable>
        {details && <View style={styles.details}>
            {property && <View style={styles.detailField}>
                <Text style={styles.label}>Immobile {property.code}</Text>
                <View style={styles.copyRow}>
                    <Text selectable numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}
                        style={[styles.fullAddress, styles.copyValue]}>{property.address}</Text>
                    {copyButton('property', true)}
                </View>
                {property.receivedProperty !== undefined && record?.status === 'confirmed' && <View style={styles.row}>
                    <Text style={styles.label}>Quote immobile ricevute</Text>
                    <Text style={styles.value}>{quantityText(BigInt(property.receivedProperty), 6)} Property</Text>
                </View>}
            </View>}
            {!!to && <View style={styles.detailField}><Text style={styles.label}>Indirizzo completo</Text>
                <View style={styles.copyRow}>
                    <Text selectable numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}
                        style={[styles.fullAddress, styles.copyValue]}>{to}</Text>
                    {copyButton('recipient', true)}
                </View>
            </View>}
            {record?.hash && <View style={styles.detailField}>
                <Text style={styles.label}>{record.userOperationHash ? 'Hash UserOperation' : 'ID della transazione'}</Text>
                <View style={styles.copyRow}>
                    <Text selectable numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}
                        style={[styles.fullAddress, styles.copyValue]}>{record.hash}</Text>
                    {copyButton('transaction', true)}
                </View>
            </View>}
            {record?.transactionHash && <View style={styles.ethereumHashField}>
                <Text style={styles.label}>Hash transazione Ethereum</Text>
                <View style={styles.copyRow}>
                    <Text selectable numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}
                        style={[styles.fullAddress, styles.copyValue]}>{record.transactionHash}</Text>
                    {copyButton('ethereumTransaction', true)}
                </View>
            </View>}
        </View>}
        {presentation.canRestart && <Pressable accessibilityRole="button" accessibilityLabel={swapping ? 'Prepara un nuovo scambio' : 'Prepara un nuovo invio'}
            onPress={onNewSend} style={({ pressed }) => [styles.action, pressed && { opacity: 0.8 }]}>
            <LinearGradient colors={['#159DE5', '#0862B5']} style={styles.actionGradient}>
                <Text style={styles.actionText}>{swapping ? 'Nuovo scambio' : 'Nuovo invio'}</Text>
            </LinearGradient>
        </Pressable>}
    </LinearGradient>
}


const styles = StyleSheet.create({
    card: { padding: 16, gap: 20, borderRadius: 24, borderWidth: 1.5 },
    hero: { alignItems: 'center', gap: 10 },
    halo: { width: 70, height: 70, borderRadius: 35, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
    icon: { fontSize: 38, fontWeight: '700' },
    badge: { fontSize: 10, fontWeight: '800', letterSpacing: 1.3, textAlign: 'center' },
    title: { color: '#FFFFFF', fontSize: 25, fontWeight: '800', textAlign: 'center' },
    description: { color: '#B6CFEB', fontSize: 14, lineHeight: 21, textAlign: 'center' },
    amountBox: { alignItems: 'center', gap: 8, padding: 18, borderRadius: 18, backgroundColor: 'rgba(59, 148, 226, 0.1)' },
    amount: { color: '#FFFFFF', fontSize: 32, fontWeight: '800', fontVariant: ['tabular-nums'] },
    unit: { color: '#79DFFF', fontSize: 18 },
    summary: { gap: 14 },
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
    label: { color: '#B6CFEB', fontSize: 13 },
    value: { color: '#FFFFFF', fontSize: 14, fontWeight: '600', flexShrink: 1 },
    recipient: { padding: 14, gap: 8, backgroundColor: 'rgba(0, 0, 18, 0.3)', borderRadius: 14 },
    address: { color: '#DDF7FF', fontSize: 14 },
    detailsButton: { minHeight: 44, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderColor: '#24486B', paddingTop: 10 },
    detailsLabel: { color: '#79DFFF', fontSize: 14, fontWeight: '600' },
    details: { gap: 18 },
    detailField: { gap: 4 },
    ethereumHashField: { gap: 2 },
    fullAddress: { color: '#DDF7FF', fontFamily: 'monospace', fontSize: 12, lineHeight: 19 },
    copyRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    copyValue: { flex: 1, minWidth: 0 },
    copyButton: { width: 32, height: 32, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#285985', borderRadius: 7, transform: [{ translateY: -3 }] },
    detailCopyButton: { transform: [{ translateY: -5 }] },
    copyIcon: { width: 16, height: 16 },
    copyBack: { position: 'absolute', top: 0, left: 0, width: 11, height: 12, borderWidth: 1.3, borderColor: '#79DFFF', borderRadius: 2 },
    copyFront: { position: 'absolute', bottom: 0, right: 0, width: 11, height: 12, borderWidth: 1.3, borderColor: '#79DFFF', backgroundColor: '#102C53', borderRadius: 2 },
    copyCheck: { color: '#68E5BA', fontSize: 19, fontWeight: '700' },
    action: { overflow: 'hidden', borderRadius: 16 },
    actionGradient: { minHeight: 50, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
    actionText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' }
})


const designStyles = styles
