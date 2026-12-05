const moduleTron = require('@tetherto/wdk-wallet-tron-gasfree', { with: { imports: 'bare-node-runtime/imports' } })
const WalletManagerTronGasfree = moduleTron.default || moduleTron
const propertyOperations = require('./property.cjs')


// Aggiunge l'accesso al proxy; chiavi, derivazione e firma restano nel modulo WDK.
class RothbitTronGasfreeManager extends WalletManagerTronGasfree {

    async getAccountByPath(path) {

        const account = await super.getAccountByPath(path)
        if (this._config.proxyAccessToken) {
            const config = this._config
            account._sendRequestToGasfreeProvider = async (method, endpoint, body) => {
                const response = await fetch(config.gasFreeProvider.replace(/\/+$/, '') + endpoint, {
                    method,
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: 'Bearer ' + config.proxyAccessToken
                    },
                    body: body === undefined ? undefined : JSON.stringify(body),
                    signal: AbortSignal.timeout(15000),
                    redirect: 'error'
                })
                if (!response.ok) throw new Error('Proxy Gasfree HTTP ' + response.status)
                return response
            }
        }
        // WDK conserva la configurazione del primo avvio. Se il provider è ancora
        // in scoperta, completa quella stessa configurazione prima di usare l’account.
        if (!this._config.serviceProvider) {
            this._providerDiscovery ??= this._discoverServiceProvider(account).finally(() => {
                this._providerDiscovery = null
            })
            this._config.serviceProvider = await this._providerDiscovery
        }
        account._config.serviceProvider = this._config.serviceProvider

        // Prima della pubblicazione TRON, WDK non trova ancora txnHash per l’ID GasFree.
        // Normalizza soltanto questa attesa nel worklet, prima del logger HRPC.
        if (!account._rothbitPendingReceipt) {
            const getTransaction = account.getTransaction.bind(account)
            account.getTransaction = async (hash) => {
                try {
                    return await getTransaction(hash)
                } catch (cause) {
                    if (cause?.name === 'NoSuchElementError' && cause.message === `No transfer found for '${hash}'.`) {
                        return { hash, finality: 'pending' }
                    }
                    throw cause
                }
            }
            account._rothbitPendingReceipt = true
        }

        if (!account._rothbitPropertyOperations) {
            propertyOperations(account)
            account._rothbitPropertyOperations = true
        }

        return account
    }


    async _discoverServiceProvider(account) {

        const response = await account._sendRequestToGasfreeProvider('GET', '/api/v1/config/provider/all')
        if (!response.ok) throw new Error('Configurazione Gasfree HTTP ' + response.status)
        const payload = await response.json()
        const providers = payload?.data?.providers
        if (payload?.code !== 200 || !Array.isArray(providers) || providers.length === 0 ||
            providers.some(provider => typeof provider?.address !== 'string' || !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(provider.address))) {
            throw new Error('Configurazione provider Gasfree non valida')
        }
        const addresses = [...new Set(providers.map(provider => provider.address))]
        if (addresses.length !== 1) throw new Error('Più service provider Gasfree disponibili: scegliere tron.serviceProvider esplicitamente')
        return addresses[0]
    }
}


module.exports = RothbitTronGasfreeManager
