import { createMMKV, type MMKV } from 'react-native-mmkv'


let storage: MMKV | undefined
function journal() {

    storage ??= createMMKV({ id: 'rothbit-send-transactions-ethereum-v1' })
    return storage
}


export const sendTransactionJournal = {
    get(key: string) { return journal().getString(key) },
    set(key: string, value: string) { journal().set(key, value) }
}
