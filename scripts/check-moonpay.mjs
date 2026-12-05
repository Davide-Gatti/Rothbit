import { createMoonpayServer } from '../backend/moonpayServer.mjs'


const server = createMoonpayServer({
    apiKey: process.env.MOONPAY_API_KEY, apiSecret: process.env.MOONPAY_API_SECRET,
    accessToken: process.env.MOONPAY_ACCESS_TOKEN,
    environment: process.env.MOONPAY_ENVIRONMENT, walletNetwork: process.env.MOONPAY_WALLET_NETWORK
})
server.close()
const response = await fetch('http://127.0.0.1:' + (process.env.MOONPAY_PORT || 8788) + '/health', {
    headers: { Authorization: 'Bearer ' + process.env.MOONPAY_ACCESS_TOKEN },
    signal: AbortSignal.timeout(15000), redirect: 'error'
})
if (!response.ok) throw new Error('Server MoonPay HTTP ' + response.status)
const health = await response.json()
if (health.ipMatching !== true || health.apiKey !== process.env.MOONPAY_API_KEY || health.environment !== process.env.MOONPAY_ENVIRONMENT || health.walletNetwork !== process.env.MOONPAY_WALLET_NETWORK) {
    throw new Error('Rete o ambiente del server differente dalla configurazione locale; riavviare il server')
}
console.log('Configurazione valida; server MoonPay raggiungibile e autenticato.')
