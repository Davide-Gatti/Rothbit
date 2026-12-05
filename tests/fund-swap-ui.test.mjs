import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'


const source = name => readFile(new URL('../frontend/' + name, import.meta.url), 'utf8')
test('fund swaps use Ethereum USDT and funds in both directions, keeping the common controls', async () => {
    const screen = await source('RothbitWalletScreen.tsx')
    const route = screen.slice(screen.indexOf('  const fundSwapRoute'), screen.indexOf('  const fundSwapCategory'))
    for (const text of ["swapFromAsset.id === 'usdt'", "swapToAsset.id === 'usdt'", "swapNetworkSelections.from === 'ethereum'",
        "swapNetworkSelections.to === 'ethereum'", "swapRealEstateSelections.from.mode === 'funds'", "swapRealEstateSelections.to.mode === 'funds'"]) assert.ok(route.includes(text))
    assert.match(screen, /const swapOperation = fundSwapRoute \? fundSwap : propertyConversion/)
    assert.match(screen, /fundSwapRoute \? fundSwapEstimated != null \? quantityText\(fundSwapEstimated, 6\) : null/)
    assert.match(screen, /!propertyConversionRoute && !fundSwapRoute/)
    assert.match(screen, /if \(fundSwapRoute\) \{ void fundSwap.execute\(\); return \}/)
    assert.match(screen, /setSwapNetworkSelections\(\(currentSelections\) => \(\{\s*from: currentSelections.to,\s*to: currentSelections.from/)
    assert.match(screen, /tokenUnits: fundSwapRoute/)
    assert.match(screen, /fundSwapDirection === 'tag-to-usdt' \? fundSwapCategory : swapFromAsset.symbol/)
})
test('fund quote and result reuse existing cards, show minimum, pool fee and network fee', async () => {
    const details = await source('FundSwapDetails.tsx'), balance = await source('useSwapSourceBalance.ts')
    assert.match(details, /<QuoteCard/)
    assert.match(details, /<SendTransactionResult operation="swap"/)
    assert.match(details, /label: 'Minimo ricevuto'/)
    assert.match(details, /0,5% inclusa/)
    assert.match(details, /label: 'Commissione di rete', value: quantityText\(quote.fee, 6\) \+ ' USDT'/)
    assert.doesNotMatch(details, /Limite massimo di rete/)
    assert.doesNotMatch(details, /tolleranza 0,5%|USDT \(limite/)
    assert.match(details, /received=\{record\?\.received/)
    assert.match(balance, /if \(tokenUnits && realEstateMode === 'funds'\)[\s\S]*?fund\?\.tokenBalance[\s\S]*?decimals: 6/)
})

test('real metrics restore the existing price impact and delta layout with signed percentages', async () => {
    const screen = await source('RothbitWalletScreen.tsx')
    assert.match(screen, /fundSwapRoute && swapEstimatedAmount != null && fundSwap.metrics/)
    assert.match(screen, /Price Impact: \{swapPercent\(\(fundSwap.metrics\?\.priceImpact \?\? null\)\)\}/)
    assert.match(screen, /styles.swapDelta[\s\S]*?swapPercent\(\(fundSwap.metrics\?\.deltaBefore \?\? null\), true\)[\s\S]*?→[\s\S]*?swapPercent\(\(fundSwap.metrics\?\.deltaAfter \?\? null\), true\)/)
    const { loadTypescript } = await import('./helpers/load-typescript.mjs')
    const { swapPercent, swapDeltaColor } = await loadTypescript(new URL('../frontend/swapMetrics.ts', import.meta.url))
    assert.equal(swapPercent({ numerator: -3n, denominator: 2n }, true), '-1,5%')
    assert.equal(swapPercent({ numerator: 2n, denominator: 1n }, true), '+2%')
    assert.equal(swapPercent({ numerator: 0n, denominator: 1n }, true), '0%')
    assert.equal(swapPercent(null, true), '—')
    assert.equal(swapDeltaColor({ numerator: -1n, denominator: 1n }), '#FF5757')
    assert.equal(swapDeltaColor({ numerator: 1n, denominator: 1n }), '#39FF14')
})

test('the quote button uses a fixed space captured before metrics, without a correction after they appear', async () => {
    const screen = await source('RothbitWalletScreen.tsx'), details = await source('FundSwapDetails.tsx')
    // Una nuova coppia può avere la stessa altezza: il rimontaggio deve comunque generare onLayout.
    assert.match(screen, /<View key=\{fundSwapRoute \? swapLayoutKey : 'swap-default'\}\s*onLayout=/)
    const layoutKey = screen.match(/swapLayoutKey = JSON.stringify\(\[[\s\S]*?\]\)/)?.[0] ?? ''
    assert.match(layoutKey, /swapNetworkSelections/)
    assert.match(layoutKey, /swapRealEstateSelections.to.mode/)
    assert.doesNotMatch(layoutKey, /propertyAddress|swapAmount/)
    assert.match(screen, /swapOperation.quote \|\| \(swapEstimatedAmount != null && fundSwap.metrics && swapLayout\?\.key === swapLayoutKey\)\) return/)
    assert.match(screen, /current\?\.key === swapLayoutKey \? current : \{ key: swapLayoutKey, height \}/)
    assert.match(screen, /swapLayout\?\.key === swapLayoutKey\s*\? \{ height: swapLayout.height \} : undefined/)
    assert.match(screen, /fundSwap.metrics && swapLayout\?\.key === swapLayoutKey && <>/)
    assert.doesNotMatch(screen, /swapDestinationHeight/)
    const button = screen.slice(screen.indexOf('accessibilityLabel={swapButtonLabel}'), screen.indexOf('<Modal', screen.indexOf('accessibilityLabel={swapButtonLabel}')))
    assert.doesNotMatch(button, /translateY/)
    assert.match(details, /<ScrollView style=\{\{ height: 40, flexGrow: 0 \}\}/)
})

test('USDT -> single property reuses the fund swap hook, common controls, cards and result without a second confirmation', async () => {
    const screen = await source('RothbitWalletScreen.tsx'), hook = await source('useFundSwap.ts'), details = await source('FundSwapDetails.tsx')
    assert.match(screen, /const usdtPropertyRoute = swapFromAsset.id === 'usdt' && swapNetworkSelections.from === 'ethereum' &&\s*swapToAsset.id === 'real-estate' && swapRealEstateSelections.to.mode === 'single-property'/)
    assert.match(screen, /const fundSwapRoute = usdtPropertyRoute \|\|/)
    assert.match(screen, /fundSwapDirection = propertyUsdtRoute \? 'property-to-usdt' : usdtPropertyRoute \? 'usdt-to-property'/)
    assert.match(screen, /property: usdtPropertyRoute \? swapRealEstateSelections.to.propertyAddress : propertyUsdtRoute \? swapPropertyHolding\?\.address : undefined/)
    assert.match(screen, /swapEstimatedAmount = swapNeedsRealEstateType \? null : usdtPropertyRoute \? swapPropertyEuro/)
    assert.match(screen, /swapResultUnit = usdtPropertyRoute \? 'EUR'/)
    assert.match(hook, /request.direction === 'usdt-to-property' && !isValidEthereumAddress/)
    assert.match(details, /<QuoteCard received=\{outputText\(quote.amountOut\)\}/)
    assert.match(details, /propertySwap \|\| propertySale \? '0,5% \+ 0,2% incluse'/)
    assert.match(details, /Quote fondo ricevute/)
    assert.match(details, /receivedTAG: propertySwap \|\| propertySale \? record\?\.receivedTAG/)
    assert.match(details, /receivedProperty: propertySwap \? record\?\.received/)
    assert.doesNotMatch(details, /seconda conferma|Conferma conversione|Conferma acquisto TAG/)
})


test('single property -> USDT keeps EUR input, owned property selection and the same quote/submit/result controls', async () => {
    const screen = await source('RothbitWalletScreen.tsx'), hook = await source('useFundSwap.ts'), details = await source('FundSwapDetails.tsx')
    assert.match(screen, /propertyUsdtRoute = swapFromAsset.id === 'real-estate' && swapRealEstateSelections.from.mode === 'single-property' &&\s*swapToAsset.id === 'usdt' && swapNetworkSelections.to === 'ethereum'/)
    assert.match(screen, /fundSwapDirection = propertyUsdtRoute \? 'property-to-usdt'/)
    assert.match(screen, /fundSwapCategory = propertyUsdtRoute \? swapPropertyHolding\?\.code/)
    assert.match(screen, /propertyUsdtRoute \? swapPropertyHolding\?\.address/)
    assert.match(hook, /request.direction === 'property-to-usdt' \? 2 : 6/)
    assert.match(hook, /propertySwapGuard\(configuration.network\)/)
    assert.match(details, /input = propertySale \? 'EUR'/)
    assert.match(details, /decimals=\{propertySale \? 2 : 6\}/)
    assert.match(details, /propertySale \? record.amountEuroCents! : record.amountIn/)
    assert.match(details, /<QuoteCard/)
    assert.match(details, /<SendTransactionResult operation="swap"/)
})
