import type { SecureStorage } from '@tetherto/wdk-react-native-secure-storage'


export type WalletMaterial = { encryptedSeed: string; encryptedEntropy: string; encryptionKey: string }
export type CustodyVault = {
    listRecordIds?(): string[]
    hasRecord(id: string): boolean
    recordState(id: string): 'staged' | 'active' | null
    stage(id: string, seed: string, entropy: string, key: string): Promise<void>
    read(id: string): Promise<WalletMaterial | null>
    activate(id: string): Promise<void>
    deleteRecord(id: string): Promise<void>
}


// Le scritture hanno una copia staged; l'attivazione è il punto di non ritorno.
export function createCustodyStorage({ legacy, vault, authorize, assertSession, crypto }: {
    legacy: SecureStorage; vault: CustodyVault
    authorize(): Promise<void>; assertSession(): void
    crypto(method: 'rotate' | 'verify', materials: WalletMaterial[]): Promise<WalletMaterial | boolean>
}) {

    let generation = 0
    const assertCurrent = (version: number) => {
        if (version !== generation) throw new Error('Sessione scaduta')
        assertSession()
    }
    const cached = new Map<string, WalletMaterial>()
    const pending = new Map<string, Partial<WalletMaterial>>()
    const jobs = new Map<string, Promise<WalletMaterial>>()
    const identifier = (id?: string) => JSON.stringify([id || null])
    const requireMaterial = (value: { [K in keyof WalletMaterial]?: string | null } | null): WalletMaterial => {
        if (!value?.encryptedSeed || !value.encryptedEntropy || !value.encryptionKey) throw new Error('Storage incompleto: recuperare dalla seed')
        return value as WalletMaterial
    }

    const prepare = (id?: string): Promise<WalletMaterial> => {

        const name = identifier(id)
        const existing = jobs.get(name)
        if (existing) return existing
        const version = generation
        const job = (async () => {
            await authorize()
            assertCurrent(version)
            if (cached.has(name)) return cached.get(name)!
            const state = vault.recordState(name)
            if (state === 'active') {
                const result = requireMaterial(await vault.read(name))
                // Verifica GCM anche quando non è più disponibile la copia legacy.
                await crypto('verify', [result, result])
                assertCurrent(version)
                cached.set(name, result)
                // La cancellazione legacy è riprendibile; non modifica il commit.
                await legacy.deleteWallet(id)
                assertCurrent(version)
                return result
            }
            if (state === 'staged' && !await legacy.hasWallet(id)) {
                const result = requireMaterial(await vault.read(name))
                await crypto('verify', [result, result])
                assertCurrent(version)
                await vault.activate(name)
                assertCurrent(version)
                cached.set(name, result)
                return result
            }
            const source = requireMaterial(await legacy.getAllEncrypted(id))
            assertCurrent(version)
            let result: WalletMaterial
            if (state === 'staged') result = requireMaterial(await vault.read(name))
            else {
                result = requireMaterial(await crypto('rotate', [source]) as WalletMaterial)
                assertCurrent(version)
                await vault.stage(name, result.encryptedSeed, result.encryptedEntropy, result.encryptionKey)
                result = requireMaterial(await vault.read(name))
            }
            await crypto('verify', [source, result])
            assertCurrent(version)
            await vault.activate(name)
            assertCurrent(version)
            cached.set(name, result)
            await legacy.deleteWallet(id)
            assertCurrent(version)
            return result
        })()
        jobs.set(name, job)
        void job.finally(() => { if (jobs.get(name) === job) jobs.delete(name) }).catch(() => {})
        return job
    }

    const storage: SecureStorage & { prepareWallet(id?: string): Promise<WalletMaterial>; clearSession(): void; listWalletIdentifiers(): string[] } = {
        isDeviceSecurityEnabled: () => legacy.isDeviceSecurityEnabled(),
        isBiometricAvailable: () => legacy.isBiometricAvailable(),
        authenticate: async () => { await authorize(); return true },
        prepareWallet: prepare,
        listWalletIdentifiers() {
            return (vault.listRecordIds?.() ?? []).map(name => JSON.parse(name)[0]).filter((id): id is string => typeof id === 'string')
        },
        async setEncryptionKey(key, id) {
            const version = generation
            await authorize()
            assertCurrent(version)
            pending.set(identifier(id), { encryptionKey: key })
        },
        async setEncryptedSeed(seed, id) {
            assertSession()
            const value = pending.get(identifier(id))
            if (!value) throw new Error('Salvataggio non autorizzato')
            value.encryptedSeed = seed
        },
        async setEncryptedEntropy(entropy, id) {
            const version = generation
            assertCurrent(version)
            const name = identifier(id)
            const value = pending.get(name)
            if (!value) throw new Error('Salvataggio non autorizzato')
            value.encryptedEntropy = entropy
            const source = requireMaterial(value)
            await vault.stage(name, source.encryptedSeed, source.encryptedEntropy, source.encryptionKey)
            const restored = requireMaterial(await vault.read(name))
            await crypto('verify', [source, restored])
            assertCurrent(version)
            await vault.activate(name)
            assertCurrent(version)
            pending.delete(name)
            cached.set(name, restored)
        },
        async getEncryptionKey(id) { return (await prepare(id)).encryptionKey },
        async getEncryptedSeed(id) {
            const name = identifier(id)
            if (cached.has(name)) { assertSession(); return cached.get(name)!.encryptedSeed }
            // Solo l'inventario legacy è leggibile prima dello sblocco.
            if (!vault.hasRecord(name)) return legacy.getEncryptedSeed(id)
            return (await prepare(id)).encryptedSeed
        },
        async getEncryptedEntropy(id) { return (await prepare(id)).encryptedEntropy },
        getAllEncrypted: prepare,
        async hasWallet(id) { return vault.hasRecord(identifier(id)) || legacy.hasWallet(id) },
        async deleteWallet(id) {
            await authorize()
            const name = identifier(id)
            // I rollback automatici di WDK non eliminano l'unica copia staged/active.
            if (vault.hasRecord(name)) throw new Error('Eliminazione del wallet protetto richiede recupero esplicito')
            cached.delete(name); pending.delete(name)
        },
        clearSession() { generation++; cached.clear(); pending.clear(); jobs.clear() },
        cleanup() { this.clearSession(); legacy.cleanup() }
    }
    return storage
}
