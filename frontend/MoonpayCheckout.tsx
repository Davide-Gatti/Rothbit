import React, { useRef, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, StatusBar, Text, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { allowCheckoutNavigation } from './moonpayCheckout'


export function MoonpayCheckout({ url, onClose }: {
    url: string
    onClose(): void
}) {

    const webview = useRef<WebView<{}>>(null)
    const mainUrl = useRef(url)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const text = { color: '#FFFFFF', fontSize: 16 }
    const button = { padding: 16, backgroundColor: '#0758AF', borderRadius: 14 }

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
                {!!error && <>
                    <Text accessibilityLiveRegion="polite" style={text}>{error}</Text>
                    <Pressable accessibilityRole="button" onPress={() => {
                        setError(''); setLoading(true); webview.current?.reload()
                    }} style={button}><Text style={text}>Riprova</Text></Pressable>
                </>}
            </View>
            <View style={{ flex: 1 }}>
            <WebView<{}> ref={webview} source={{ uri: url }} style={{ flex: 1 }}
                originWhitelist={['*']} javaScriptEnabled domStorageEnabled
                mixedContentMode="never" allowFileAccess={false} allowFileAccessFromFileURLs={false}
                allowUniversalAccessFromFileURLs={false} setSupportMultipleWindows={false}
                onShouldStartLoadWithRequest={request => {
                    if (allowCheckoutNavigation(request.url)) return true
                    setError('Questo collegamento non può essere aperto qui. Scegli un altro metodo nel checkout MoonPay.')
                    return false
                }}
                onLoadStart={event => { mainUrl.current = event.nativeEvent.url; setLoading(true) }} onLoadEnd={() => setLoading(false)}
                onError={() => { setLoading(false); setError('MoonPay non raggiungibile. Controlla la connessione e riprova.') }}
                onHttpError={event => {
                    if (event.nativeEvent.url === mainUrl.current) {
                        setLoading(false); setError('Il checkout MoonPay non è disponibile. Riprova.')
                    }
                }}
                onRenderProcessGone={() => { setLoading(false); setError('Checkout interrotto. Riprova.') }}
            />
            {loading && <View pointerEvents="none" style={{ position: 'absolute', top: 12, right: 12,
                padding: 10, borderRadius: 22, backgroundColor: '#061F55' }}>
                <ActivityIndicator accessibilityLabel="Caricamento checkout MoonPay" color="#FFFFFF" />
            </View>}
            </View>
        </View>
    </Modal>
}
