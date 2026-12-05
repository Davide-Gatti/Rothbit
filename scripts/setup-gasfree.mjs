import { randomBytes } from 'node:crypto'
import { writeFile, chmod } from 'node:fs/promises'


// Non sovrascrive mai credenziali già salvate e non stampa token o secret.
try {
    await writeFile(new URL('../.env.gasfree', import.meta.url), [
        'GASFREE_NETWORK=testnet',
        'GASFREE_API_KEY=',
        'GASFREE_API_SECRET=',
        'GASFREE_PROXY_TOKEN=' + randomBytes(32).toString('hex'),
        'GASFREE_PROXY_HOST=127.0.0.1',
        'GASFREE_PROXY_PORT=8787',
        ''
    ].join('\n'), { flag: 'wx', mode: 0o600 })
    console.log('Creato .env.gasfree: inserisci API Key e Secret nelle due righe vuote usando il tuo editor.')
} catch (error) {
    if (error.code !== 'EEXIST') throw error
    await chmod(new URL('../.env.gasfree', import.meta.url), 0o600)
    console.log('.env.gasfree esiste già; i valori sono stati conservati.')
}
