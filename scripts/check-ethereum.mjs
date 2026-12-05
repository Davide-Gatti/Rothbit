import { createServer } from 'node:http'
import { createEthereumProxy, readEthereumEnvironment } from '../backend/ethereumProxy.mjs'


const config = readEthereumEnvironment(process.env)
const server = createServer(createEthereumProxy(config))
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
try {
    const result = await fetch('http://127.0.0.1:' + server.address().port + '/health', {
        headers: { Authorization: 'Bearer ' + config.accessToken }, signal: AbortSignal.timeout(60000)
    })
    if (!result.ok) throw new Error('Verifica Ethereum fallita: controllare RPC, rete, EntryPoint, paymaster e supporto token')
    const publicConfig = await result.json()
    console.log('Ethereum verificato, chain ID ' + publicConfig.chainId + '; nessuna transazione inviata.')
} finally { server.closeAllConnections(); server.close() }
