import assert from 'node:assert/strict'
import test from 'node:test'
import { EventEmitter } from 'node:events'
import tls from '../modules/rothbit-wdk-bitcoin/tls.cjs'


test('Bare TLS forwards socket controls and resolves only after the TLS handshake', () => {
    const socket = new EventEmitter()
    socket.socket = new EventEmitter()
    const calls = []
    for (const method of ['setTimeout', 'setKeepAlive', 'setNoDelay']) socket.socket[method] = (...args) => calls.push([method, ...args])
    socket.destroy = error => calls.push(['destroy', error.code])
    let connected = false
    const options = { host: 'provider.example', rejectUnauthorized: true }
    const secure = { connect(seen) { assert.equal(seen, options); return socket } }
    const adapted = tls.compatibleTls(secure).connect(options, () => { connected = true })
    assert.equal(adapted, socket)
    adapted.setTimeout(1000).setKeepAlive(true, 0).setNoDelay(true)
    socket.socket.emit('connect')
    assert.equal(connected, false)
    socket.emit('connect')
    assert.equal(connected, true)
    socket.socket.emit('timeout')
    assert.deepEqual(calls, [['setTimeout', 1000], ['setKeepAlive', true, 0], ['setNoDelay', true], ['destroy', 'ETIMEDOUT']])
})


test('Node TLS preserves native socket methods and its secureConnect event', () => {
    const socket = new EventEmitter()
    socket.setTimeout = () => socket
    const original = socket.setTimeout
    let connected = false
    tls.compatibleTls({ connect: () => socket }).connect({}, () => { connected = true })
    socket.emit('connect')
    assert.equal(connected, false)
    socket.emit('secureConnect')
    assert.equal(connected, true)
    assert.equal(socket.setTimeout, original)
})


test('Electrum keeps TLS compatibility after reconnect and ignores TCP clients', () => {
    const socket = new EventEmitter()
    socket.setTimeout = () => socket
    let calls = 0
    const secure = { connect: () => { calls++; return socket } }
    const electrum = { conn: { _tls: secure }, initSocket() { this.conn = { _tls: secure } } }
    tls.adaptElectrumTls({ _protocol: 'tls', _client: electrum })
    electrum.conn._tls.connect({})
    electrum.initSocket()
    electrum.conn._tls.connect({})
    assert.equal(calls, 2)
    const tcp = { _protocol: 'tcp', _client: electrum }
    const original = electrum.initSocket
    tls.adaptElectrumTls(tcp)
    assert.equal(electrum.initSocket, original)
})
