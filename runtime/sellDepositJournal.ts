import { createMMKV, type MMKV } from 'react-native-mmkv'


let storage: MMKV | undefined
function journal() {

    storage ??= createMMKV({ id: 'rothbit-sell-deposits-ethereum-v1' })
    return storage
}


// Solo identificativi/esiti: nessuna chiave o dato di pagamento. Un timeout resta in verifica.
export const sellDepositJournal = {
    get(key: string) { return journal().getString(key) },
    set(key: string, value: string) { journal().set(key, value) }
}
