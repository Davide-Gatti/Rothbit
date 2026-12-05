import { Alert } from 'react-native'
import { requireNativeModule } from 'expo-modules-core'
import { createSecureStorage } from '@tetherto/wdk-react-native-secure-storage'
import { WorkletLifecycleService } from '@tetherto/wdk-react-native-core'
import { createCustodyStorage, type CustodyVault } from './custodyStorage'
import { createWalletSession } from './walletSession'


export type WalletProtection = { hardware: 'strongbox' | 'tee' | 'software'; authenticated: boolean; authenticationHardwareEnforced: boolean; deviceSecure: boolean; reduced: boolean }
const native = requireNativeModule<CustodyVault & {
    selectWallet(id: string): void; protection(): WalletProtection; authorize(): Promise<boolean>; sessionValid(): boolean
    lock(): void; remainingGrace(): number; elapsedRealtime(): number; isAuthenticating(): boolean
}>('RothbitCustody')

let protection: WalletProtection | undefined
let accepted: string | undefined
const listeners = new Set<() => void>()

const legacy = createSecureStorage({ logger: {
    debug() {}, info() {}, warn() {}, error() {}
} })

export const walletSession = createWalletSession({
    valid: () => native.sessionValid(),
    authorize: () => native.authorize(),
    consent: async () => {
        protection = native.protection()
        for (const listener of listeners) listener()
        const fingerprint = JSON.stringify(protection)
        if (!protection.reduced || accepted === fingerprint) return
        await new Promise<void>((resolve, reject) => Alert.alert('Protezione ridotta',
            'Questo dispositivo offre una protezione inferiore dei segreti del wallet. Continuando accetti il rischio: configura un PIN e usa un dispositivo con Keystore hardware per una protezione maggiore.', [
                { text: 'Annulla', style: 'cancel', onPress: () => reject(new Error('Modalità ridotta annullata')) },
                { text: 'Accetto e continuo', onPress: () => { accepted = fingerprint; resolve() } }
            ], { cancelable: false }))
    },
    stop: () => WorkletLifecycleService.reset(),
    clear: () => { native.lock(); protectedStorage.clearSession() }
})

export const protectedStorage = createCustodyStorage({
    legacy, vault: native, authorize: walletSession.unlock,
    assertSession: walletSession.assertSession,
    crypto: (method, materials) => WorkletLifecycleService.custody(method, materials)
})

export const secureStorage = createSecureStorage({ protectedStorage })

WorkletLifecycleService.setSessionPolicy({
    assertSession: walletSession.assertSession,
    canResume: walletSession.canResume,
    canSuspend: () => !native.isAuthenticating(),
    remainingGrace: () => native.remainingGrace(),
    onLock: walletSession.invalidate
})

export const androidCustody = {
    selectWallet: (id?: string) => native.selectWallet(JSON.stringify([id || null])),
    isAuthenticating: () => native.isAuthenticating(),
    protection: () => protection,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } }
}
