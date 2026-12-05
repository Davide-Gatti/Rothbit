# Caricamento iniziale degli immobili

Per il blocco del riepilogo su «Non aggiornato» all'avvio vedere anche
[diagnosi e correzione nella versione 0.1.6](ANDROID-PROPERTY-REFRESH.md).

La prima scoperta non deve attendere una scansione completa dei log quando il provider Alchemy configurato limita `eth_getLogs` a intervalli di dieci blocchi. Per gli endpoint Ethereum mainnet e Sepolia ufficiali di Alchemy, il lettore usa `alchemy_getAssetTransfers` per raccogliere i contratti ERC20 ricevuti, paginando fino alla fine e fissando il blocco di lettura.

L'indice serve soltanto alla scoperta. I 64 blocchi recenti vengono ricontrollati tramite log RPC per includere trasferimenti appena avvenuti. Whitelist, categoria esatta, collegamenti Property/TAG/pool, saldo, supply e valore sono verificati on-chain allo stesso blocco. Un indice assente, non valido o non supportato mantiene il percorso ordinario con log e checkpoint; non viene interpretato come un portafoglio vuoto.

La cache della scoperta è legata a rete, indirizzo pubblico e configurazione delle pool, anziché all'identificativo locale del wallet. Recuperare la stessa seed può quindi riutilizzare la scoperta disponibile sul dispositivo. Le vecchie chiavi di cache restano leggibili durante la migrazione. Saldi e valutazioni vengono comunque riletti; la cache non ne certifica l'attualità. Dopo la disinstallazione, la scoperta iniziale riparte con il percorso rapido se disponibile.

Fonte dell'API: [documentazione ufficiale Alchemy](https://www.alchemy.com/docs/data/transfers-api/transfers-endpoints/alchemy-get-asset-transfers).

Verifiche: `tests/property-portfolio.test.mjs` copre avvio iniziale, paginazione indicizzata, controlli on-chain, fallback, cursori incrementali e chiavi di cache; `tests/wallet-summary.test.mjs` verifica la pubblicazione dei saldi nella UI.
