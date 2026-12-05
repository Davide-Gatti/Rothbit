import React from 'react'
import { ScrollView, Text, View } from 'react-native'
import { QuoteCard } from './BuyQuoteCard'
import { SendTransactionResult } from './SendTransactionResult'
import { ratio, formatRatio, quantityText, type Ratio } from './walletSummary'
import type { FundSwapQuote, FundSwapRecord, FundSwapDirection } from '../runtime/fundSwap'


export function FundSwapDetails({ quote, record, busy, preparing, error, availability, walletAddress, amount, direction, category,
    copyText, onReset, euroPerUsd }: {
    quote: FundSwapQuote | null; record: FundSwapRecord | null; busy: boolean; preparing: boolean
    error: string; availability: string; walletAddress: string; amount: string; direction: FundSwapDirection; category: string; euroPerUsd?: Ratio | null
    copyText(value: string): Promise<boolean | undefined>; onReset(): void
}) {
    const route = record?.direction ?? quote?.direction ?? direction
    const buying = route === 'usdt-to-tag' || route === 'usdt-to-property', propertySwap = route === 'usdt-to-property', propertySale = route === 'property-to-usdt'
    const code = record?.category ?? quote?.category ?? category
    const input = propertySale ? 'EUR' : buying ? 'USDT' : code, output = propertySwap ? 'EUR' : buying ? code : 'USDT'
    const propertyPrice = quote?.propertyUnitUsd ?? (record?.propertyUnitUsd
        ? ratio(BigInt(record.propertyUnitUsd.numerator), BigInt(record.propertyUnitUsd.denominator)) : null)
    const outputText = (amount: bigint) => propertySwap
        ? propertyPrice && euroPerUsd ? formatRatio(ratio(amount * propertyPrice.numerator * euroPerUsd.numerator,
            1000000n * propertyPrice.denominator * euroPerUsd.denominator)) : '—'
        : quantityText(amount, 6)
    if (record || busy) return <SendTransactionResult operation="swap"
        record={record ? { status: record.status, amount: propertySale ? record.amountEuroCents! : record.amountIn, recipient: record.pool, fee: record.fee, feeUnit: 'USDT',
            hash: record.hash, userOperationHash: record.hash, transactionHash: record.transactionHash } : null}
        busy={busy} error={error} amount={amount} recipient={record?.pool ?? quote?.pool ?? ''}
        unit={input} decimals={propertySale ? 2 : 6} network="Ethereum Sepolia" fund={{ code, receivedTAG: propertySwap || propertySale ? record?.receivedTAG : undefined }}
        property={propertySwap || propertySale ? { code, address: record?.property ?? quote?.property ?? '', receivedProperty: propertySwap ? record?.received : undefined,
            receivedEuro: propertySwap && record?.received ? outputText(BigInt(record.received)) : undefined } : undefined}
        received={record?.received && !propertySwap ? { amount: record.received, unit: output } : undefined}
        copyText={copyText} onNewSend={onReset} />
    return <View style={{ gap: 4, paddingVertical: 8 }} accessibilityLiveRegion="polite">
        {quote && <QuoteCard received={outputText(quote.amountOut)} unit={output}
            rows={[
                { label: 'Converti', value: (propertySale ? formatRatio(ratio(quote.amountEuroCents!, 100n)) : quantityText(quote.amountIn, 6)) + ' ' + input },
                { label: 'Minimo ricevuto', value: outputText(quote.minAmountOut) + ' ' + output },
                { label: 'Commissione pool', value: propertySwap || propertySale ? '0,5% + 0,2% incluse' : '0,5% inclusa' },
                ...(propertySale && quote.mintedTAG! > quote.tagAmount! ? [{ label: 'Quote fondo ricevute',
                    value: quantityText(quote.mintedTAG! - quote.tagAmount!, 6) + ' ' + code }] : []),
                ...(propertySwap && quote.swapAmountOut! > quote.tagAmount! ? [{ label: 'Quote fondo ricevute',
                    value: quantityText(quote.swapAmountOut! - quote.tagAmount!, 6) + ' ' + code }] : []),
                { label: 'Commissione di rete', value: quantityText(quote.fee, 6) + ' USDT' }
            ]} total={outputText(quote.amountOut)} totalUnit={output}
            wallet={{ label: 'Wallet Ethereum Sepolia', address: walletAddress }} />}
        <ScrollView style={{ height: 40, flexGrow: 0 }}
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
        <Text style={{ color: error ? '#FF8888' : '#AAC6E3', fontSize: error ? 14 : 12, textAlign: 'center' }}>
            {error || (preparing ? 'Preparazione del preventivo…' : availability)}
        </Text>
        </ScrollView>
    </View>
}
