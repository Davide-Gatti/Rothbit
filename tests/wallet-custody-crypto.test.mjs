import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import crypto from 'node:crypto'


const require = createRequire(import.meta.url)
const root = new URL('../node_modules/@tetherto/pear-wrk-wdk/src/', import.meta.url)
const material = { exports: {} }
new Function('require', 'module', await readFile(new URL('utils/crypto.js', root), 'utf8'))(
    name => name === 'bare-crypto' ? crypto : require(name), material)
const rpcHandlers = { exports: {} }
new Function('require', 'module', await readFile(new URL('rpc-handlers.js', root), 'utf8'))(
    name => name === './utils/crypto' ? material.exports : name === './handlers' ? {} : require(new URL(name + '.js', root).pathname), rpcHandlers)
let custody
const rpc = new Proxy({}, { get: (_target, method) => callback => { if (method === 'onCallMethod') custody = callback } })
rpcHandlers.exports.registerRpcHandlers(rpc, {})
const invoke = async (methodName, args) => JSON.parse((await custody({ network: 'rothbit-custody', methodName, args: JSON.stringify(args) })).result)


test('real WDK AES-GCM rotation preserves seed bytes and entropy, and changes the key', async () => {

    const seed = crypto.randomBytes(64), entropy = crypto.randomBytes(32), key = crypto.randomBytes(32).toString('base64')
    const source = { encryptionKey: key, encryptedSeed: material.exports.encrypt(seed, key), encryptedEntropy: material.exports.encrypt(entropy, key) }
    const rotated = await invoke('rotate', [source])
    assert.notEqual(rotated.encryptionKey, key)
    assert.notEqual(rotated.encryptedSeed, source.encryptedSeed)
    assert.equal(await invoke('verify', [source, rotated]), true)
    const restoredSeed = material.exports.decrypt(rotated.encryptedSeed, rotated.encryptionKey)
    const restoredEntropy = material.exports.decrypt(rotated.encryptedEntropy, rotated.encryptionKey)
    assert.deepEqual(restoredSeed, seed)
    assert.deepEqual(restoredEntropy, entropy)
    material.exports.memzero(restoredSeed); material.exports.memzero(restoredEntropy)
    seed.fill(0); entropy.fill(0)
})


test('tampered GCM payloads and wrong keys cannot activate migration', async () => {

    const result = material.exports.encryptSecrets(crypto.randomBytes(64), crypto.randomBytes(32))
    const source = { encryptionKey: result.encryptionKey, encryptedSeed: result.encryptedSeedBuffer, encryptedEntropy: result.encryptedEntropyBuffer }
    const rotated = await invoke('rotate', [source])
    const damaged = Buffer.from(rotated.encryptedSeed, 'base64'); damaged[20] ^= 1
    await assert.rejects(invoke('verify', [source, { ...rotated, encryptedSeed: damaged.toString('base64') }]))
    await assert.rejects(invoke('verify', [source, { ...rotated, encryptionKey: crypto.randomBytes(32).toString('base64') }]))
})


test('WDK mnemonic validation never includes submitted recovery words in the error', async () => {

    const validation = { exports: {} }
    new Function('require', 'module', await readFile(new URL('utils/validation.js', root), 'utf8'))(
        name => name.startsWith('.') ? require(new URL(name + '.js', new URL('utils/', root)).pathname) : require(name), validation)
    const sentinel = 'recovery-secret-sentinel'
    try {
        validation.exports.validateMnemonic(Array(24).fill(sentinel).join(' '), 'mnemonic')
        assert.fail('invalid mnemonic must fail')
    } catch (error) {
        assert.doesNotMatch(error.message, /recovery-secret-sentinel/)
        assert.match(error.message, /position/)
    }
})


test('GCM failure zeroes the owned key copy and intermediate plaintext', async () => {

    const observed = []
    const backend = {
        ...crypto,
        createDecipheriv(algorithm, key, iv) {
            observed.push(key, iv)
            const decipher = crypto.createDecipheriv(algorithm, key, iv)
            const update = decipher.update.bind(decipher)
            decipher.update = (...args) => { const result = update(...args); observed.push(result); return result }
            return decipher
        }
    }
    const module = { exports: {} }
    new Function('require', 'module', await readFile(new URL('utils/crypto.js', root), 'utf8'))(() => backend, module)
    const key = crypto.randomBytes(32).toString('base64')
    const damaged = Buffer.from(module.exports.encrypt(Buffer.from('sensitive material'), key), 'base64')
    damaged[damaged.length - 1] ^= 1
    assert.throws(() => module.exports.decrypt(damaged.toString('base64'), key))
    assert.equal(observed.length, 3)
    observed.forEach(buffer => assert.ok(buffer.every(byte => byte === 0)))
})
