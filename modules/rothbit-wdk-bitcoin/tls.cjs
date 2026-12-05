// Adatta solo le differenze tra bare-tls e il socket Node atteso da Electrum.
function compatibleTls(secure) {

    return {
        connect(options, callback) {

            const socket = secure.connect(options)
            const bare = typeof socket.setTimeout !== 'function'
            if (bare) {
                for (const method of ['setTimeout', 'setKeepAlive', 'setNoDelay']) {
                    socket[method] = (...args) => { socket.socket[method](...args); return socket }
                }
                socket.socket.on('timeout', () => {
                    const error = new Error('Connessione Bitcoin scaduta')
                    error.code = 'ETIMEDOUT'
                    socket.destroy(error)
                })
            }
            // Bare emette connect al termine TLS; Node usa secureConnect.
            if (callback) socket.once(bare ? 'connect' : 'secureConnect', callback)
            return socket
        }
    }
}


function adaptElectrumTls(client) {

    if (!['tls', 'ssl'].includes(client._protocol)) return
    const electrum = client._client
    const adapt = () => { electrum.conn._tls = compatibleTls(electrum.conn._tls) }
    const initSocket = electrum.initSocket.bind(electrum)
    electrum.initSocket = (...args) => { initSocket(...args); adapt() }
    adapt()
}


module.exports = { compatibleTls, adaptElectrumTls }
