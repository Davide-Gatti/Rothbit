import { useResponsiveStyles } from './useResponsiveStyles'
import React from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { quantityText, formatRatio, ratio } from './walletSummary'
import { formatSellAmount, parseSellAmount } from './sellAmount'
import { QuoteCard } from './BuyQuoteCard'
import { SendTransactionResult } from './SendTransactionResult'
import type { ConversionQuote, ConversionRecord } from '../runtime/propertyConversion'


export function PropertyConversionDetails({ quote, record, busy, preparing, error, availability, walletAddress, amount = '',
    copyText = async () => false, onReset }: {
    quote: ConversionQuote | null; record: ConversionRecord | null; busy: boolean; preparing: boolean
    error: string; availability: string; walletAddress: string; amount?: string; onReset(): void
    copyText?(value: string): Promise<boolean | undefined>
}) {
    const styles = useResponsiveStyles(designStyles)


    const reverse = (record?.direction ?? quote?.direction) === 'tag-to-property'
    const receivedEuro = record?.receivedProperty && record.propertyEuro
        ? formatRatio(ratio(BigInt(record.receivedProperty) * BigInt(record.propertyEuro.numerator), BigInt(record.propertyEuro.denominator))) : undefined
    const depositCents = typeof quote?.amountEuroCents === 'bigint' ? quote.amountEuroCents.toString() : parseSellAmount(amount, 2)
    if (record || busy) return <SendTransactionResult operation="swap"
        record={record ? { status: record.status, amount: record.amount, recipient: record.pool, fee: record.fee, feeUnit: 'USDT',
            hash: record.hash, userOperationHash: record.hash, transactionHash: record.transactionHash } : null}
        busy={busy} error={error} amount={amount} recipient={record?.pool ?? quote?.pool ?? ''}
        unit="EUR" decimals={2} network="Ethereum Sepolia"
        fund={record ? { code: record.category, receivedTAG: reverse ? undefined : record.receivedTAG } : quote ? { code: quote.category } : undefined}
        property={reverse ? { code: record?.category ?? quote?.category ?? '', address: record?.property ?? quote?.property ?? '',
            receivedProperty: record?.receivedProperty, receivedEuro } : undefined}
        copyText={copyText} onNewSend={onReset} />
    const status = preparing ? 'Preparazione del preventivo…' : ''
    return <View accessibilityLiveRegion="polite" style={styles.details}>
        {quote && !record && <>
            <QuoteCard received={reverse ? formatRatio(quote.euro) : quantityText(quote.netTAG, 6)} unit={reverse ? 'EUR' : quote.category}
                rows={[
                    { label: reverse ? 'Converti' : 'Depositi', value: (depositCents ? formatSellAmount(depositCents, 2) : '—') + ' EUR' },
                    { label: 'Commissione di rete', value: quantityText(quote.fee, 6) + ' USDT' }
                ]}
                total={reverse ? formatRatio(quote.euro) : quantityText(quote.netTAG, 6)} totalUnit={reverse ? 'EUR' : quote.category}
                wallet={{ label: 'Wallet Ethereum Sepolia', address: walletAddress }} />

        </>}
        <ScrollView style={styles.messages} contentContainerStyle={styles.messagesContent}
            nestedScrollEnabled showsVerticalScrollIndicator={false}>
            {!!status && <Text style={styles.text}>{status}</Text>}
            {quote && !record && quote.feeBalance < quote.maxFee && <Text style={styles.error}>Saldo USDT insufficiente per le commissioni</Text>}
            {!!error && <Text style={styles.error}>{error}</Text>}
            {!record && !error && !!availability && <Text style={styles.note}>{availability}</Text>}
        </ScrollView>
    </View>
}


const styles = StyleSheet.create({
    details: { gap: 4, paddingVertical: 8 },
    messages: { height: 40, flexGrow: 0 },
    messagesContent: { flexGrow: 1, justifyContent: 'center', gap: 4 },
    text: { color: '#DDF7FF', fontSize: 14, textAlign: 'center' },
    note: { color: '#AAC6E3', fontSize: 12, textAlign: 'center' },
    error: { color: '#FF8888', fontSize: 14, textAlign: 'center' }
})


const designStyles = styles
