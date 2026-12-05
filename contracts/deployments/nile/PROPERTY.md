> Archivio storico TRON/Nile: procedure e risultati conservati nella loro forma originale. L’applicazione usa ancora questa implementazione legacy. Il requisito attivo è Ethereum L1 mainnet, con prove su Sepolia; questi indirizzi, transazioni e verifiche non attestano un deployment Ethereum.

# Property demo su TRON Nile

Stato: **distribuita, autorizzata e collegata al pool**, con tre transazioni confermate e risultato SUCCESS. Verifica finale: `2026-10-09T17:07:35.734Z`.

- Contratto: [TYHKiTLXF9n9yybWGcKSFrSQY2qpe5girg](https://nile.tronscan.org/#/contract/TYHKiTLXF9n9yybWGcKSFrSQY2qpe5girg/code).
- Nome: **Rothbit Demo Property**; simbolo **RDEMO**; decimali **6**.
- Valore totale simulato: **100.000 USD**, cioè 100.000.000.000 unità minime USD. È una demo, non la valutazione di un immobile reale e non il valore di ciascun token.
- Supply iniziale: **21.000.000 token**, cioè 21.000.000.000.000 unità minime, interamente assegnate a `TYb2sanu4gBP1dfFzSc4Ap5WDSecfxjws1`.
- Owner: `TYb2sanu4gBP1dfFzSc4Ap5WDSecfxjws1`, lo stesso wallet locale del deploy di TAG e pool.
- Pool collegato: [TYeMFa11Pq9YiGU1Er6Xikd7qDRgxr98tD](https://nile.tronscan.org/#/contract/TYeMFa11Pq9YiGU1Er6Xikd7qDRgxr98tD/code), indirizzo del proxy.
- `pool.allowedProperties(property)` è true e `Property.pool()` restituisce il proxy. Il collegamento è definitivo.

## Transazioni e costi

| Operazione | Transazione | Costo TRX di test | Blocco |
| --- | --- | ---: | ---: |
| Property | [37ff9040e12a3856d1ac33c5aa75d17fb37d19496679a2a54ceb25df826b23a4](https://nile.tronscan.org/#/transaction/37ff9040e12a3856d1ac33c5aa75d17fb37d19496679a2a54ceb25df826b23a4) | 118.9290 | 71678484 |
| Pool.addAllowedProperty | [ba02ab242813ce7841ed0bb4e83e456ea3326cbfe22fc668c4197aedef30d84b](https://nile.tronscan.org/#/transaction/ba02ab242813ce7841ed0bb4e83e456ea3326cbfe22fc668c4197aedef30d84b) | 2.4295 | 71678505 |
| Property.setPool | [43d25c95cd330cf55844152abf443d928596da7a3814cc72a37b8206fba365ec](https://nile.tronscan.org/#/transaction/43d25c95cd330cf55844152abf443d928596da7a3814cc72a37b8206fba365ec) | 2.6420 | 71678524 |

Costo aggiuntivo: **124.0005 TRX di test**. Saldo residuo: **399.4152 TRX**. Costo cumulativo di TAG/pool/Property: **600.5848 TRX di test**, su 1.000 TRX gratuiti ricevuti dal faucet. Nessuna transazione mainnet.

## Verifiche

- Tre receipt dal nodo Solidity e sette transazioni complessive confermate con risultato SUCCESS.
- Bytecode di creazione confrontato con il manifesto del build originale; runtime confrontato tramite eth_getCode. L'immutable deployedAt coincide con il timestamp on-chain. Il controllo successivo verifica l'hash runtime completo.
- Nome, simbolo, 6 decimali, owner, valore totale, supply e saldo del destinatario verificati on-chain.
- Autorizzazione nel pool e collegamento definitivo della Property verificati on-chain.
- Simulazione senza broadcast: il mint prima del primo anno è respinto con `Annual mint limit exceeded`.
- Simulazione senza broadcast: un secondo setPool è respinto con `Pool already set`.
- Verifiche dei contratti TAG, pool, proxy e ProxyAdmin ancora superate.

Il primo budget annuale di mint sarà disponibile da **2027-10-09T17:04:39+00:00**, con massimo 21.000 token per periodo di 365 giorni, secondo il contratto esistente. Il budget inutilizzato non si accumula. L'owner Property può eseguire il mint; le rivalutazioni passano invece dal pool e hanno i limiti temporali e di variazione descritti nel README dei contratti.

## Stato economico e integrazione

Nessun token Property è stato approvato o depositato nel pool: `depositedProperties(property) = 0`. Supply TAG, valore TAG, riserve USDT/TAG e liquidità restano zero. Il deploy della Property da solo non emette TAG né avvia swap.

La Property è pronta per un futuro deposito: il titolare dei token dovrà approvare il proxy e chiamare `propertyToTAG(property, amount)`. Per gli swap sarà poi necessaria liquidità USDT/TAG. Queste operazioni non sono state eseguite in questo lavoro.

Il frontend legge ora questa demo su Nile e ne mostra il saldo e il valore proporzionale per il wallet attivo (vedere il rapporto di trasferimento). I sorgenti non sono stati pubblicati come verificati nell'explorer; ABI e bytecode sono in `artifacts/Property.json` e l'input del compilatore è già archiviato in `verification-input.json`.

## Modifiche al progetto

Nessuna modifica a `src/Tokens/Property.sol`, supply, decimali, regole di mint o valutazioni: è stata distribuita una nuova istanza del contratto già compilato con solc.tron 0.8.31, target Paris, optimizer 200.

Aggiunti `scripts/deploy-property-nile.mjs` e comando `npm run deploy:property:nile`, con journal e ripresa senza deploy duplicati. Esteso `scripts/verify-nile.mjs` per verificare anche questa Property, le receipt e i revert attesi. Salvati `property.json`, questo rapporto, i log e l'artefatto Property; aggiornata la documentazione.

La chiave del deployer rimane nel file locale protetto già creato per il deployment principale; nessun segreto è stato inserito in questi artefatti o inviato al backend.

## Trasferimento al wallet dell’utente

Il 9 ottobre 2026 tutti i **21.000.000 RDEMO** sono stati trasferiti a
`TXyANctgR92QW4RAGpHSYkPJ39GPcyo63U`. Il saldo del deployer è ora zero;
l’owner amministrativo resta `TYb2sanu4gBP1dfFzSc4Ap5WDSecfxjws1`.

[Transazione confermata SUCCESS](https://nile.tronscan.org/#/transaction/71545d76ca87592ac56767fafb18bb68803c507dc54ba012cd8c66b67ccee206),
blocco 71678772, costo **3,1516 TRX di test**. Costo cumulativo di tutte le operazioni:
**603,7364 TRX**, saldo residuo del deployer **396,2636 TRX**.
`property.json` conserva il deployment storico; `property-transfer.json` registra il trasferimento,
la receipt e i saldi successivi. Il verificatore considera entrambi gli artefatti.

La Home e “I miei immobili” usano il saldo `balanceOf(wallet)`, `totalSupply()` e
`getValue()` della Property sullo stato solidificato Nile. Il valore della quota è
`balance × getValue / totalSupply / 10^6` USD. Nessun importo di 100.000 USD è fissato
nel frontend: tale importo proviene dal contratto. La conversione EUR usa la quotazione
USDT/EUR già recuperata dall’app, assumendo 1 USDT = 1 USD; la scheda Property mostra soltanto EUR arrotondati all’intero. È un valore registrato per una demo, non un prezzo di mercato.

Il frontend individua i token posseduti e verifica `allowedProperties(token)` nel pool Nile: in mainnet non vengono
letti i contratti di test. Il refresh parte ogni 15 secondi dopo la lettura precedente,
si sospende in background e a wallet bloccato. Errori non generano un saldo zero inventato:
si conserva l’ultima lettura della sessione segnalata come “Non aggiornato”, oppure si mostra
“—”. Gli indirizzi e le sessioni precedenti vengono scartati. Fondi e posizioni di liquidità
fittizi sono rimossi dal portafoglio; ulteriori Property autorizzate e possedute vengono scoperte automaticamente.

Per vedere RDEMO occorre selezionare **testnet** e aprire il wallet che espone l’indirizzo
TRON/GasFree destinatario. WDK GasFree restituisce il proprio indirizzo smart account;
può differire dall’indirizzo TRON ordinario della stessa seed. L’app non somma indirizzi
estranei al wallet attivo. Non è stato trasferito l’owner e non è stato depositato nulla nel pool.
La firma WDK e il backend non sono cambiati. La lettura HTTP pubblica evita di aggiungere
TronWeb al bundle React Native; TronWeb è utilizzato negli script locali di deployment e trasferimento.

Verifiche: lettore effettivo del frontend provato sul destinatario Nile (100% e 100.000 USD),
receipt e saldi solidificati verificati da `npm run verify:nile`. Typecheck e test della
valutazione, API, polling e isolamento delle sessioni eseguiti; l’interfaccia non è stata
verificata su un dispositivo in questo intervento.

Dettaglio delle modifiche di integrazione:

- `runtime/propertyPortfolio.ts`: pool Nile, scoperta paginata dei token posseduti, filtro allowedProperties, validazione chain ID e risposte ABI, letture solidificate, calcolo proporzionale con BigInt e modello delle schede.
- `runtime/usePropertyPortfolio.ts`: polling collegato a wallet, account, rete e provider; annullamento delle risposte obsolete e sospensione in background/blocco.
- `runtime/useWalletSummary.ts` e `frontend/walletSummary.ts`: contributo immobiliare reale nel totale, conversione EUR dalla quotazione corrente, stato di aggiornamento; namespace cache nuovo per scartare i totali dimostrativi precedenti.
- `frontend/RothbitWalletScreen.tsx`, `realEstate.ts` e `RealEstateHoldings.tsx`: rimosso il portafoglio mock e il saldo fisso; Home, schede, selettori e saldo di invio ricevono il portafoglio letto. La scheda mostra EUR senza centesimi e la percentuale posseduta.
- `frontend/sendBalance.ts`: controvalore EUR ricevuto dal lettore; dati non aggiornati non abilitano un importo massimo. L’invio Property dall’app rimane una funzionalità non disponibile.
- `frontend/tronAddress.ts`: codifica del parametro ABI address Base58Check validato; `automaticBalance.ts`: observer reso generico per pubblicare lo snapshot oltre ai saldi interi.
- `scripts/transfer-property-nile.mjs`: firma locale, journal e ripresa dello stesso trasferimento; `verify-nile.mjs`: receipt e saldi post trasferimento; `deploy-property-nile.mjs`: un deployment già completato passa alla verifica e non richiede più il saldo iniziale del deployer.
- Test aggiornati e `tests/property-portfolio.test.mjs` aggiunto; documentazione e comando `transfer:property:nile` aggiornati.

La suite completa ha riportato **306 test passati e 2 falliti**: i due test UI aspettano
il vecchio testo delle affiliazioni e le vecchie etichette delle reti, componenti non modificate
in questo intervento. Typecheck superato e tutti i test pertinenti alla Property, al riepilogo,
ai saldi e ai selettori passati. Il primo tentativo della suite nel sandbox impediva inoltre
l’avvio dei server HTTP locali dei test; fuori dal sandbox quei test sono passati.

### Verifica dell’app in esecuzione dopo la segnalazione del mock

Il 9 ottobre, dopo la segnalazione dell’utente, l’ispezione UI dell’emulatore ha
confermato che la sessione ancora aperta mostrava `#ITA03A`. Il bundle Android
attualmente servito da Metro contiene il lettore Property e il portafoglio reale;
non contiene `#ITA03A`, `mock-property-1`, `MOCK_REAL_ESTATE_PORTFOLIO` o il vecchio
indirizzo mock. È stato effettuato Reload dal menu di sviluppo Android, senza
reinstallare l’app o cancellare dati. Il nuovo bundle è stato caricato, ma lo
sblocco si è fermato sull’avviso del Keystore software: è stata richiesta
all’utente la conferma sul dispositivo. La scheda con i dati reali non è ancora
stata verificata nella sessione sbloccata del dispositivo.

### Riconoscimento da allowedProperties

Rimosso dal codice il contratto RDEMO fisso. È configurato il proxy del pool Nile;
il lettore consulta l’endpoint paginato TronGrid `/v1/accounts/{wallet}/trc20/balance`
per scoprire gli indirizzi dei token posseduti, poi legge `allowedProperties(address)`
dal pool sullo stato solidificato. Solo gli indirizzi autorizzati vengono interrogati
per saldo, supply, valore USD, decimali e simbolo effettivo. I saldi dell’indice
non sono usati per la valutazione. La lista può includere più immobili; il totale
somma tutte le quote, mentre il saldo di invio usa soltanto l’immobile selezionato.

Nessuna modifica o upgrade ai contratti, nessuna nuova transazione. Una nuova Property
ricevuta viene scoperta quando compare nell’indice TRON, quindi può esserci ritardo
di indicizzazione prima del refresh dell’app. Il mapping del pool non è enumerabile:
l’indice serve per trovare i candidati, il pool resta la fonte dell’autorizzazione.
Errori dell’indice, del pool o dei dati di una Property rendono la lettura non aggiornata;
non producono un totale parziale marcato come completo. I contratti autorizzati devono
esporre le funzioni Property necessarie per leggere il valore; `symbol()` è letto come
stringa ABI. La rete mainnet attende la configurazione di un pool effettivamente distribuito.

Verifica live Nile: RDEMO scoperto dal wallet destinatario, 21.000.000 token, valore
proporzionale 100.000 USD; esclusi gli altri token non autorizzati. Test con indirizzi
Property sconosciuti, più immobili, paginazione, filtro autorizzazioni, saldi zero ed
errori dell’indice superati insieme al typecheck.

Fonti API ufficiali:
[TronGrid TRC20 balances](https://developers.tron.network/reference/get-trc20-token-balances-by-address),
[letture solidificate](https://developers.tron.network/reference/triggerconstantcontract-1).

Verifica Android della nuova scoperta completata: nella schermata “I miei immobili”
appaiono RDEMO, 100% e 89.302 EUR senza centesimi. La suite completa dopo questo
cambiamento riporta 307 test passati e gli stessi 2 test UI già disallineati.
