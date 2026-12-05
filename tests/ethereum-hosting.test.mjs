import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import test from 'node:test'


test('the hosted Ethereum process uses the assigned PORT and starts without exposing its protected configuration', async t => {

    const reserve = createServer()
    reserve.listen(0, '127.0.0.1')
    await once(reserve, 'listening')
    const port = reserve.address().port
    await new Promise(resolve => reserve.close(resolve))
    const env = { ...process.env, PORT: String(port), ETHEREUM_PROXY_PORT: undefined, ETHEREUM_PROXY_HOST: undefined,
        ETHEREUM_DEPLOYMENT_MODE: 'private-test', ETHEREUM_CHAIN_ID: '11155111',
        ETHEREUM_RPC_URL: 'https://rpc.example', PIMLICO_API_KEY: 'fixture-server-secret',
        ETHEREUM_PROXY_TOKEN: 'fixture-access-token-'.repeat(3),
        ETHEREUM_PAYMASTER_ADDRESS: '0x1111111111111111111111111111111111111111',
        ETHEREUM_TEST_USDT_ADDRESS: '0x2222222222222222222222222222222222222222' }
    const child = spawn(process.execPath, ['backend/startEthereumProxy.mjs'], {
        cwd: fileURLToPath(new URL('../', import.meta.url)), env, stdio: ['ignore', 'pipe', 'pipe']
    })
    t.after(async () => {
        if (child.exitCode !== null || child.signalCode !== null) return
        const closed = once(child, 'exit')
        child.kill()
        await closed
    })
    const [message] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) })
    assert.ok(message.toString().includes('porta ' + port))
    const response = await fetch('http://127.0.0.1:' + port + '/ready')
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { ready: true })
    assert.equal((await fetch('http://127.0.0.1:' + port + '/config')).status, 401)
})
