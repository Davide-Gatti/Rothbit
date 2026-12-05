import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, StatusBar, Text, View } from 'react-native'
import { useMoonPaySdk } from '@moonpay/react-native-moonpay-sdk'
import { allowCheckoutNavigation, isSellCheckoutLocation, validateCheckoutUrl } from './moonpayCheckout'
import { buyErrorMessage } from './buyQuote'
import type { SellDepositRequest } from '../runtime/fiatOperations'


export function MoonpaySellCheckout({ url, environment, onClose, onDeposit, onTransaction, confirmation }: {
    url: string
    environment: 'sandbox' | 'production'
    onClose(): void
    onDeposit(request: SellDepositRequest): Promise<{ hash: string }>
    onTransaction(id: string): void
    confirmation: React.ReactNode
}) {

    const current = useRef({ onClose, onDeposit, onTransaction })
    current.current = { onClose, onDeposit, onTransaction }
    const location = useRef(url)
    const [error, setError] = useState('')
    const [connected, setConnected] = useState(false)
    const signed = validateCheckoutUrl(url, environment, 'sell')
    const { MoonPayWebViewComponent, ready } = useMoonPaySdk({
        // Il SDK ufficiale gestisce gli eventi; legacy conserva tutti i byte dell’URL firmato da WDK.
        sdkConfig: { flow: 'legacy', environment, params: { url: signed }, handlers: {
            onReady: async () => { setConnected(true); setError('') },
            onClose: async () => current.current.onClose(),
            onInitiateDeposit: async request => {
                try {
                    if (!isSellCheckoutLocation(location.current, environment)) throw new Error('Origine deposito non valida')
                    setConnected(true)
                    setError('')
                    const result = await current.current.onDeposit(request)
                    return { depositId: result.hash, cancelTransactionOnError: false }
                } catch (cause) {
                    const message = buyErrorMessage(cause)
                    setError(message)
                    throw new Error(message)
                }
            },
            onTransactionCreated: async request => current.current.onTransaction(request.id),
            onTransactionCompleted: async request => current.current.onTransaction(request.id)
        } }
    })

    useEffect(() => {

        if (!ready || connected) return
        const timer = setTimeout(() => setError('MoonPay non ha attivato il collegamento al wallet. Verifica gli URL autorizzati nell’integrazione MoonPay e riapri il checkout.'), 15000)
        return () => clearTimeout(timer)
    }, [ready, connected])

    return <Modal visible animationType="slide" onRequestClose={onClose}>
        <View style={{ flex: 1, backgroundColor: '#030D24', paddingTop: StatusBar.currentHeight ?? 0 }}>
            <View style={{ paddingHorizontal: 16, paddingVertical: 8, gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
                    <Pressable accessibilityRole="button" accessibilityLabel="Chiudi checkout MoonPay"
                        hitSlop={12} onPress={onClose} style={{ width: 36, height: 36,
                            alignItems: 'center', justifyContent: 'center', borderWidth: 1,
                            borderColor: 'rgba(88, 191, 255, 0.72)', borderRadius: 18,
                            backgroundColor: 'rgba(25, 115, 250, 0.45)' }}>
                        <Text style={{ color: '#FFFFFF', fontSize: 32, fontWeight: '300',
                            lineHeight: 33, transform: [{ translateY: -2 }] }}>‹</Text>
                    </Pressable>
                    <Text style={{ color: 'rgba(55, 140, 255, 0.65)', fontFamily: 'serif', fontSize: 22,
                        fontWeight: '700', transform: [{ translateY: -1 }] }}>Torna al wallet</Text>
                </View>
                {!!error && <Text accessibilityLiveRegion="polite" style={{ color: '#FFFFFF', fontSize: 16 }}>{error}</Text>}
            </View>
            <View style={{ flex: 1 }}>
            {!ready ? <ActivityIndicator /> : <MoonPayWebViewComponent
                mixedContentMode="never" allowFileAccess={false} allowFileAccessFromFileURLs={false}
                allowUniversalAccessFromFileURLs={false} setSupportMultipleWindows={false}
                onShouldStartLoadWithRequest={request => {
                    if (allowCheckoutNavigation(request.url)) return true
                    setError('Questo collegamento non può essere aperto qui. Scegli un altro metodo nel checkout MoonPay.')
                    return false
                }}
                onLoadStart={event => { location.current = event.nativeEvent.url; setConnected(false) }}
                onError={() => setError('MoonPay non raggiungibile. Torna al wallet e riprova.')}
                onHttpError={event => {
                    if (event.nativeEvent.url === location.current) setError('Checkout MoonPay non disponibile. Torna al wallet e riprova.')
                }}
            />}
            {!!confirmation && <ScrollView style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0,
                backgroundColor: '#030D24' }} contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
                keyboardShouldPersistTaps="handled">
                {confirmation}
            </ScrollView>}
            </View>
        </View>
    </Modal>
}
