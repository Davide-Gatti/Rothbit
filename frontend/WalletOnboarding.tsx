import { useResponsiveStyles } from './useResponsiveStyles'
import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import {
    AccessibilityInfo, ActivityIndicator, Animated, AppState, Image,
    KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View
} from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { createMMKV, type MMKV } from 'react-native-mmkv'
import { useWalletManager } from '@tetherto/wdk-react-native-core'
import { androidCustody, walletSession } from '../runtime/androidCustody'
import { useRothbitWallet } from '../runtime/useRothbitWallet'
import { invitationCode, readWalletInvitation, saveWalletInvitation } from '../runtime/walletInvitation'
import { isValidEthereumAddress } from './ethereumAddress'
import { normalizeRecoveryPhrase, shouldShowWalletWelcome } from './walletWelcome'


type Step = 'welcome' | 'invitation' | 'backup' | 'restore' | 'saved' | 'success'
const WalletOnboardingContext = createContext<{ openWalletSetup(): void; getInvitationCode(): string | null } | null>(null)
let preferences: MMKV | undefined


function welcomePreferences() {

    preferences ??= createMMKV({ id: 'rothbit-welcome' })
    return preferences
}


export function useWalletOnboarding() {

    const context = useContext(WalletOnboardingContext)
    if (!context) throw new Error('Il percorso wallet richiede WalletOnboardingProvider')
    return context
}


export function WalletOnboardingProvider({ children }: { children: React.ReactNode }) {
    const styles = useResponsiveStyles(designStyles)


    const manager = useWalletManager()
    const wallet = useRothbitWallet()
    const [initialized, setInitialized] = useState(false)
    const [visible, setVisible] = useState(false)
    const [step, setStep] = useState<Step>('welcome')
    const [mnemonic, setMnemonic] = useState('')
    const [invitation, setInvitation] = useState('')
    const [selectedInvitation, setSelectedInvitation] = useState<string | null | undefined>()
    const [importWords, setImportWords] = useState(() => Array<string>(24).fill(''))
    const recoveryInputs = useRef<(TextInput | null)[]>([])
    const importSeed = importWords.map(word => normalizeRecoveryPhrase(word.toLowerCase())).join(' ').trim()
    const [backupConfirmed, setBackupConfirmed] = useState(false)
    const [busy, setBusy] = useState(false)
    const [foreground, setForeground] = useState(AppState.currentState === 'active')
    const automatic = useRef({ requested: true, failed: false })
    const automaticJob = useRef<{ identifier: string; version: number } | undefined>(undefined)
    const [message, setMessage] = useState('')
    const sequence = useRef(0)
    const running = useRef(false)
    const mounted = useRef(true)
    const opacity = useRef(new Animated.Value(0)).current
    const current = useRef(wallet)
    current.current = wallet

    const clearSecrets = () => {

        setMnemonic('')
        setImportWords(Array<string>(24).fill(''))
        setBackupConfirmed(false)
    }

    const initialize = () => {

        try {
            const dismissed = welcomePreferences().getBoolean('dismissed') === true
            setVisible(shouldShowWalletWelcome(current.current.wallets, dismissed))
            setInitialized(true)
            setMessage('')
        } catch {
            setMessage('Impossibile leggere le preferenze. Riprova per continuare.')
        }
    }

    // MMKV e l’inventario persistito WDK sono letti prima di presentare la home.
    useEffect(() => {

        mounted.current = true
        initialize()
        const subscription = AppState.addEventListener('change', state => {
            setForeground(state === 'active')
            if (state !== 'active') {
                if (!androidCustody.isAuthenticating()) {
                    sequence.current++
                    automatic.current.requested = true
                }
                clearSecrets()
                setStep(value => value === 'backup' || value === 'invitation' ? 'welcome' : value)
            }
        })
        return () => { mounted.current = false; sequence.current++; subscription.remove() }
    }, [])

    useEffect(() => {

        if (!visible) return
        let cancelled = false
        opacity.setValue(0)
        AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
            if (cancelled) return
            if (reduced) opacity.setValue(1)
            else Animated.timing(opacity, { toValue: 1, duration: 350, useNativeDriver: true }).start()
        }).catch(() => { if (!cancelled) opacity.setValue(1) })
        return () => { cancelled = true; opacity.stopAnimation() }
    }, [visible, opacity])

    const openWalletSetup = () => {

        if (running.current) return
        sequence.current++
        clearSecrets()
        setInvitation(''); setSelectedInvitation(undefined)
        setMessage('')
        setStep(current.current.wallets.some(item => item.exists) ? 'saved' : 'welcome')
        setVisible(true)
    }

    const leave = () => {

        if (running.current) return
        try {
            welcomePreferences().set('dismissed', true)
            sequence.current++
            clearSecrets()
            setVisible(false)
        } catch {
            setMessage('Impossibile salvare la tua scelta. Riprova per continuare.')
        }
    }

    const execute = async (action: (version: number) => Promise<void>) => {

        if (running.current) return
        const version = sequence.current
        running.current = true
        setBusy(true)
        setMessage('')
        try { await action(version) }
        catch {
            if (mounted.current && version === sequence.current) {
                setMessage('Operazione non riuscita. Verifica le parole di recupero, se inserite, e riprova. Se hai annullato l’autenticazione, puoi ripeterla.')
            }
        } finally {
            running.current = false
            if (mounted.current) setBusy(false)
        }
    }

    const complete = (version: number) => {

        if (!mounted.current || version !== sequence.current) return
        automatic.current = { requested: false, failed: false }
        clearSecrets()
        setStep('success')
    }

    const finishUnlock = (version: number) => {

        if (!mounted.current || version !== sequence.current) return
        automatic.current = { requested: false, failed: false }
        clearSecrets()
        setVisible(false)
    }

    const startAutomaticUnlock = () => {

        const job = automaticJob.current
        if (!job) return
        automaticJob.current = undefined
        if (!mounted.current || job.version !== sequence.current || AppState.currentState !== 'active') {
            running.current = false
            if (mounted.current) setBusy(false)
            return
        }
        void (async () => {
            try {
                await current.current.unlockWallet(job.identifier)
                finishUnlock(job.version)
            } catch {
                automatic.current.failed = true
                if (mounted.current && job.version === sequence.current) {
                    setMessage('Wallet bloccato. Autenticazione annullata o sblocco non riuscito. Puoi riprovare oppure continuare a esplorare.')
                }
            } finally {
                running.current = false
                if (mounted.current) setBusy(false)
            }
        })()
    }

    const button = (label: string, action: () => void, primary = false, disabled = false) => (
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy || disabled }}
            disabled={busy || disabled} onPress={action}
            style={({ pressed }) => [styles.button, primary && styles.primaryButton,
                (busy || disabled) && styles.disabled, pressed && { opacity: 0.8 }]}>
            {primary && <LinearGradient pointerEvents="none" colors={['#F2D06B', '#D4AF37', '#B8860B']}
                style={StyleSheet.absoluteFill} />}
            <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.buttonText, primary && styles.primaryText]}>{label}</Text>
        </Pressable>
    )

    const startCreation = (code: string | null) => void execute(async version => {

        const selected = code === null ? null : invitationCode(code)
        setSelectedInvitation(selected)
        const phrase = await manager.generateMnemonic(24)
        if (!mounted.current || version !== sequence.current) return
        setMnemonic(phrase)
        setStep('backup')
    })

    const persistSeed = async (seed: string, version: number, code?: string | null) => {

        const identifier = 'rothbit-' + Date.now()
        // Salva prima del wallet: anche un completamento in background conserva l'invito.
        if (code !== undefined) saveWalletInvitation(welcomePreferences(), identifier, code)
        await current.current.restoreWalletFromSeed(seed, identifier)
        complete(version)
    }

    const savedWallets = wallet.wallets.filter(item => item.exists)
    const knownWalletCount = useRef(savedWallets.length)
    // Se il salvataggio WDK termina in background, al ritorno offriamo il wallet già salvato.
    useEffect(() => {

        if (busy) return
        const added = savedWallets.length > knownWalletCount.current
        knownWalletCount.current = savedWallets.length
        if (added && step !== 'success' && step !== 'saved') {
            clearSecrets()
            setStep('saved')
        }
    }, [savedWallets.length, busy, step])

    // Un solo tentativo all'ingresso. L'annullamento richiede un nuovo gesto dell'utente.
    useEffect(() => {

        if (!initialized || !foreground || visible || busy || running.current ||
            androidCustody.isAuthenticating() || wallet.walletStatus === 'LOADING' ||
            !automatic.current.requested || automatic.current.failed || !savedWallets.length) return

        automatic.current.requested = false
        if (wallet.walletStatus === 'UNLOCKED' && walletSession.authorized) return
        const target = savedWallets.find(item => item.identifier === wallet.activeWalletId) ??
            (savedWallets.length === 1 ? savedWallets[0] : undefined)
        clearSecrets()
        setStep('saved')
        setVisible(true)
        setMessage('')
        // Senza un wallet attivo, una lista multipla richiede una scelta esplicita.
        if (!target) return

        // Avvia i dialoghi solo dopo il mount della Modal, che altrimenti può coprirli.
        automaticJob.current = { identifier: target.identifier, version: sequence.current }
        running.current = true
        setBusy(true)
    }, [initialized, foreground, visible, busy, wallet.walletStatus, wallet.activeWalletId, wallet.wallets])

    if (!initialized) return <View style={styles.loading}>
        <ActivityIndicator color="#F6D365" />
        <Text accessibilityLiveRegion="polite" style={styles.body}>{message || 'Prepariamo il tuo spazio…'}</Text>
        {!!message && button('Riprova', initialize, true)}
    </View>

    return <WalletOnboardingContext.Provider value={{ openWalletSetup, getInvitationCode: () => readWalletInvitation(welcomePreferences(), current.current.activeWalletId) }}>
        {children}
        <Modal visible={visible} animationType="fade" onShow={startAutomaticUnlock} onRequestClose={leave} presentationStyle="fullScreen">
            <View style={styles.background}>
                <KeyboardAvoidingView style={styles.flex} enabled={Platform.OS === 'ios'} behavior="padding">
                    <ScrollView contentContainerStyle={[styles.scroll, step === 'restore' && styles.restoreScroll]} keyboardShouldPersistTaps="handled">
                        <Animated.View style={[styles.content, { opacity }]}>
                            {step === 'welcome' && !busy && <Image accessibilityLabel="Rothbit"
                                source={require('./images/rothbitFull.jpeg')} style={styles.fullLogo} />}
                            <View style={step === 'welcome' ? styles.welcomeDetails : undefined}>
                            <Text accessibilityRole="header" numberOfLines={step === 'backup' ? 1 : undefined}
                                adjustsFontSizeToFit={step === 'backup'}
                                style={[styles.title, step === 'welcome' && styles.welcomeTitle, step === 'backup' && styles.backupTitle, step === 'invitation' && styles.invitationTitle, step === 'restore' && styles.restoreTitle, step === 'saved' && styles.savedTitle]}>
                                {step === 'welcome' ? 'Il tuo futuro,\nnel tuo wallet.' : step === 'invitation' ? 'Codice di invito' : step === 'backup' ? 'Frase di recupero' :
                                    step === 'restore' ? <><Text style={styles.restoreGreeting}>Bentornato,</Text>{'\n'}Recupera il tuo wallet.</> : step === 'success' ? 'Il tuo wallet\nè pronto.' : 'Il tuo futuro,\nnel tuo wallet.'}
                            </Text>
                            {step === 'welcome' && <>
                                <View style={styles.welcomeDescription}>
                                    <Text style={[styles.body, styles.welcomeQuote]}>«La libertà assoluta può essere goduta solo quando la proprietà naturalmente posseduta dall’individuo è accessibile, trasferibile e sotto{'\n'}il pieno controllo del proprietario.»</Text>
                                    <Text style={styles.quoteAuthor}>— Murray Rothbard</Text>
                                </View>
                                <View style={styles.welcomeButtons}>
                                {button('Crea il tuo wallet', () => {
                                    setInvitation(''); setSelectedInvitation(undefined); setMessage(''); setStep('invitation')
                                }, true)}
                                {button('Recupera il wallet', () => { clearSecrets(); setStep('restore') })}
                                {button('Esplora prima', leave)}
                                </View>
                            </>}
                            {step === 'invitation' && <>
                                <Text style={[styles.body, styles.invitationDescription]}>Inserisci l’indirizzo Ethereum di chi ti ha invitato.</Text>
                                <LinearGradient colors={['#0C2944', '#071326']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.invitationCard}>
                                    <TextInput accessibilityLabel="Codice di invito" placeholder="0x…"
                                        placeholderTextColor="#7893B0" value={invitation} editable={!busy}
                                        onChangeText={value => { setInvitation(value); setMessage('') }}
                                        autoCapitalize="none" autoCorrect={false} spellCheck={false} autoComplete="off"
                                        importantForAutofill="no" keyboardType="default" returnKeyType="done"
                                        style={[styles.invitationInput, invitation.trim() !== '' && !isValidEthereumAddress(invitation.trim()) && styles.invitationInputInvalid]}
                                        onSubmitEditing={() => { if (isValidEthereumAddress(invitation.trim())) startCreation(invitation) }} />
                                    {invitation.trim() !== '' && !isValidEthereumAddress(invitation.trim()) &&
                                        <Text accessibilityLiveRegion="polite" style={styles.invitationInputHint}>Inserisci l’indirizzo completo, senza abbreviazioni.</Text>}
                                </LinearGradient>
                                {button('Continua con il codice', () => startCreation(invitation), true, !isValidEthereumAddress(invitation.trim()))}
                                {button('Non mi ha invitato nessuno', () => startCreation(null))}
                            </>}
                            {step === 'backup' && <>
                                <Text style={[styles.body, styles.backupDescription]}>Le tue 24 parole sono la chiave per accedere al tuo wallet. Conservale in un luogo sicuro, preferibilmente offline, e non condividerle mai con nessuno. Chiunque entri in possesso di queste parole può accedere ai tuoi fondi.</Text>
                                <View style={styles.words}>
                                    {mnemonic.split(' ').map((word, index) => <View key={index} style={styles.word}>
                                        <Text style={styles.wordNumber}>{index + 1}</Text><Text selectable={false} style={styles.wordText}>{word}</Text>
                                    </View>)}
                                </View>
                                <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: backupConfirmed, disabled: busy }}
                                    disabled={busy} onPress={() => setBackupConfirmed(!backupConfirmed)} style={styles.confirm}>
                                    <Text style={styles.body}>{backupConfirmed ? '✓' : '□'} Ho conservato tutte le 24 parole in ordine</Text>
                                </Pressable>
                                {button('Conferma backup e crea wallet', () => void execute(version => persistSeed(mnemonic, version, selectedInvitation)), true, !backupConfirmed || !mnemonic || selectedInvitation === undefined)}
                            </>}
                            {step === 'restore' && <>
                                <Text style={styles.body}>Inserisci le parole di recupero nell’ordine originale. Verranno utilizzate soltanto sul tuo dispositivo.</Text>
                                <View style={styles.words}>
                                    {importWords.map((word, index) => <View key={index} style={styles.word}>
                                        <Text style={styles.wordNumber}>{index + 1}</Text>
                                        <TextInput ref={input => { recoveryInputs.current[index] = input }}
                                            accessibilityLabel={'Parola di recupero ' + (index + 1)}
                                            placeholder="Parola" placeholderTextColor="#95A8C6"
                                            style={[styles.wordText, styles.wordInput]}
                                            autoCapitalize="none" autoCorrect={false} spellCheck={false}
                                            autoComplete="off" importantForAutofill="no" editable={!busy}
                                            multiline={false} disableFullscreenUI underlineColorAndroid="transparent"
                                            returnKeyType={index === 23 ? 'done' : 'next'}
                                            submitBehavior={index === 23 ? 'blurAndSubmit' : 'submit'}
                                            onSubmitEditing={() => recoveryInputs.current[index + 1]?.focus()}
                                            onBlur={() => setImportWords(current => {
                                                const normalized = normalizeRecoveryPhrase(current[index].toLowerCase())
                                                if (current[index] === normalized) return current
                                                const updated = [...current]
                                                updated[index] = normalized
                                                return updated
                                            })}
                                            value={word} onChangeText={value => {
                                                const words = normalizeRecoveryPhrase(value.toLowerCase()).split(' ')
                                                if (words.length > 24 - index) { setMessage('La frase supera le 24 caselle disponibili.'); return }
                                                setMessage('')
                                                setImportWords(current => {
                                                    const updated = [...current]
                                                    // Durante la digitazione non riscrive il testo composto dalla tastiera.
                                                    if (words.length === 1) updated[index] = value
                                                    else words.forEach((word, offset) => { updated[index + offset] = word })
                                                    return updated
                                                })
                                            }} />
                                    </View>)}
                                </View>
                                {button('Recupera il mio wallet', () => void execute(async version => {
                                    const seed = normalizeRecoveryPhrase(importSeed)
                                    setImportWords(Array<string>(24).fill(''))
                                    await persistSeed(seed, version)
                                }), true, !importSeed || / {2,}/.test(importSeed))}
                            </>}
                            {step === 'saved' && <>
                                <Text style={styles.body}>{wallet.walletStatus === 'UNLOCKED' ? 'Il tuo wallet è già attivo. Sei pronto per continuare.' : 'Il tuo wallet è già salvato. Sbloccalo per utilizzare le tue disponibilità.'}</Text>
                                {wallet.walletStatus === 'UNLOCKED' ? button('Entra in Rothbit', leave, true) : savedWallets.map((item, index) =>
                                    <View key={item.identifier}>{button(savedWallets.length === 1 ? 'Sblocca il wallet' : 'Sblocca wallet ' + (index + 1), () => void execute(async version => {
                                        await current.current.unlockWallet(item.identifier)
                                        finishUnlock(version)
                                    }), true)}</View>)}
                                {wallet.walletStatus !== 'UNLOCKED' && button('Recupera con le parole', () => { clearSecrets(); setMessage(''); setStep('restore') })}
                                {wallet.walletStatus !== 'UNLOCKED' && button('Continua a esplorare', leave)}
                            </>}
                            {step === 'success' && <>
                                <View style={styles.successBadge}><Text style={styles.successMark}>✓</Text></View>
                                <Text style={styles.body}>Benvenuto nel tuo spazio Rothbit. Il wallet è salvato sul tuo dispositivo: puoi iniziare a esplorare.</Text>
                                {button('Entra in Rothbit', leave, true)}
                            </>}
                            {(step === 'invitation' || step === 'backup' || step === 'restore') && button('Indietro', () => {
                                sequence.current++; clearSecrets(); setMessage(''); setStep(step === 'backup' ? 'invitation' : 'welcome')
                            })}
                            {busy && <View style={styles.progress}><ActivityIndicator color="#F6D365" /><Text style={styles.caption}>Preparazione in corso…</Text></View>}
                            {!!message && <Text accessibilityLiveRegion="polite" style={styles.error}>{message}</Text>}
                            </View>
                        </Animated.View>
                    </ScrollView>
                </KeyboardAvoidingView>
            </View>
        </Modal>
    </WalletOnboardingContext.Provider>
}


const styles = StyleSheet.create({
    flex: { flex: 1 },
    background: { flex: 1, backgroundColor: '#000313' },
    loading: { flex: 1, backgroundColor: '#000313', alignItems: 'center', justifyContent: 'center', padding: 28, gap: 20 },
    scroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingTop: 28, paddingBottom: 64 },
    restoreScroll: { justifyContent: 'flex-start' },
    content: { width: '100%', maxWidth: 520, alignSelf: 'center' },
    fullLogo: { width: '92%', height: undefined, aspectRatio: 1, resizeMode: 'contain', alignSelf: 'center', marginBottom: 24, transform: [{ translateY: -16 }] },
    title: { color: '#FFFFFF', fontSize: 38, fontWeight: '700', lineHeight: 46, marginBottom: 20 },
    welcomeTitle: { transform: [{ translateX: 8 }] },
    savedTitle: { fontSize: 40, lineHeight: 48 },
    restoreTitle: { fontSize: 34, lineHeight: 42 },
    restoreGreeting: { fontSize: 38, lineHeight: 46 },
    welcomeDetails: { transform: [{ translateY: -12 }] },
    welcomeButtons: { transform: [{ translateY: 7 }] },
    backupTitle: {
        marginTop: 12,
        fontFamily: Platform.select({ android: 'monospace', ios: 'Menlo', default: 'monospace' }),
        fontWeight: '700',
        fontSize: 30,
        letterSpacing: 2,
        color: '#35BFFF',
        textShadowColor: '#008CFF',
        textShadowOffset: { width: 0, height: 0 },
        textShadowRadius: 12
    },
    invitationTitle: { fontSize: 34, lineHeight: 42, color: '#F1F8FF', marginBottom: 12 },
    invitationDescription: { marginBottom: 24 },
    invitationCard: { borderWidth: 1, borderColor: '#2A718C', borderRadius: 24, padding: 20, marginBottom: 8 },
    invitationInput: { color: '#FFFFFF', fontFamily: 'monospace', fontSize: 13, lineHeight: 20, minHeight: 58, paddingHorizontal: 14, paddingVertical: 16, borderWidth: 1, borderColor: '#438DA9', borderRadius: 14, backgroundColor: '#020B1B' },
    invitationInputInvalid: { borderColor: '#AE8659' },
    invitationInputHint: { color: '#FFD1B8', fontSize: 12, lineHeight: 18, marginTop: 12 },
    body: { color: '#D8E3F5', fontSize: 16, lineHeight: 25 },
    backupDescription: { fontFamily: Platform.select({ android: 'serif', ios: 'TimesNewRomanPSMT', default: 'Times New Roman' }), textAlign: 'justify' },
    welcomeDescription: { marginBottom: 24, transform: [{ translateX: 8 }] },
    welcomeQuote: { fontFamily: Platform.select({ android: 'serif', ios: 'TimesNewRomanPSMT', default: 'Times New Roman' }), fontStyle: 'italic', textAlign: 'left' },
    quoteAuthor: { color: '#D4AF37', fontSize: 16, lineHeight: 24, textAlign: 'right', marginTop: 12,
        fontFamily: Platform.select({ android: 'serif', ios: 'TimesNewRomanPSMT', default: 'Times New Roman' }) },
    button: { minHeight: 58, borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: '#829CC34D', backgroundColor: '#102447', paddingVertical: 16, paddingHorizontal: 16, justifyContent: 'center', marginTop: 12 },
    primaryButton: { borderColor: '#D4AF37' },
    buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600', textAlign: 'center' },
    primaryText: { color: '#14203A' },
    disabled: { opacity: 0.45 },
    caption: { color: '#AFC0DA', fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 16 },
    words: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 24 },
    word: { flexDirection: 'row', alignItems: 'center', gap: 8, width: '47%', padding: 12, borderRadius: 12, backgroundColor: '#112749', borderWidth: 1, borderColor: '#829CC34D' },
    wordNumber: { color: '#35BFFF', fontSize: 15, minWidth: 22, textShadowColor: '#008CFF', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 6 },
    wordText: { color: '#FFFFFF', fontFamily: Platform.select({ android: 'serif', ios: 'TimesNewRomanPSMT', default: 'Times New Roman' }), fontSize: 18, flexShrink: 1 },
    confirm: { paddingVertical: 16 },
    wordInput: { flex: 1, minWidth: 0, padding: 0, height: 28, lineHeight: 24, includeFontPadding: false },
    successBadge: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#123E37', alignItems: 'center', justifyContent: 'center', marginBottom: 24 },
    successMark: { color: '#92E3B0', fontSize: 36 },
    progress: { paddingTop: 20 },
    error: { color: '#FFD1B8', fontSize: 14, lineHeight: 22, marginTop: 20 }
})


const designStyles = styles
