// Adatta il trasporto e la lettura UTXO; derivazione, firma e lifecycle restano WDK.
const moduleBtc = require('@tetherto/wdk-wallet-btc', { with: { imports: 'bare-node-runtime/imports' } })
const WalletManagerBtc = moduleBtc.default || moduleBtc
const { adaptElectrumTls } = require('./tls.cjs')
const { recoverElectrum } = require('./reconnect.cjs')


class RothbitBitcoinManager extends WalletManagerBtc {

    constructor(seed, config) {

        super(seed, config)
        // I client restano posseduti e chiusi dal manager ufficiale WDK.
        for (const client of this._clientList) {
            adaptElectrumTls(client)
            recoverElectrum(client)
        }
    }

    async getAccountByPath(path) {

        const account = await super.getAccountByPath(path)

        // IBtcClient è il client ufficiale già posseduto e chiuso dal manager.
        account.getUtxos = async () => {
            await this._client.connect()
            return this._client.listUnspent(await account.getAddress())
        }

        return account
    }
}


module.exports = RothbitBitcoinManager
