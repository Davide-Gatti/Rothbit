import { isValidEthereumAddress } from '../frontend/ethereumAddress'


export type InvitationStorage = { getString(key: string): string | undefined; set(key: string, value: string): void }
const key = (walletId: string) => 'wallet-invitation:v1:' + walletId


export function invitationCode(value: string) {

    const code = value.trim()
    if (!isValidEthereumAddress(code)) throw new Error('Inserisci il codice completo: l’indirizzo Ethereum di chi ti ha invitato.')
    return code
}


// L'invito è un dato pubblico locale, separato dalle chiavi e associato a un solo wallet WDK.
export function saveWalletInvitation(storage: InvitationStorage, walletId: string, code: string | null) {

    if (!walletId) throw new Error('Wallet non disponibile')
    storage.set(key(walletId), JSON.stringify({ version: 1, code: code === null ? null : invitationCode(code) }))
}


export function readWalletInvitation(storage: InvitationStorage, walletId: string | null | undefined): string | null {

    if (!walletId) return null
    const saved = storage.getString(key(walletId))
    if (saved === undefined) return null
    const record = JSON.parse(saved)
    if (record?.version !== 1 || record.code !== null && typeof record.code !== 'string') throw new Error('Codice di invito salvato non leggibile')
    return record.code === null ? null : invitationCode(record.code)
}


export function tokenizationInvitation(code: string | null) {

    return `, codice di invito = ${code === null ? 'nessuno' : invitationCode(code)}`
}
