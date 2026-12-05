# Storico della liquidità — 0.1.12

Il primo caricamento e gli arretrati superiori a 256 blocchi usano `alchemy_getAssetTransfers` soltanto su `eth-mainnet.g.alchemy.com` e `eth-sepolia.g.alchemy.com`, gli endpoint già riconosciuti dal progetto. Le pool attualmente verificate restano quelle disponibili nella configurazione Ethereum dell’app.

L’indice cerca esclusivamente trasferimenti ERC20 positivi del contratto USDT verificato fra account e pool, in entrambe le direzioni, fino al blocco dello snapshot. Completa ogni paginazione e rifiuta risposte malformate o cursori ripetuti. Il requisito dei trasferimenti positivi deriva da `addLiquidity` e `removeLiquidity` nel contratto attuale.

I blocchi individuati vengono deduplicati e letti tramite `eth_getLogs`, con al massimo tre richieste concorrenti. Soltanto gli eventi RPC `LiquidityAdded` e `LiquidityRemoved` determinano movimenti, importi e quote. Gli ultimi 64 blocchi vengono sempre ricontrollati tramite scansione ordinaria quando si ricostruisce uno snapshot. Gli eventi vengono verificati rispetto ad account, pool e hash canonici, poi valutati con NAV e cambio storici. Le quote devono ricostruire il saldo attuale senza saldi intermedi negativi.

Un risultato indicizzato viene salvato solo dopo aver completato e verificato lo snapshot. Errori dell’indice o incoerenze avviano la scansione ordinaria dal checkpoint precedente, con la consueta sovrapposizione di 64 blocchi. La cancellazione interrompe anche il fallback. Restano invariati formato cache v1, tentativi con attese progressive, limiti Bitfinex e formula del rendimento EUR. I cambi della cache originale vengono riusati sui blocchi canonici; operazioni nella stessa minuta condividono la lettura del cambio. Uno snapshot già verificato nella sessione non ripete la scansione, dopo i controlli di rete e hash.

La riconciliazione delle quote rileva storici incompleti che modificano il saldo ricostruito. La completezza dei trasferimenti più vecchi dipende comunque dall’indice del provider; una sequenza omessa con effetto netto nullo sulle quote non è dimostrabile dal solo saldo finale.

API ufficiale: [Alchemy Transfers](https://www.alchemy.com/docs/data/transfers-api/transfers-endpoints/alchemy-get-asset-transfers).

## Verifica

- `node --test tests/liquidity-history*.test.mjs`: intervalli lunghi con limite RPC di 10 blocchi, paginazione bidirezionale, duplicati, trasferimenti senza eventi, movimenti multipli per blocco, coda recente, fallback, cancellazione, rate limit, riorganizzazione, cache e confronto dei rendimenti.
- `npm run check`: include anche i controlli TypeScript e backend; i test backend devono poter aprire porte locali.
- `node scripts/check-liquidity-history.mjs`: legge la configurazione pubblica da `.env.android`, individua un account da eventi pubblici ed esegue una verifica reale senza accedere alla custodia né inviare transazioni. Il report `.expo/apk/liquidity-history-0.1.12.json` contiene blocchi, conteggi RPC e durate, senza endpoint o credenziali. Il cambio unitario passato al controllo del rendimento serve solo a verificare l’esecuzione della formula; il report non rappresenta un preventivo EUR attuale.

La verifica Android e il checksum dell’APK sono riportati in `.expo/apk/LEGGIMI-0.1.12.txt`. Gli APK precedenti sono conservati.
