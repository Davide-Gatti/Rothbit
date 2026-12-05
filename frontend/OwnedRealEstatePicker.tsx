import { useResponsiveStyles } from './useResponsiveStyles'
import React from 'react'
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { FundHoldingCard, PropertyHoldingCard } from './RealEstateHoldings'
import {
  ownedRealEstateTokenKey,
  type OwnedRealEstateToken, type RealEstatePortfolio
} from './realEstate'

type Props = {
  visible: boolean
  portfolio: RealEstatePortfolio
  mode: OwnedRealEstateToken['mode'] | null
  modeSelection: React.ReactNode
  selectedKey?: string | null
  copyAddress: (address: string) => Promise<boolean | undefined>
  onSelect: (token: OwnedRealEstateToken) => void
  onBack: () => void
  onClose: () => void
}

export function OwnedRealEstatePicker({ visible, portfolio, mode, modeSelection, selectedKey, copyAddress, onSelect, onBack, onClose }: Props) {
    const styles = useResponsiveStyles(designStyles)

  const selectable = (token: OwnedRealEstateToken, card: React.ReactNode) => (
    <Pressable accessibilityRole="button"
      accessibilityLabel={`Seleziona ${token.mode === 'funds' ? 'fondo' : 'immobile'} ${token.code}`}
      accessibilityState={{ selected: selectedKey === ownedRealEstateTokenKey(token) }}
      onPress={() => onSelect(token)}>
      {card}
    </Pressable>
  )
  const listProps = {
    style: styles.list,
    contentContainerStyle: styles.content,
    extraData: selectedKey,
    keyExtractor: (item: { id: string }) => item.id,
    ListEmptyComponent: <Text style={styles.empty}>
      {mode === 'funds' ? 'Non possiedi ancora quote di fondi immobiliari.' : 'Non possiedi ancora immobili tokenizzati.'}
    </Text>
  }
  return <Modal transparent animationType="fade" visible={visible} onRequestClose={mode == null ? onClose : onBack}>
    <View style={styles.backdrop}>
      <View accessibilityViewIsModal style={styles.panel}>
        <View style={styles.header}>
          {mode != null && <Pressable accessibilityRole="button" accessibilityLabel="Torna alla scelta Fondi o Singolo immobile"
            onPress={onBack} style={styles.close}><Text style={styles.closeText}>‹</Text></Pressable>}
          <Text numberOfLines={1} adjustsFontSizeToFit accessibilityRole="header" style={styles.title}>
            {mode == null ? 'Immobiliare' : mode === 'funds' ? 'Fondi Real Estate' : 'I miei immobili'}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Chiudi selezione token immobiliari"
            onPress={onClose} style={styles.close}><Text style={styles.closeText}>×</Text></Pressable>
        </View>
        {mode == null ? modeSelection : mode === 'funds' ? (
          <FlatList {...listProps} data={portfolio['real-estate-funds']} renderItem={({ item }) => selectable(
            { id: item.id, mode: 'funds', code: item.code, valueUsd: item.valueUsd, propertyAddress: '' },
            <FundHoldingCard item={item} />
          )} />
        ) : (
          <FlatList {...listProps} data={portfolio['my-properties']} renderItem={({ item }) => selectable(
            { id: item.id, mode: 'single-property', code: item.code, valueUsd: item.valueUsd, propertyAddress: item.address },
            <PropertyHoldingCard item={item} copyAddress={copyAddress} />
          )} />
        )}
      </View>
    </View>
  </Modal>
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,18,0.8)', paddingHorizontal: 18 },
  panel: { width: '100%', maxWidth: 376, minHeight: 400, maxHeight: '85%', borderWidth: 2, borderColor: '#D4AF37', borderRadius: 22, backgroundColor: '#010020', paddingHorizontal: 18, paddingTop: 20, paddingBottom: 12 },
  header: { flexDirection: 'row', flexShrink: 0, alignItems: 'center', gap: 8, marginBottom: 14 },
  title: { flex: 1, color: '#FFFFFF', fontSize: 24, fontWeight: '700' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: '#FFFFFF', fontSize: 32 },
  list: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: 18, paddingBottom: 20, gap: 10 },
  empty: { color: '#DDF7FF', textAlign: 'center', fontSize: 18, paddingVertical: 24 }
})


const designStyles = styles
