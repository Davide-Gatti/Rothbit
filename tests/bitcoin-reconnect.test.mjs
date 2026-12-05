import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import recovery from '../modules/rothbit-wdk-bitcoin/reconnect.cjs'


const require = createRequire(import.meta.url)
const ElectrumClient = require('@mempool/electrum-client')


function fixture() {

    const wire = new ElectrumClient(60002, 'provider.example', 'tls')
    let sockets = 0
    let requests = []
    let stalled = false
    let disconnects = 0
    wire.initSocket = () => {
        sockets++
        wire.status = 0
        const socket = {
            listeners: new Map(),
            on(event, handler) { this.listeners.set(event, handler) },
            _passOnEvent(event) { this.listeners.get(event)?.() },
            destroy() { this._passOnEvent('close') },
            end() {},
            write(data) {
                const request = JSON.parse(data)
                requests.push(request.method)
                if (request.method !== 'server.version' && disconnects > 0) {
                    disconnects--
                    queueMicrotask(() => socket.destroy())
                    return
                }
                if (!stalled) queueMicrotask(() => wire.onMessage(JSON.stringify({ id: request.id,
                    result: request.method === 'server.version' ? ['electrs', '1.4'] : { confirmed: 0, unconfirmed: 0 } })))
            }
        }
        socket.on('close', () => wire.onClose())
        wire.conn = socket
    }
    wire.initSocket()
    wire.connectSocket = async () => {}
    // Le riconnessioni temporizzate sono testate invocando reconnect, senza timer reali.
    wire.onClose = () => {
        wire.status = 0
        for (const key of Object.keys(wire.callback_message_queue)) {
            wire.callback_message_queue[key](new Error('close connect'))
            delete wire.callback_message_queue[key]
        }
    }
    wire.keepAlive = () => {}
    const client = {
        _protocol: 'tls', _client: wire, _connected: false, _connecting: null,
        connect() {
            if (this._connected) return Promise.resolve()
            if (this._connecting) return this._connecting
            this._connecting = wire.initElectrum({ client: 'test', version: '1.4' }).then(() => {
                this._connected = true
            }).finally(() => { this._connecting = null })
            return this._connecting
        },
        close() { wire.close(); this._connected = false },
        getBalance() { return wire.blockchainScripthash_getBalance('public-test-script-hash') }
    }
    const timers = new Map()
    let id = 0
    recovery.recoverElectrum(client, {
        schedule(fn) { timers.set(++id, fn); return id }, cancel(key) { timers.delete(key) }
    })
    return { client, wire, timers, sockets: () => sockets, requests,
        stall() { stalled = true }, resume() { stalled = false },
        disconnect(count = 1) { disconnects = count },
        expire() { const [key, fn] = timers.entries().next().value; timers.delete(key); fn() } }
}


test('a disconnect during balance reads recovers within the same call and shares the handshake', async () => {
    const f = fixture()
    await f.client.connect()
    f.disconnect(2)
    const balances = await Promise.all([f.client.getBalance(), f.client.getBalance()])
    assert.deepEqual(balances, [{ confirmed: 0, unconfirmed: 0 }, { confirmed: 0, unconfirmed: 0 }])
    assert.equal(f.requests.filter(method => method === 'server.version').length, 2)
    assert.equal(f.requests.filter(method => method === 'blockchain.scripthash.get_balance').length, 4)
    f.client.close()
    assert.equal(f.timers.size, 0)
})


test('repeated balance disconnects reject after one retry', async () => {
    const f = fixture()
    await f.client.connect()
    f.disconnect(2)
    await assert.rejects(f.client.getBalance(), { message: 'close connect' })
    assert.equal(f.requests.filter(method => method === 'blockchain.scripthash.get_balance').length, 2)
    f.client.close()
    assert.equal(f.timers.size, 0)
})


test('a disconnect during broadcast never replays the transaction', async () => {
    const f = fixture()
    await f.client.connect()
    f.disconnect()
    await assert.rejects(f.wire.blockchainTransaction_broadcast('signed-public-transaction'), { message: 'close connect' })
    assert.equal(f.requests.filter(method => method === 'blockchain.transaction.broadcast').length, 1)
    f.client.close()
    assert.equal(f.timers.size, 0)
})


test('a closed Electrum connection resets WDK state and balance recovers on the next read', async () => {
    const f = fixture()
    await f.client.connect()
    assert.equal(f.client._connected, true)
    const old = f.wire.conn
    old.destroy()
    assert.equal(f.client._connected, false)
    await f.client.connect()
    assert.deepEqual(await f.client.getBalance(), { confirmed: 0, unconfirmed: 0 })
    // Anche una seconda notifica del vecchio socket deve essere ignorata.
    old.destroy()
    assert.equal(f.wire.status, 1)
    assert.equal(f.client._connected, true)
    f.client.close()
    assert.equal(f.timers.size, 0)
})


test('stale connected flags and simultaneous foreground/reconnect calls share one new handshake', async () => {
    const f = fixture()
    await f.client.connect()
    f.wire.status = 0
    const before = f.sockets()
    await Promise.all([f.client.connect(), f.client.connect(), f.wire.reconnect()])
    assert.equal(f.sockets(), before + 1)
    assert.equal(f.requests.filter(method => method === 'server.version').length, 2)
    f.client.close()
})


test('a stalled balance request rejects, releases the connection and recovers without app restart', async () => {
    const f = fixture()
    await f.client.connect()
    f.stall()
    const pending = f.client.getBalance()
    const rejected = assert.rejects(pending, { code: 'ETIMEDOUT' })
    await Promise.resolve()
    f.expire()
    await rejected
    assert.equal(f.client._connected, false)
    assert.equal(f.wire.status, 0)
    f.resume()
    await f.client.connect()
    assert.deepEqual(await f.client.getBalance(), { confirmed: 0, unconfirmed: 0 })
    f.client.close()
})


test('a stalled handshake is bounded and a later connection attempt can succeed', async () => {
    const f = fixture()
    f.stall()
    const pending = f.client.connect()
    const rejected = assert.rejects(pending, { code: 'ETIMEDOUT' })
    await Promise.resolve()
    await Promise.resolve()
    f.expire()
    await rejected
    f.resume()
    await f.client.connect()
    assert.equal(f.client._connected, true)
    f.client.close()
})


test('wallet disposal rejects pending reads, removes deadlines and prohibits reconnect', async () => {
    const f = fixture()
    await f.client.connect()
    f.stall()
    const pending = f.client.getBalance()
    const rejected = assert.rejects(pending, { code: 'ECONNRESET' })
    await Promise.resolve()
    f.client.close()
    await rejected
    assert.equal(f.timers.size, 0)
    const before = f.sockets()
    await assert.rejects(f.client.connect(), { code: 'ECONNRESET' })
    const scheduledRetry = f.wire.reconnect()
    assert.equal(typeof scheduledRetry.then, 'function')
    await scheduledRetry
    assert.equal(f.sockets(), before)
})


test('broadcast timeouts never replay a transaction', async () => {
    const f = fixture()
    await f.client.connect()
    f.stall()
    const pending = f.wire.blockchainTransaction_broadcast('signed-public-transaction')
    const rejected = assert.rejects(pending, { code: 'ETIMEDOUT' })
    await Promise.resolve()
    f.expire()
    await rejected
    f.resume()
    await f.client.connect()
    assert.equal(f.requests.filter(method => method === 'blockchain.transaction.broadcast').length, 1)
    f.client.close()
})
