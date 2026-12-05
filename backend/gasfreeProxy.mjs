import { createServer } from 'node:http'
import { createHmac, timingSafeEqual } from 'node:crypto'


const NETWORKS = {
    testnet: { origin: 'https://open-test.gasfree.io', prefix: '/nile' },
    mainnet: { origin: 'https://open.gasfree.io', prefix: '/tron' }
}
const ADDRESS = /^T[1-9A-HJ-NP-Za-km-z]{33}$/
const SUBMIT_FIELDS = ['requestId', 'token', 'serviceProvider', 'user', 'receiver', 'value', 'maxFee', 'deadline', 'version', 'nonce', 'sig']
const BODY_LIMIT = 16384


// Il server autentica il servizio; non genera chiavi e non firma trasferimenti.
export function createGasfreeProxy({
    network = 'testnet', apiKey, apiSecret, accessToken,
    fetcher = fetch, now = Date.now, rateLimit = 120, timeoutMs = 15000
}) {

    const target = NETWORKS[network]
    if (!target) throw new Error('GASFREE_NETWORK: scegliere testnet o mainnet')
    if (!apiKey?.trim() || !apiSecret?.trim()) {
        throw new Error('Configurare GASFREE_API_KEY e GASFREE_API_SECRET nel file locale del server')
    }
    if (typeof accessToken !== 'string' || accessToken.length < 32) {
        throw new Error('Configurare GASFREE_PROXY_TOKEN con almeno 32 caratteri')
    }
    const expectedToken = Buffer.from('Bearer ' + accessToken)
    let windowStart = now()
    let requests = 0

    const server = createServer(async (request, response) => {

        response.setHeader('Cache-Control', 'no-store')
        const supplied = Buffer.from(request.headers.authorization ?? '')
        if (supplied.length !== expectedToken.length || !timingSafeEqual(supplied, expectedToken)) {
            return sendError(response, 401, 'Accesso al proxy non autorizzato')
        }

        const currentTime = now()
        if (currentTime - windowStart >= 60000) {
            windowStart = currentTime
            requests = 0
        }
        if (++requests > rateLimit) {
            response.setHeader('Retry-After', '60')
            return sendError(response, 429, 'Troppe richieste al proxy')
        }

        // Le destinazioni sono fisse: il chiamante non può scegliere un URL esterno.
        let url
        try {
            url = new URL(request.url, 'http://localhost')
        } catch {
            return sendError(response, 400, 'Percorso non valido')
        }
        if (url.search || !url.pathname.startsWith(target.prefix + '/api/v1/')) {
            return sendError(response, 404, 'Percorso Gasfree non disponibile per questa rete')
        }
        const path = url.pathname.slice(target.prefix.length)
        const readable = [
            '/api/v1/config/provider/all',
            '/api/v1/config/token/all'
        ].includes(path) || /^\/api\/v1\/address\/T[1-9A-HJ-NP-Za-km-z]{33}$/.test(path) ||
            (path !== '/api/v1/gasfree/submit' && /^\/api\/v1\/gasfree\/[a-zA-Z0-9-]{1,128}$/.test(path))
        const writable = path === '/api/v1/gasfree/submit'
        if (!((request.method === 'GET' && readable) || (request.method === 'POST' && writable))) {
            return sendError(response, 405, 'Operazione Gasfree non consentita')
        }
        if (request.method === 'GET' &&
            (request.headers['transfer-encoding'] || Number(request.headers['content-length'] ?? 0) !== 0)) {
            return sendError(response, 400, 'Le richieste di lettura non accettano un body')
        }

        let body
        if (request.method === 'POST') {
            if (!request.headers['content-type']?.startsWith('application/json')) {
                return sendError(response, 415, 'Usare application/json')
            }
            try {
                body = validateSubmit(JSON.parse(await readBody(request)))
            } catch (error) {
                return sendError(response, error.status ?? 400, 'Autorizzazione di trasferimento non valida')
            }
        }

        const timestamp = Math.floor(now() / 1000).toString()
        const signature = createHmac('sha256', apiSecret)
            .update(request.method + target.prefix + path + timestamp)
            .digest('base64')

        try {
            const upstream = await fetcher(target.origin + target.prefix + path, {
                method: request.method,
                headers: {
                    'Content-Type': 'application/json',
                    Timestamp: timestamp,
                    Authorization: 'ApiKey ' + apiKey + ':' + signature
                },
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: AbortSignal.timeout(timeoutMs),
                redirect: 'error'
            })
            const text = await upstream.text()
            if (response.destroyed) return
            response.writeHead(upstream.status, {
                'Content-Type': upstream.headers.get('content-type') ?? 'application/json'
            })
            response.end(text)
        } catch {
            // Non esporre credenziali, header upstream o dettagli del body negli errori.
            if (!response.destroyed) sendError(response, 502, 'Servizio Gasfree non raggiungibile')
        }
    })

    server.requestTimeout = 30000
    server.headersTimeout = 15000
    return server
}


function sendError(response, status, message) {

    response.writeHead(status, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ code: status, reason: message, data: null }))
}


function readBody(request) {

    return new Promise((resolve, reject) => {
        let size = 0
        let exceeded = false
        const chunks = []
        request.on('data', chunk => {
            size += chunk.length
            if (size > BODY_LIMIT) {
                exceeded = true
                chunks.length = 0
                reject(Object.assign(new Error('Body troppo grande'), { status: 413 }))
            }
            if (!exceeded) chunks.push(chunk)
        })
        request.on('end', () => {
            if (!exceeded) resolve(Buffer.concat(chunks).toString('utf8'))
        })
        request.on('error', reject)
        request.on('aborted', () => reject(new Error('Richiesta interrotta')))
    })
}


function validateSubmit(body) {

    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).some(field => !SUBMIT_FIELDS.includes(field))) {
        throw new Error('Campi non consentiti')
    }
    for (const field of ['token', 'serviceProvider', 'user', 'receiver']) {
        if (typeof body[field] !== 'string' || !ADDRESS.test(body[field])) throw new Error('Indirizzo non valido')
    }
    for (const field of ['value', 'maxFee']) {
        if (typeof body[field] !== 'string' || !/^\d{1,78}$/.test(body[field])) throw new Error('Importo non valido')
    }
    if (BigInt(body.value) <= 0n) throw new Error('Importo non positivo')
    for (const field of ['deadline', 'version', 'nonce']) {
        if (!Number.isSafeInteger(body[field]) || body[field] < 0) throw new Error('Parametro non valido')
    }
    if (body.version !== 1 || typeof body.sig !== 'string' || !/^[a-fA-F0-9]{130}$/.test(body.sig)) {
        throw new Error('Firma non valida')
    }
    if (body.requestId !== undefined && (typeof body.requestId !== 'string' ||
        !/^[a-zA-Z0-9-]{1,128}$/.test(body.requestId))) throw new Error('requestId non valido')
    return body
}
