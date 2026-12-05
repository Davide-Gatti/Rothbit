import { createGasfreeProxy } from '../backend/gasfreeProxy.mjs'


// Verifica di sola lettura: non crea wallet e non trasferisce fondi.
let server
try {
    const network = process.env.GASFREE_NETWORK ?? 'testnet'
    server = createGasfreeProxy({
        network,
        apiKey: process.env.GASFREE_API_KEY,
        apiSecret: process.env.GASFREE_API_SECRET,
        accessToken: process.env.GASFREE_PROXY_TOKEN
    })
    await new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', resolve)
    })
    const prefix = network === 'mainnet' ? '/tron' : '/nile'
    const response = await fetch('http://127.0.0.1:' + server.address().port + prefix + '/api/v1/config/provider/all', {
        headers: { Authorization: 'Bearer ' + process.env.GASFREE_PROXY_TOKEN },
        signal: AbortSignal.timeout(20000),
        redirect: 'error'
    })
    if (!response.ok) throw new Error('Verifica Gasfree fallita: HTTP ' + response.status + '. Controllare credenziali, rete e accesso al servizio.')
    const payload = await response.json()
    const providers = payload?.data?.providers
    if (payload?.code !== 200 || !Array.isArray(providers) || providers.length === 0 ||
        providers.some(provider => typeof provider?.address !== 'string' || !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(provider.address))) {
        throw new Error('Gasfree non ha restituito una configurazione provider valida')
    }
    console.log('Accesso Gasfree verificato su ' + network + '. Provider disponibili: ' + providers.length)
} catch (error) {
    // Errori di rete possono contenere dettagli della richiesta: non stamparli.
    const known = error.message?.startsWith('Configurare ') || error.message?.startsWith('GASFREE_NETWORK:') ||
        error.message?.startsWith('Verifica Gasfree fallita:') || error.message?.startsWith('Gasfree non ha')
    console.error(known ? error.message : 'Verifica Gasfree non riuscita: controllare la connessione e la configurazione locale')
    process.exitCode = 1
} finally {
    if (server?.listening) {
        server.closeAllConnections()
        await new Promise(resolve => server.close(resolve))
    }
}
