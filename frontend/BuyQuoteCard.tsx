import React, { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import type { FiatAsset, FiatQuote } from '../runtime/fiatOperations'
import { useResponsiveStyles } from './useResponsiveStyles'


function amount(value: string, decimals: number) {

    const digits = value.padStart(decimals + 1, '0')
    return digits.slice(0, -decimals) + ',' + digits.slice(-decimals)
}


// La stessa struttura presenta i preventivi di acquisto, vendita e conversione.
export function QuoteCard({ received, unit, rows, total, totalUnit, wallet }: {
    received: string; unit: string; rows: { label: string; value: string }[]
    total: string; totalUnit: string; wallet: { label: string; address: string }
}) {

    const [showAddress, setShowAddress] = useState(false)
    const styles = useResponsiveStyles(quoteStyles)
    const { label, value, row } = styles

    return <LinearGradient colors={['#103A78', '#08234F']}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={styles.card}>
        <View style={{ gap: 8 }}>
            <Text style={label}>Ricevi circa</Text>
            <Text adjustsFontSizeToFit minimumFontScale={0.65} numberOfLines={1}
                style={styles.received}>
                {received} <Text style={styles.unit}>{unit}</Text>
            </Text>
        </View>
        <View style={{ gap: 14, paddingTop: 20, borderTopWidth: 1, borderTopColor: '#28517F' }}>
            {rows.map(item => <View key={item.label} style={row}>
                <Text numberOfLines={1} adjustsFontSizeToFit style={[label, styles.column]}>{item.label}</Text><Text adjustsFontSizeToFit minimumFontScale={0.65} numberOfLines={1}
                    style={[value, styles.column]}>{item.value}</Text>
            </View>)}
        </View>
        <View style={[row, styles.totalRow]}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.totalLabel}>Totale previsto</Text>
            <Text adjustsFontSizeToFit minimumFontScale={0.75} numberOfLines={1}
                style={styles.total}>
                {total} {totalUnit}
            </Text>
        </View>
        <View style={{ gap: 10 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={showAddress ? 'Nascondi indirizzo del wallet' : 'Mostra indirizzo completo del wallet'}
                accessibilityState={{ expanded: showAddress }} onPress={() => setShowAddress(!showAddress)} style={row}>
                <Text numberOfLines={1} adjustsFontSizeToFit style={[label, styles.column]}>{wallet.label}</Text>
                <Text style={{ color: '#72CFFF', fontSize: 14, fontWeight: '600' }}>{showAddress ? 'Nascondi' : 'Mostra'}</Text>
            </Pressable>
            <Text selectable={showAddress} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.65}
                style={styles.address}>
                {showAddress ? wallet.address : wallet.address.slice(0, 12) + '…' + wallet.address.slice(-8)}
            </Text>
        </View>
    </LinearGradient>
}


const quoteStyles = {
    label: { color: '#B6CFEB', fontSize: 15 },
    value: { color: '#FFFFFF', fontSize: 17, fontWeight: '600' as const, textAlign: 'right' as const },
    row: { flexDirection: 'row' as const, justifyContent: 'space-between' as const, alignItems: 'center' as const, gap: 16 },
    column: { flex: 1, minWidth: 0 },
    card: { marginTop: 12, borderRadius: 26, padding: 22, gap: 22, borderWidth: 1, borderColor: '#397BB5' },
    received: { color: '#FFFFFF', fontSize: 30, fontWeight: '700' as const, fontVariant: ['tabular-nums' as const] },
    unit: { color: '#72CFFF', fontSize: 19 },
    totalRow: { backgroundColor: '#124A83', borderRadius: 16, padding: 16 },
    totalLabel: { color: '#DCEEFF', fontSize: 16, fontWeight: '600' as const, flex: 1, minWidth: 0 },
    total: { color: '#FFFFFF', fontSize: 23, fontWeight: '700' as const, flex: 1, minWidth: 0, textAlign: 'right' as const, fontVariant: ['tabular-nums' as const] },
    address: { minHeight: 40, color: '#DCE8F6', fontFamily: 'monospace', fontSize: 13, lineHeight: 20 }
}


export function BuyQuoteCard({ quote, direction = 'buy' }: {
    quote: FiatQuote & { asset: FiatAsset; illustrative?: boolean }
    direction?: 'buy' | 'sell'
}) {

    const bitcoin = quote.asset === 'btc'
    const selling = direction === 'sell'
    const receivedDecimals = quote.decimals + (quote.asset === 'xaut' && quote.sandbox && !selling ? 2 : 0)
    return <QuoteCard
        received={selling ? amount(quote.fiatAmount, 2) : amount(quote.cryptoAmount, receivedDecimals)}
        unit={selling ? 'EUR' : quote.asset.toUpperCase()}
        rows={[
            { label: selling ? 'Vendi' : 'Importo', value: selling
                ? amount(quote.cryptoAmount, quote.decimals) + ' ' + quote.asset.toUpperCase() : amount(quote.fiatAmount, 2) + ' EUR' },
            { label: 'Commissioni', value: (quote.illustrative ? '—' : amount(quote.fee, 2)) + ' EUR' }
        ]}
        total={amount(selling ? quote.fiatAmount : (BigInt(quote.fiatAmount) + BigInt(quote.fee)).toString(), 2)} totalUnit="EUR"
        wallet={{ label: selling ? 'Wallet di rimborso' : 'Wallet ' + (bitcoin ? 'Bitcoin' : 'Ethereum'), address: quote.recipient }} />
}
