import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { buyAmountIssue, buyErrorMessage, buyLimitText } = await loadTypescript(new URL('../frontend/buyQuote.ts', import.meta.url))
const euro = { metadata: { minBuyAmount: 20, maxBuyAmount: 10000 } }


test('quote amounts respect catalog limits including boundaries and fractional cents', () => {
    assert.equal(buyAmountIssue(56675600, euro), 'La quantità supera l’importo massimo di 10.000,00 EUR.')
    assert.equal(buyAmountIssue(1000000, euro), null)
    assert.equal(buyAmountIssue(1000001, euro), 'La quantità supera l’importo massimo di 10.000,00 EUR.')
    assert.equal(buyAmountIssue(2000, euro), null)
    assert.equal(buyAmountIssue(1999, euro), 'Importo minimo: 20,00 EUR')
    assert.equal(buyAmountIssue(2000, { metadata: { minBuyAmount: 30.01, maxBuyAmount: 500.99 } }), 'Importo minimo: 30,01 EUR')
    assert.equal(buyAmountIssue(50100, { metadata: { minBuyAmount: 30.01, maxBuyAmount: 500.99 } }), 'La quantità supera l’importo massimo di 500,99 EUR.')
    assert.equal(buyLimitText(euro), 'Importo consentito: da 20,00 EUR a 10.000,00 EUR')
})


test('missing catalog bounds do not invent a maximum or bypass the application minimum', () => {
    assert.equal(buyLimitText(undefined), 'Importo minimo: 20,00 EUR')
    assert.equal(buyAmountIssue(2000, undefined), null)
    assert.equal(buyAmountIssue(1999, { metadata: { minBuyAmount: 10 } }), 'Importo minimo: 20,00 EUR')
    for (const value of [null, NaN, Infinity, 20.5, -2000, Number.MAX_SAFE_INTEGER + 1]) {
        assert.equal(buyAmountIssue(value, euro), 'Inserisci un importo valido in euro.')
    }
})


test('bridge errors show readable known messages and never arbitrary provider data', () => {
    const message = 'Importo superiore al massimo MoonPay'
    assert.equal(buyErrorMessage(new Error(JSON.stringify({ code: 'UNKNOWN', message, error: message }))), message)
    assert.equal(buyErrorMessage({ message: JSON.stringify({ message }) }), message)
    assert.equal(buyErrorMessage(new Error('Preventivo scaduto: aggiornalo prima di continuare')), 'Preventivo scaduto: aggiornalo prima di continuare')
    for (const cause of [new Error('https://example.com/?apiKey=pk_test_sensitive'), '{broken',
        new Error(JSON.stringify({ message: 'Server error pk_test_sensitive', url: 'https://example.com/' })),
        new Error('Failed to fetch MoonPay buy quote: 503 unavailable'), null]) {
        assert.equal(buyErrorMessage(cause), 'Operazione MoonPay non disponibile. Controlla la connessione e riprova.')
    }
})
