// Recupera il trasporto Electrum già posseduto da WDK; non ripete invii di transazioni.
function recoverElectrum(client, { timeoutMs = 10000, schedule = setTimeout, cancel = clearTimeout } = {}) {

    if (!['tcp', 'tls', 'ssl'].includes(client._protocol) || !client._client?.initElectrum) return
    const electrum = client._client
    const connect = client.connect.bind(client)
    const close = client.close.bind(client)
    const initSocket = electrum.initSocket.bind(electrum)
    const onClose = electrum.onClose.bind(electrum)
    let disposed = false
    let connecting = null
    const pending = new Set()

    const error = (message, code) => Object.assign(new Error(message), { code })
    const closed = () => error('Connessione Bitcoin chiusa', 'ECONNRESET')

    const bounded = (work, socket) => new Promise((resolve, reject) => {

        let finished = false
        let timer
        const finish = (cause, value) => {
            if (finished) return
            finished = true
            cancel(timer)
            pending.delete(abort)
            if (cause) reject(cause)
            else resolve(value)
        }
        const abort = () => finish(closed())
        pending.add(abort)
        timer = schedule(() => {
            finish(error('Richiesta Bitcoin scaduta', 'ETIMEDOUT'))
            if (electrum.conn === socket) {
                client._connected = false
                socket.destroy()
            }
        }, timeoutMs)
        Promise.resolve().then(work).then(value => finish(null, value), cause => finish(cause))
    })

    electrum.initSocket = (...args) => {

        initSocket(...args)
        client._connected = false
        // Una chiusura tardiva del vecchio socket non deve chiudere la nuova sessione.
        const socket = electrum.conn
        if (typeof socket._passOnEvent === 'function') {
            const pass = socket._passOnEvent.bind(socket)
            socket._passOnEvent = (...event) => { if (electrum.conn === socket) pass(...event) }
        }
    }

    electrum.onClose = (...args) => {

        client._connected = false
        return onClose(...args)
    }

    for (const method of ['initElectrum', 'request', 'requestBatch']) {
        if (typeof electrum[method] !== 'function') continue
        const original = electrum[method].bind(electrum)
        electrum[method] = async (...args) => {

            if (disposed) throw closed()
            try {
                return await bounded(() => original(...args), electrum.conn)
            } catch (cause) {
                // Ripete solo la lettura del saldo, una volta, dopo una disconnessione.
                // Gli invii e gli errori del server devono arrivare al chiamante.
                if (disposed || method !== 'request' || args[0] !== 'blockchain.scripthash.get_balance' ||
                    !(['ECONNRESET', 'EPIPE'].includes(cause?.code) ||
                        ['close connect', 'Connection to server lost, please retry'].includes(cause?.message))) throw cause

                await client.connect()
                if (disposed) throw closed()
                return bounded(() => original(...args), electrum.conn)
            }
        }
    }

    client.connect = () => {

        if (disposed) return Promise.reject(closed())
        if (connecting) return connecting
        if (client._connected && electrum.status === 1) return Promise.resolve()
        if (electrum.status === 0) electrum.initSocket()
        client._connected = false
        const socket = electrum.conn
        const attempt = Promise.resolve().then(connect).then(() => {
            if (disposed || electrum.conn !== socket || electrum.status !== 1) {
                client._connected = false
                throw closed()
            }
        }).finally(() => { if (connecting === attempt) connecting = null })
        connecting = attempt
        return attempt
    }

    // Anche i tentativi automatici della libreria condividono una sola connessione.
    electrum.reconnect = () => client.connect()
    client.reconnect = () => client.connect()
    client.close = () => {

        disposed = true
        client._connected = false
        for (const abort of [...pending]) abort()
        const result = close()
        // Electrum conserva timer di retry: dopo close devono ricevere comunque una Promise.
        electrum.reconnect = () => Promise.resolve()
        return result
    }
}


module.exports = { recoverElectrum }
