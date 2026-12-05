// La presentazione iniziale è una preferenza del dispositivo, non uno stato del wallet.
export function shouldShowWalletWelcome(wallets: readonly { exists: boolean }[], dismissed: boolean) {

    return !dismissed && !wallets.some(wallet => wallet.exists)
}


export function normalizeRecoveryPhrase(value: string) {

    return value.trim().split(/\s+/).join(' ')
}
