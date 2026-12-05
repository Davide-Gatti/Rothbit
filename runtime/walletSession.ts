
export function createWalletSession({ valid, authorize, consent, stop, clear }: {
    valid(): boolean; authorize(): Promise<unknown>; consent(): Promise<void>
    stop(): Promise<void>; clear(): void
}) {

    let epoch = 0
    let authorized = false
    let unlocking: Promise<void> | undefined
    let stopping = Promise.resolve()
    let walletJob: { id: string; promise: Promise<void> } | undefined

    const lock = (): Promise<void> => {
        epoch++
        authorized = false
        clear()
        stopping = stop()
        return stopping
    }
    const assertSession = () => {
        if (!authorized || !valid()) {
            if (authorized) void lock()
            throw new Error('Sbloccare il wallet')
        }
    }
    const unlock = (): Promise<void> => {
        if (authorized && valid()) return Promise.resolve()
        if (unlocking) return unlocking
        if (authorized) void lock()
        const version = epoch
        unlocking = (async () => {
            await stopping
            await consent()
            await authorize()
            if (version !== epoch || !valid()) throw new Error('Sblocco scaduto')
            authorized = true
        })().finally(() => { unlocking = undefined })
        return unlocking
    }
    return {
        unlock, lock, assertSession,
        unlockWallet(id: string, load: () => Promise<void>, reset = false, prepare?: () => void): Promise<void> {
            if (walletJob) {
                if (walletJob.id !== id) return Promise.reject(new Error('Sblocco di un altro wallet in corso'))
                return walletJob.promise
            }
            const promise = (async () => {
                if (reset) await lock()
                prepare?.()
                await unlock()
                const version = epoch
                await load()
                if (version !== epoch) throw new Error('Sblocco scaduto')
                assertSession()
            })().finally(() => { if (walletJob?.promise === promise) walletJob = undefined })
            walletJob = { id, promise }
            return promise
        },
        canResume() {
            // Il worklet senza seed può essere avviato per generare la mnemonica.
            if (!authorized) return true
            if (valid()) return true
            void lock()
            return false
        },
        invalidate() { epoch++; authorized = false; clear() },
        get authorized() { return authorized && valid() }
    }
}
