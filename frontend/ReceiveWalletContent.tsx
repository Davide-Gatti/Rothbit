import { useResponsiveStyles } from './useResponsiveStyles'
import React, { useRef, useState } from 'react'
import { Image, Pressable, StyleSheet, Text, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { requireOptionalNativeModule } from 'expo-modules-core'
import { useRothbitWallet } from '../runtime/useRothbitWallet'


const clipboard = requireOptionalNativeModule<{ setStringAsync(value: string): Promise<boolean> }>('RothbitClipboard')
type ReceiveNetwork = 'bitcoin' | 'ethereum'


export function ReceiveWalletContent({ onConfigureWallet }: { onConfigureWallet(): void }) {
    const styles = useResponsiveStyles(designStyles)


    const wallet = useRothbitWallet()
    const current = useRef(wallet)
    current.current = wallet
    const [copied, setCopied] = useState<{ network: ReceiveNetwork; walletId: string; address: string } | null>(null)
    const [copyError, setCopyError] = useState('')
    const saved = wallet.wallets.some(item => item.exists)
    const unlocked = wallet.walletStatus === 'UNLOCKED' && wallet.activeWalletId != null &&
        wallet.wallets.some(item => item.exists && item.identifier === wallet.activeWalletId)

    const action = (label: string, onPress: () => void) => <Pressable accessibilityRole="button"
        onPress={onPress} style={({ pressed }) => [styles.button, pressed && { opacity: 0.82 }]}>
        <LinearGradient colors={['#0AAEE0', '#0767BC', '#063F88']} style={styles.buttonFill}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.buttonText}>{label}</Text>
        </LinearGradient>
    </Pressable>

    const copyAddress = async (network: ReceiveNetwork, address: string) => {

        const active = current.current
        const walletId = active.activeWalletId
        if (!walletId || active.walletStatus !== 'UNLOCKED') return
        const account = network === 'bitcoin' ? active.bitcoinAccount : active.ethereumAccount
        if (account.address !== address) return
        setCopyError('')
        try {
            const success = await clipboard?.setStringAsync(address)
            const latest = current.current
            const latestAccount = network === 'bitcoin' ? latest.bitcoinAccount : latest.ethereumAccount
            if (latest.activeWalletId !== walletId || latest.walletStatus !== 'UNLOCKED' || latestAccount.address !== address) return
            if (success !== true) { setCopyError('Copia non disponibile. Riprova.'); return }
            setCopied({ network, walletId, address })
        } catch {
            if (current.current.activeWalletId === walletId && current.current.walletStatus === 'UNLOCKED') {
                setCopyError('Copia non disponibile. Riprova.')
            }
        }
    }

    if (!saved || !unlocked) return <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.name}>{saved ? 'Sblocca il tuo wallet' : 'Crea il tuo wallet'}</Text>
        <Text style={styles.description}>{saved
            ? 'Il wallet è salvato. Sbloccalo per visualizzare i tuoi indirizzi di ricezione.'
            : 'Crea o recupera un wallet per ricevere Bitcoin e asset su Ethereum.'}</Text>
        {action(saved ? 'Sblocca wallet' : 'Crea o recupera wallet', onConfigureWallet)}
    </View>

    const addressCard = (network: ReceiveNetwork) => {

        const bitcoin = network === 'bitcoin'
        const name = bitcoin ? 'Bitcoin' : 'Ethereum'
        const account = bitcoin ? wallet.bitcoinAccount : wallet.ethereumAccount
        const address = account.account && account.address ? account.address : null
        const error = account.error || (!bitcoin && wallet.configurationError)
        const didCopy = copied?.network === network && copied.walletId === wallet.activeWalletId && copied.address === address

        return <View style={[styles.card, !bitcoin && styles.nextCard]}>
            <View style={[styles.header, bitcoin ? styles.bitcoinHeader : styles.ethereumHeader]}>
                <Image fadeDuration={0} resizeMethod="resize"
                    source={bitcoin ? require('./images/btc.png') : require('./images/eth.png')}
                    style={bitcoin ? styles.bitcoinIcon : styles.ethereumIcon} />
                <Text accessibilityRole="header" style={[styles.name, bitcoin ? styles.bitcoinName : styles.ethereumName]}>{name}</Text>
            </View>
            <View style={!bitcoin && styles.ethereumDetails}>
            <Text style={styles.network}>{bitcoin
                ? wallet.network === 'testnet' ? 'Bitcoin testnet' : 'Bitcoin Mainnet'
                : wallet.network === 'testnet' ? 'Ethereum Sepolia · testnet' : 'Ethereum Mainnet'}</Text>
            {address ? <>
                <Text style={styles.label}>Il tuo indirizzo:</Text>
                <Text accessibilityLabel={`Indirizzo ${name} ${address}`} selectable style={styles.address}>{address}</Text>
                {action(didCopy ? '✓ Copiato' : 'Copia indirizzo ' + name, () => void copyAddress(network, address))}
                <Text style={styles.description}>{bitcoin
                    ? 'Usa questo indirizzo per ricevere Bitcoin.'
                    : 'usa questo indirizzo per ricevere\nUSDT, XAUT e Asset Immobiliari'}</Text>
            </> : <>
                <Text accessibilityLiveRegion="polite" style={styles.description}>{error
                    ? 'Indirizzo ' + name + ' temporaneamente non disponibile.' + (!bitcoin ? ' La connessione verrà ripristinata automaticamente.' : '')
                    : 'Caricamento indirizzo ' + name + '…'}</Text>
            </>}
            </View>
        </View>
    }

    return <>
        {addressCard('bitcoin')}
        {addressCard('ethereum')}
        {!!copyError && <Text accessibilityLiveRegion="polite" style={styles.description}>{copyError}</Text>}
    </>
}


const styles = StyleSheet.create({
    card: { paddingVertical: 16, paddingHorizontal: 22, borderWidth: 1.5, borderColor: '#58BFFF', borderRadius: 22,
        backgroundColor: 'rgba(9, 34, 92, 0.9)', shadowColor: '#00BFFF', shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.45, shadowRadius: 10, elevation: 6 },
    nextCard: { marginTop: 25, paddingTop: 26 },
    ethereumDetails: { marginTop: 20 },
    header: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, gap: 8 },
    bitcoinHeader: { transform: [{ translateX: -16 }] },
    ethereumHeader: { transform: [{ translateY: 4 }] },
    bitcoinIcon: { width: 114, height: 90, resizeMode: 'contain', transform: [{ scale: 1.02 }] },
    ethereumIcon: { width: 56, height: 56, resizeMode: 'contain', marginLeft: 12, transform: [{ scale: 1.1 }] },
    name: { color: '#FFFFFF', fontSize: 29, fontWeight: '800', flexShrink: 1 },
    bitcoinName: { fontSize: 32, transform: [{ translateX: -9 }] },
    ethereumName: { marginLeft: 16 },
    network: { color: '#35BFFF', fontSize: 14, marginBottom: 12 },
    label: { marginBottom: 6, color: '#B9D9FF', fontSize: 16, fontWeight: '700' },
    address: { paddingVertical: 8, paddingHorizontal: 14, borderWidth: 1, borderColor: 'rgba(88, 191, 255, 0.55)',
        borderRadius: 12, backgroundColor: 'rgba(1, 0, 32, 0.58)', color: '#DDF7FF', fontFamily: 'monospace', fontSize: 14, lineHeight: 21 },
    description: { marginTop: 16, color: 'rgba(221, 247, 255, 0.78)', fontSize: 14, lineHeight: 20, textAlign: 'center' },
    button: { minHeight: 44, marginTop: 12, overflow: 'hidden', borderWidth: 1, borderColor: '#58BFFF', borderRadius: 16 },
    buttonFill: { padding: 12, alignItems: 'center', justifyContent: 'center' },
    buttonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' }
})


const designStyles = styles
