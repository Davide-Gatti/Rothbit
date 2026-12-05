import { createGasfreeProxy } from './gasfreeProxy.mjs'


try {
    const network = process.env.GASFREE_NETWORK ?? 'testnet'
    const host = process.env.GASFREE_PROXY_HOST ?? '127.0.0.1'
    const port = Number(process.env.GASFREE_PROXY_PORT ?? 8787)
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Porta del proxy non valida')
    const server = createGasfreeProxy({
        network,
        apiKey: process.env.GASFREE_API_KEY,
        apiSecret: process.env.GASFREE_API_SECRET,
        accessToken: process.env.GASFREE_PROXY_TOKEN
    })
    server.on('error', () => {
        console.error('Impossibile avviare il proxy Gasfree sulla porta configurata')
        process.exitCode = 1
    })
    server.listen(port, host, () => {
        console.log('Proxy Gasfree avviato: http://' + host + ':' + port + '/' + (network === 'mainnet' ? 'tron' : 'nile'))
    })
} catch (error) {
    console.error(error.message)
    process.exitCode = 1
}
