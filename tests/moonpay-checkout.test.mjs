import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { validateCheckoutUrl, allowCheckoutNavigation } = await loadTypescript(new URL('../frontend/moonpayCheckout.ts', import.meta.url))
const url = 'https://buy-sandbox.moonpay.com/?apiKey=pk_test_fixture&walletAddress=tb1qfixture&currencyCode=%62tc&allowedIpAddress=fixture&signature=fixture'


test('embedded checkout preserves the exact signed URL and rejects invalid origins and signatures', () => {

    assert.equal(validateCheckoutUrl(url, 'sandbox'), url)
    for (const changed of [url.replace('buy-sandbox.moonpay.com', 'evil.example'), url.replace('https:', 'http:'),
        url + '&signature=duplicate', url + '#fragment', url.replace('signature=fixture', 'signature='),
        url.replace('pk_test_fixture', 'pk_live_fixture'), url.replace('walletAddress=tb1qfixture', 'walletAddress=')]) {
        assert.throws(() => validateCheckoutUrl(changed, 'sandbox'))
    }
    assert.throws(() => validateCheckoutUrl(url, 'production'))
})


test('embedded checkout permits HTTPS redirects and rejects local files and unsolicited app launches', () => {

    for (const raw of ['https://buy.moonpay.com/', 'https://verify.example/3ds', 'about:blank']) assert.equal(allowCheckoutNavigation(raw), true)
    for (const raw of ['http://example.com', 'javascript:alert(1)', 'file:///tmp/file', 'intent://example',
        'https://user:password@example.com', 'invalid']) assert.equal(allowCheckoutNavigation(raw), false)
})


test('checkout stays in a native modal and closing it never asserts payment success', async () => {

    const flow = await readFile(new URL('../frontend/EuroBuyFlow.tsx', import.meta.url), 'utf8')
    const checkout = await readFile(new URL('../frontend/MoonpayCheckout.tsx', import.meta.url), 'utf8')
    assert.doesNotMatch(flow, /openBrowserAsync/)
    assert.match(flow, /setCheckout\(validateCheckoutUrl\(buyUrl/)
    assert.match(flow, /onClose=\{\(\) => setCheckout\(null\)\}/)
    assert.doesNotMatch(flow, /pagamento riuscito|pagamento completato|setPaymentSuccess/)
    assert.match(flow, /setCheckout\(null\)/)
    assert.match(checkout, /onRequestClose=\{onClose\}/)
    assert.match(checkout, /source=\{\{ uri: url \}\}/)
    assert.match(checkout, /onShouldStartLoadWithRequest/)
    assert.doesNotMatch(checkout, /injectJavaScript|onMessage|openURL|console\./)
})
