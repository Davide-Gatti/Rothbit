> Archivio storico TRON/Nile: procedure e risultati conservati nella loro forma originale. L’applicazione usa ancora questa implementazione legacy. Il requisito attivo è Ethereum L1 mainnet, con prove su Sepolia; questi indirizzi, transazioni e verifiche non attestano un deployment Ethereum.

# Deployment Rothbit su TRON Nile

Stato: **deploy completato e verifiche superate**. Conferma finale: `2026-10-09T16:16:42.935Z`. Verifica read-only: `2026-10-09T16:18:47.676Z`. Rete: Nile, chain ID **3448148188**, endpoint `https://nile.trongrid.io`. Questi indirizzi e token appartengono esclusivamente alla testnet.

## Contratti e configurazione

| Contratto | Indirizzo Nile |
| --- | --- |
| TAG | [TKZ3DFpZ15YC9MvohArKnDesdkfxG6WaCg](https://nile.tronscan.org/#/contract/TKZ3DFpZ15YC9MvohArKnDesdkfxG6WaCg/code) |
| LiquidityPool | [TNvt6HDZMu7V5sStMHtr2pPpTpeaWkXWae](https://nile.tronscan.org/#/contract/TNvt6HDZMu7V5sStMHtr2pPpTpeaWkXWae/code) |
| TransparentUpgradeableProxy | [TYeMFa11Pq9YiGU1Er6Xikd7qDRgxr98tD](https://nile.tronscan.org/#/contract/TYeMFa11Pq9YiGU1Er6Xikd7qDRgxr98tD/code) |
| ProxyAdmin | [TXmxFgf5aaLUdT85vitRoeGvuAoK31ZKGW](https://nile.tronscan.org/#/contract/TXmxFgf5aaLUdT85vitRoeGvuAoK31ZKGW/code) |

- **Indirizzo operativo del pool:** `TYeMFa11Pq9YiGU1Er6Xikd7qDRgxr98tD`. Usare questo indirizzo con l'ABI LiquidityPool per conversioni, liquidità, swap e amministrazione del pool; non usare l'implementazione.
- **USDT di test:** `TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf`. Nome on-chain Tether USD, simbolo USDT, 6 decimali. Indirizzo indicato dal [faucet ufficiale Nile](https://nileex.io/join/getJoinPage) e verificato interrogando il contratto sulla rete Nile. Nessun token USDT nuovo è stato distribuito.
- **Deployer e owner iniziale:** `TYb2sanu4gBP1dfFzSc4Ap5WDSecfxjws1`. È l'owner di TAG, del pool e di ProxyAdmin, verificato on-chain.
- ProxyAdmin è stato creato dal costruttore del proxy, nella stessa transazione del proxy.
- `initialize(usdt, tag, owner)` è stato eseguito atomicamente dal costruttore del proxy.
- TAG è collegato definitivamente al proxy con `setPool`.
- Al termine del deployment infrastrutturale non esistevano Property. Successivamente è stata distribuita e collegata [la Property demo RDEMO](PROPERTY.md). Depositi immobiliari, emissioni TAG, liquidità e swap non sono ancora avviati.

## Transazioni e costi effettivi

Tutte le receipt sono state lette da `walletsolidity/gettransactioninfobyid` e le transazioni confermate da `walletsolidity/gettransactionbyid`: risultato **SUCCESS** per tutte e quattro.

| Operazione | Transazione | Blocco | Costo TRX di test | Energy totale |
| --- | --- | ---: | ---: | ---: |
| TAG | [b5b006351436ed7625724a6f8798934d39e7eb34f0eb7ac17032950bc3849a0c](https://nile.tronscan.org/#/transaction/b5b006351436ed7625724a6f8798934d39e7eb34f0eb7ac17032950bc3849a0c) | 71677425 | 84.1510 | 778590 |
| LiquidityPool | [4db369717611ce0abf7971d841f6a505fe668a4f99990df9efb03bfba263e9f2](https://nile.tronscan.org/#/transaction/4db369717611ce0abf7971d841f6a505fe668a4f99990df9efb03bfba263e9f2) | 71677445 | 319.7558 | 3020888 |
| TransparentUpgradeableProxy | [d6e64a66d2fee19b7b7774a6b26f4ac4cb306f4daf0fb46eaace42ff62faaea3](https://nile.tronscan.org/#/transaction/d6e64a66d2fee19b7b7774a6b26f4ac4cb306f4daf0fb46eaace42ff62faaea3) | 71677465 | 70.3669 | 655749 |
| TAG.setPool | [27975826858c00defbbe4764e6ad3e82b952b4d01ba0df5dac6e132df4f00122](https://nile.tronscan.org/#/transaction/27975826858c00defbbe4764e6ad3e82b952b4d01ba0df5dac6e132df4f00122) | 71677508 | 2.3106 | 23106 |

Saldo iniziale: **1000.0000 TRX** gratuiti dal faucet. Costo totale addebitato: **476.5843 TRX**. Saldo residuo al termine del deployment infrastrutturale: **523.4157 TRX**. Sono stati usati soltanto fondi della testnet; nessuna transazione è stata inviata in mainnet. I costi includono le fee riportate nelle receipt e sono misure di questa esecuzione, non preventivi per altre reti o operazioni.

## Verifiche effettive sulla TVM

- Risultato e finalizzazione delle quattro transazioni.
- Confronto del bytecode runtime via `eth_getCode` con il build ufficiale solc.tron 0.8.31, commit c2812a3d, target Paris, optimizer 200. Per il proxy il confronto tiene conto dell'immutable ProxyAdmin; gli hash runtime completi del deployment sono salvati nel manifest pubblico.
- Owner TAG, owner pool e owner ProxyAdmin.
- `pool.USDT()`, `pool.TAG()` e `TAG.pool()`.
- Slot ERC-1967 di implementazione e amministratore del proxy.
- Supply TAG **0**, valore TAG **0**, riserve USDT/TAG **0**, liquidità totale **0**.
- Simulazione senza broadcast: il proxy rifiuta una seconda inizializzazione con `InvalidInitialization()`.
- Simulazione senza broadcast: l'implementazione rifiuta l'inizializzazione diretta con `InvalidInitialization()`.
- Simulazione senza broadcast: l'owner TAG non può emettere TAG direttamente; `mint` rifiuta la chiamata con `Caller must be pool`.

Il porting aveva già superato 226 test locali EVM e la validazione OpenZeppelin degli upgrade EVM/TVM. Le verifiche qui elencate sono state eseguite anche contro i contratti effettivamente distribuiti su Nile. Non sono stati esercitati depositi, riscatti, swap, liquidità o un upgrade on-chain: senza Property e riserve queste operazioni non sono avviate.

## Custodia e poteri amministrativi

È stato creato un account locale dedicato al deploy di test. La sua chiave è in `contracts/.deploy/nile-wallet.json`, con permessi **0600**, dentro una directory **0700**, esclusa da Git. La chiave non è presente in questi report e non è stata inviata al nodo né al backend. Il runner firma localmente e invia soltanto transazioni firmate. Il wallet amministrativo è distinto dal wallet dell'app.

Conservare un backup privato del file wallet: la chiave serve per tutte le successive azioni amministrative. TAG e Property non sono aggiornabili. Il pool è aggiornabile dall'owner di ProxyAdmin, che può sostituirne la logica. L'owner del pool controlla whitelist Property e rivalutazioni immobiliari. Il collegamento TAG → proxy è definitivo e il TAG può essere emesso soltanto dal pool; cambiare owner TAG non cambia questi poteri del pool.

Pool, ProxyAdmin e TAG hanno ownership separate: un trasferimento di una non trasferisce le altre. TAG usa Ownable2Step e richiede l'accettazione del nuovo owner. Questo deployment non ha trasferito o rinunciato ad alcuna ownership.

## Stato dell'app e passi successivi

Il deploy non configura automaticamente il wallet o il frontend per usare i nuovi contratti. Nell'integrazione futura utilizzare il proxy come indirizzo del pool e gli ABI archiviati. Il codice applicativo non è stato modificato in questo lavoro.

La [Property demo RDEMO](PROPERTY.md) è ora distribuita, autorizzata e collegata. Prima di emettere TAG occorre depositarne token attraverso `propertyToTAG`. Dopo l'emissione di TAG coperti, approvare USDT e TAG al proxy e fornire liquidità prima di eseguire swap. Il pool è correttamente vuoto e non offre ancora negoziazione.

**Verifica dei sorgenti nell'explorer:** non è stata pubblicata una verifica dei sorgenti su TRONSCAN. È stata verificata direttamente la corrispondenza del bytecode on-chain; l'input completo per la verifica dei sorgenti è archiviato in `verification-input.json`, con i sorgenti e le impostazioni esatte.

## Artefatti e strumenti salvati

- `deployment.json`: indirizzi, owner, receipt complete, costi, hash runtime e stato finale; nessun segreto.
- `verification.json`: esito dei controlli read-only e dati dei revert attesi.
- `verification-input.json`: input Standard JSON completo del compilatore, inclusi i 37 sorgenti di produzione e dipendenze.
- `artifacts/`: ABI, bytecode, storage layout e manifest del build distribuito.
- `deployment.log` e `verification.log`: risultati finali del runner e della verifica.
- `contracts/scripts/deploy-nile.mjs`: sequenza di deploy con journal persistente, controllo rete/build, firma locale, receipt definitive e verifiche prima del collegamento TAG.
- `contracts/scripts/verify-nile.mjs`: verifica read-only del deployment, senza accesso al file wallet o firma di transazioni.
- `contracts/package.json` e lockfile: TronWeb **6.3.0** fissato come dipendenza di sviluppo, comandi `deploy:nile` e `verify:nile`.
- `contracts/.gitignore`: esclusione dell'account e del journal privato `.deploy/`.

Il primo controllo runtime è stato corretto per usare `eth_getCode`: `getContract` restituisce il bytecode di creazione. La ripresa del runner ha riutilizzato le tre distribuzioni già confermate e ha inviato soltanto la transazione `TAG.setPool`; non ci sono stati deploy duplicati o transazioni fallite on-chain.

Per ripetere i controlli, da `contracts`: `npm run verify:nile`. Questo comando legge lo stato iniziale atteso e non modifica la blockchain; dopo future operazioni economiche o upgrade alcune verifiche di stato iniziale andranno adattate.

Il successivo deploy della Property ha consumato altri 124,0005 TRX di test; il saldo attuale rilevato è 399,4152 TRX. Il dettaglio è in [PROPERTY.md](PROPERTY.md).
