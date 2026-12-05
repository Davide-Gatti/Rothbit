import { useResponsiveStyles } from './useResponsiveStyles'
import React, { useEffect, useRef, useState } from 'react'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { usdAsEur } from './currency'
import {
  abbreviatePropertyAddress, liquidityYieldPercent,
  type PropertyHolding, type FundHolding, type LiquidityHolding, type RealEstatePortfolio
} from './realEstate'

type CopyAddress = (address: string) => Promise<boolean | undefined>
const percent = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 })
const signedPercent = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2, signDisplay: 'exceptZero' })

function Card({ children }: { children: React.ReactNode }) {
    const styles = useResponsiveStyles(designStyles)

  return <View style={styles.outer}><View style={styles.card}>
    <View pointerEvents="none" style={styles.innerBorder} />
    {children}
  </View></View>
}

export function PropertyHoldingCard({ item, copyAddress }: { item: PropertyHolding; copyAddress: CopyAddress }) {
    const styles = useResponsiveStyles(designStyles)

  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const generation = useRef(0)
  useEffect(() => {
    setCopied(false)
    return () => {
      generation.current += 1
      if (timer.current != null) clearTimeout(timer.current)
    }
  }, [item.id, item.address])
  const copy = async () => {
    const request = ++generation.current
    try {
      const success = await copyAddress(item.address)
      if (success !== true || request !== generation.current) return
      setCopied(true)
      if (timer.current != null) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 3000)
    } catch {
      // A failed clipboard write must not display a success confirmation.
    }
  }
  return <Card>
    <View style={[styles.row, styles.divider]}>
      <View style={[styles.cell, styles.rightBorder]}>
        <Text style={styles.label}>la tua quota</Text>
        <Text style={[styles.text, styles.share]}>{percent.format(item.sharePercent)}%</Text>
      </View>
      <View style={styles.cell}><Text style={[styles.text, styles.code]}>{item.code}</Text></View>
    </View>
    <View style={styles.row}>
      <View style={[styles.cell, styles.rightBorder]}><Text style={styles.text}>{item.valueText ?? usdAsEur(item.valueUsd)}</Text></View>
      <View style={[styles.cell, styles.addressCell]}>
        {copied ? <Text accessibilityLiveRegion="polite" style={styles.text}>✓ Copiato</Text> : <>
          <Text style={[styles.text, styles.address]}>{abbreviatePropertyAddress(item.address)}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`Copia indirizzo immobile ${item.code}`}
            accessibilityHint="Copia l’indirizzo completo negli appunti" onPress={(event) => { event.stopPropagation(); void copy() }} style={styles.copyButton}>
            <View accessible={false} style={styles.copyIcon}>
              <View style={styles.copyBack} /><View style={styles.copyFront} />
            </View>
          </Pressable>
        </>}
      </View>
    </View>
  </Card>
}

export function FundHoldingCard({ item }: { item: FundHolding }) {
    const styles = useResponsiveStyles(designStyles)

  return <Card><View style={styles.row}>
    <View style={[styles.cell, styles.fundCell, styles.rightBorder]}><Text style={[styles.text, styles.code]}>{item.code}</Text></View>
    <View style={[styles.cell, styles.fundCell]}><Text style={styles.text}>{item.valueText ?? usdAsEur(item.valueUsd)}</Text></View>
  </View></Card>
}

export function LiquidityHoldingCard({ item }: { item: LiquidityHolding }) {
    const styles = useResponsiveStyles(designStyles)

  const yieldPercent = liquidityYieldPercent(item.initialValueUsd, item.currentValueUsd)
  return <Card><View style={styles.liquidity}>
    <Text style={[styles.text, styles.pair]}>{item.baseToken} / {item.propertyToken}</Text>
    {item.valueText ? <View style={styles.values}>
      <Text style={[styles.text, styles.value]}>{item.valueText}</Text>
      <Text style={styles.text}>{item.positionText}</Text>
      {!!item.notice && <Text style={styles.text}>{item.notice}</Text>}
    </View> : <View style={styles.values}>
      <Text style={[styles.text, styles.value]}>{usdAsEur(item.initialValueUsd)}</Text>
      <Text accessible={false} style={styles.text}>→</Text>
      <Text style={[styles.text, styles.value]}>{usdAsEur(item.currentValueUsd)}</Text>
      <Text style={[styles.text, styles.value]}>{yieldPercent == null ? '—' : `(${signedPercent.format(yieldPercent)}%)`}</Text>
    </View>}
  </View></Card>
}

type Props = {
  portfolio: RealEstatePortfolio
  section: keyof RealEstatePortfolio
  title: string
  description: string
  copyAddress: CopyAddress
  notice?: string
}
const emptyMessages = {
  'my-properties': 'Non possiedi ancora immobili tokenizzati.',
  'real-estate-funds': 'Non possiedi ancora quote di fondi immobiliari.',
  'liquidity-mining': 'Non hai posizioni di liquidity mining.'
}

export function RealEstateHoldings({ portfolio, section, title, description, copyAddress, notice }: Props) {
    const styles = useResponsiveStyles(designStyles)

  const awaitingConfirmation = section === 'my-properties' && notice === 'Non aggiornato'
  const noticeText = awaitingConfirmation ? 'In attesa di conferma' : notice
  const common = {
    style: styles.list,
    contentContainerStyle: styles.listContent,
    ListHeaderComponent: <View style={styles.header}>
      <Text numberOfLines={1} adjustsFontSizeToFit accessibilityRole="header" style={styles.title}>{title}</Text>
      <Text style={styles.description}>{description}</Text>
      {awaitingConfirmation ? <View accessible accessibilityLiveRegion="polite" accessibilityLabel={noticeText} style={styles.pendingNotice}>
        <Text accessible={false} style={styles.pendingIcon}>◷</Text>
        <Text style={styles.pendingText}>{noticeText}</Text>
      </View> : noticeText ? <Text style={styles.description}>{noticeText}</Text> : null}
    </View>,
    ListEmptyComponent: <Text style={styles.empty}>{noticeText || emptyMessages[section]}</Text>,
    keyExtractor: (item: { id: string }) => item.id
  }
  switch (section) {
    case 'my-properties': return <FlatList {...common} data={portfolio[section]}
      renderItem={({ item }) => <PropertyHoldingCard item={item} copyAddress={copyAddress} />} />
    case 'real-estate-funds': return <FlatList {...common} data={portfolio[section]}
      renderItem={({ item }) => <FundHoldingCard item={item} />} />
    case 'liquidity-mining': return <FlatList {...common} data={portfolio[section]}
      renderItem={({ item }) => <LiquidityHoldingCard item={item} />} />
  }
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  listContent: { paddingHorizontal: 18, paddingBottom: 20, gap: 10 },
  header: { paddingBottom: 14, gap: 12 },
  title: { color: '#FFFFFF', fontFamily: 'sans-serif-condensed', fontSize: 44, fontWeight: '700', textAlign: 'center' },
  description: { color: '#DDF7FF', fontFamily: 'TimesNewRoman', fontSize: 18, lineHeight: 25, textAlign: 'justify', marginHorizontal: 12 },
  pendingNotice: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 12, paddingHorizontal: 14, paddingVertical: 12,
    borderRadius: 12, borderWidth: 1, borderColor: '#D4AF37', backgroundColor: 'rgba(0, 0, 18, 0.55)' },
  pendingIcon: { color: '#FFD36A', fontSize: 25 },
  pendingText: { color: '#FFD36A', fontSize: 16, fontWeight: '700', flexShrink: 1 },
  empty: { color: '#DDF7FF', textAlign: 'center', fontSize: 18, paddingVertical: 24 },
  outer: { padding: 1, borderWidth: 1.25, borderColor: '#000000', borderRadius: 18, backgroundColor: '#000000', marginVertical: 4 },
  card: { borderWidth: 2, borderRadius: 16, borderColor: '#00BFFF', backgroundColor: '#010020', boxShadow: '0 0 10px 2px rgba(0, 191, 255, 0.75)' },
  innerBorder: { position: 'absolute', top: 2, right: 2, bottom: 2, left: 2, borderWidth: 1.25, borderColor: '#00BFFF', borderRadius: 14 },
  row: { flexDirection: 'row', alignItems: 'stretch' },
  cell: { flex: 1, minWidth: 0, minHeight: 68, padding: 9, alignItems: 'center', justifyContent: 'center' },
  fundCell: { minHeight: 82 },
  divider: { borderBottomWidth: 2, borderColor: '#00BFFF' },
  rightBorder: { borderRightWidth: 2, borderColor: '#00BFFF' },
  text: { color: '#00BFFF', fontFamily: 'sans-serif-black', fontSize: 19, fontWeight: '900', textAlign: 'center', flexShrink: 1 },
  label: { color: '#00BFFF', fontFamily: 'TimesNewRoman', fontSize: 20, fontWeight: '700', textAlign: 'center' },
  share: { fontSize: 30 },
  code: { fontSize: 22, letterSpacing: 0.7 },
  addressCell: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, paddingTop: 15, paddingBottom: 3 },
  address: { fontSize: 15 },
  copyButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: '#00BFFF', borderRadius: 7, backgroundColor: 'rgba(0, 191, 255, 0.12)' },
  copyIcon: { width: 15, height: 15 },
  copyBack: { position: 'absolute', top: 0, left: 0, width: 10, height: 11, borderWidth: 1.25, borderColor: '#00BFFF', borderRadius: 2 },
  copyFront: { position: 'absolute', bottom: 0, right: 0, width: 10, height: 11, borderWidth: 1.25, borderColor: '#00BFFF', borderRadius: 2, backgroundColor: '#010020' },
  liquidity: { minHeight: 82, padding: 14, gap: 12 },
  pair: { fontSize: 18, textAlign: 'left' },
  values: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  value: { fontSize: 14 }
})


const designStyles = styles
