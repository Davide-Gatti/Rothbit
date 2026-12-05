export type SubmissionJournal = { get(key: string): string | undefined; set(key: string, value: string): void }

// Questi errori ufficiali WDK precedono il broadcast della UserOperation.
export function isEthereumFeeRejected(cause: unknown) {
    return cause instanceof Error && ['Exceeded maximum fee cost for transfer operation.',
        'Exceeded maximum fee cost for transaction operation.'].includes(cause.message)
}


// Tutti i flussi dello stesso smart account condividono il blocco persistente del nonce.
export function createEthereumSubmission(journal: SubmissionJournal, identity: () => string) {

    const key = () => 'erc4337:v1:' + identity()
    return {
        reserve() {
            const saved = journal.get(key())
            if (saved) throw new Error('Smart account con operazione in verifica: non ripetere l’invio')
            const reservation = key()
            journal.set(reservation, JSON.stringify({ status: 'submitting' }))
            return reservation
        },
        submitted(reservation: string, hash: string) {
            journal.set(reservation, JSON.stringify({ status: 'pending', userOperationHash: hash }))
        },
        rejected(reservation: string, cause: unknown) {
            const saved = journal.get(reservation)
            if (saved && JSON.parse(saved).status === 'submitting' && isEthereumFeeRejected(cause)) journal.set(reservation, '')
        },
        confirmed(hash: string, success: boolean | undefined, finality: string) {
            const saved = journal.get(key())
            if (!saved) return
            const record = JSON.parse(saved)
            if (record.userOperationHash === hash && typeof success === 'boolean' && ['confirmed', 'final'].includes(finality)) journal.set(key(), '')
        },
        pending(): string | undefined {
            const saved = journal.get(key())
            return saved ? JSON.parse(saved).userOperationHash : undefined
        }
    }
}
