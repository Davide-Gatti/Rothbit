import { randomBytes } from 'node:crypto'
import { writeFile, chmod } from 'node:fs/promises'


try {
    await writeFile(new URL('../.env.moonpay', import.meta.url), [
        'MOONPAY_ENVIRONMENT=sandbox', 'MOONPAY_WALLET_NETWORK=testnet',
        'MOONPAY_API_KEY=', 'MOONPAY_API_SECRET=',
        'MOONPAY_ACCESS_TOKEN=' + randomBytes(32).toString('hex'),
        'MOONPAY_HOST=127.0.0.1', 'MOONPAY_PORT=8788', ''
    ].join('\n'), { flag: 'wx', mode: 0o600 })
    console.log('Creato .env.moonpay: inserisci le credenziali sandbox nel tuo editor. Non inviarle in chat.')
} catch (cause) {
    if (cause.code !== 'EEXIST') throw cause
    await chmod(new URL('../.env.moonpay', import.meta.url), 0o600)
    console.log('.env.moonpay esiste già; valori conservati.')
}
