> Archivio storico TRON/Nile: procedure e risultati conservati nella loro forma originale. L’applicazione usa ancora questa implementazione legacy. Il requisito attivo è Ethereum L1 mainnet, con prove su Sepolia; questi indirizzi, transazioni e verifiche non attestano un deployment Ethereum.

# Compilazione e distribuzione su TRON Nile

## Build riproducibile

Da `contracts`, con Node.js 20+, Foundry e Linux x64 (anche WSL):

```sh
npm ci --ignore-scripts
npm run setup:tron
npm test
npm run build:tron
npm run validate:upgrades:tron
npm run check:nile
```

`tron-compilers.json` fissa URL, versione e SHA-256 dei binari ufficiali. Il setup verifica gli hash prima di installarli in `.tools`; un binario già presente con hash diverso viene rifiutato. Il build ricontrolla il binario TRON prima di eseguirlo.

Produzione: **solc.tron 0.8.31, commit c2812a3d**, target **Paris**, optimizer abilitato con **200 runs**, `via_ir = false`. Paris evita PUSH0, MCOPY, storage transiente e opcode delle fork successive. Il build controlla anche le istruzioni runtime tramite il source map, escludendo costanti e metadati che non sono codice. Le dipendenze OpenZeppelin 5.7.0 rimangono fissate in `foundry.lock`, senza modifiche ai sorgenti.

I test Foundry usano **solc EVM 0.8.31, commit fd3a2265**, con le stesse impostazioni. La TVM aggiunge istruzioni proprie anche ai controlli non payable: il bytecode TRON non è eseguibile nell'EVM di Foundry. I profili e gli output sono separati: `out` per test EVM, `out-tron` per distribuzione TVM, `out-upgrades-tron` per validazione degli upgrade TVM. La suite EVM verifica la logica; non sostituisce i test su Nile.

## Artefatti

`npm run build:tron` genera in `out-tron/deploy`:

- `TAG.json`: ABI e bytecode di creazione, costruttore `(owner, tagCode)`.
- `Property.json`: costruttore `(name, symbol, propertyTAG, owner, recipient, value)`; valore USD con 6 decimali.
- `LiquidityPool.json`: implementazione, costruttore senza argomenti.
- `TransparentUpgradeableProxy.json`: costruttore `(implementation, adminOwner, data)`.
- `ProxyAdmin.json`: artefatto amministrativo; il proxy crea automaticamente la propria istanza.
- `manifest.json`: compilatore, dimensioni e hash SHA-256 del bytecode di creazione.

I JSON contengono anche lo storage layout. Gli artefatti Foundry originali e gli input completi del compilatore sono in `out-tron` e `out-tron/build-info`: conservarli insieme ai sorgenti per verifica e futuri upgrade. Il bytecode di creazione va passato al deploy senza concatenare manualmente gli argomenti: usare l'encoder ABI dello strumento TRON.

## Sequenza su Nile

Il controllo `check:nile` legge chain ID e parametri pubblici da `https://nile.trongrid.io`, senza firmare o inviare operazioni. Verifica il chain ID **3448148188** e le abilitazioni TVM Constantinople/Istanbul. Stampa costo Energy, massimo fee limit e limite CPU correnti; non stima il costo di una distribuzione.

Prima del deploy servono un account su Nile con TRX di test, un indirizzo del token di quotazione verificato sulla stessa rete e gli owner scelti. Non usare l'indirizzo USDT mainnet su Nile. Se si usa un token simulato, identificarlo esplicitamente come token di test. Gli indirizzi esterni TRON sono Base58Check (`T...`) o esadecimali con prefisso `41`: usare un encoder TRON, non conversioni manuali.

1. Distribuire TAG con l'owner e il codice categoria scelti.
2. Distribuire l'implementazione LiquidityPool.
3. Codificare `initialize(usdt, tag, poolOwner, poolTAG)` e passare il calldata come `data` al costruttore del proxy. Distribuire il proxy con `(implementation, adminOwner, data)`: l'inizializzazione deve essere atomica, non una transazione successiva su un proxy non inizializzato. La creazione del proxy distribuisce anche ProxyAdmin.
4. Dall'owner TAG chiamare `setPool(proxy)`. Questo collegamento è definitivo.
5. Distribuire ogni Property. Dall'owner del pool chiamare `addAllowedProperty(property)` e dall'owner Property chiamare `setPool(proxy)`.
6. Approvare Property al proxy e chiamare `propertyToTAG` per emettere TAG coperti. Approvare quindi il token di quotazione e TAG al proxy per avviare `addLiquidity`.
7. Verificare le receipt di ogni transazione, gli indirizzi, `pool.owner()`, `pool.USDT()`, `pool.TAG()`, gli owner di TAG/Property e ProxyAdmin e i collegamenti dei token. Provare su Nile deposito, riscatto, liquidità, swap e rollback; impostare il fee limit usando stime con gli input reali.

Per costruire la transazione TRON usare [TronWeb createSmartContract](https://tronweb.network/docu/docs/API%20List/transactionBuilder/createSmartContract/) con ABI, bytecode, parametri e fee limit; la firma rimane nel wallet del deployer. In alternativa usare [TronIDE con TronLink](https://developers.tron.network/docs/tron-ide) su Nile, selezionando esattamente compilatore, optimizer e target indicati sopra. Nessun seed o chiave privata va inserito nel backend.

`script/DeployLiquidityPool.s.sol` è conservato per le simulazioni EVM locali e i test. **Non usare `forge script --broadcast` per il deploy TRON.**

## Upgrade e prove precedenti

Per TRON archiviare `out-upgrades-tron/build-info` dopo `npm run validate:upgrades:tron`; per una nuova implementazione usare lo stesso comando con `--contract`, `--reference` e `--reference-dir` descritti nel README. L'owner di ProxyAdmin chiama `upgradeAndCall(proxy, implementation, data)` tramite una transazione TRON, con valore TRX zero se non richiesto dalla migrazione.

ABI, variabili di storage, contabilità, commissioni, decimali e autorizzazioni del progetto non sono stati cambiati per il porting. Il bytecode cambia con il compilatore e le impostazioni: il lavoro è destinato a una nuova distribuzione. Le prove Kontrol archiviate riguardano il precedente build EVM 0.8.37/Prague senza optimizer e **non certificano questo build TVM**. Il profilo `formal` conserva esplicitamente quelle impostazioni EVM; i manifesti delle prove precedenti non sono aggiornati per aggirare i controlli.

Fonti ufficiali: [compilatore TRON 0.8.31](https://github.com/tronprotocol/solidity/releases/tag/tv_0.8.31), [TVM ed EVM](https://developers.tron.network/docs/tvm-vs-evm), [compilazione e deploy TRON](https://developers.tron.network/docs/migrating-eth-contracts-to-tron).


## Deployment locale storico eseguito

[Rapporto del deploy Nile](deployments/nile/README.md): indirizzi, receipt definitive, costi e verifiche TVM. Da `contracts`, `npm run verify:nile` ripete i controlli read-only senza leggere la chiave del deployer.

Il comando `npm run deploy:nile` usa il wallet dedicato in `.deploy/nile-wallet.json` per firmare localmente soltanto transazioni Nile. La chiave non viene inviata al nodo e non viene inserita nel backend. File wallet e journal delle transazioni sono esclusi da Git; il wallet ha permessi `0600` e la directory `0700`.

Il report pubblico è in `deployments/nile/deployment.json`. Il runner salva ID e transazioni prima del broadcast, attende le receipt dal nodo Solidity (conferma definitiva), controlla i risultati TVM e verifica bytecode, owner, slot ERC-1967 e collegamenti. In caso di interruzione usa gli stessi ID e non ridistribuisce contratti già confermati. Fermarsi su una transazione scaduta o fallita richiede verificarne l'esito prima di ricrearla.

Questa esecuzione include TAG, implementazione LiquidityPool, TransparentUpgradeableProxy e ProxyAdmin creato dal proxy, senza Property o liquidità iniziale. Il deployer è anche l'owner iniziale di TAG, pool e ProxyAdmin. Per usare il pool nell'app chiamare l'indirizzo del proxy, non quello dell'implementazione. Prima di emettere TAG serve distribuire e collegare almeno una Property, autorizzarla e depositarne token; gli swap richiedono inoltre riserve USDT e TAG positive.

Non rilanciare questo comando con un wallet o build differente sulla stessa cartella di deployment: il runner rifiuta queste differenze per preservare il journal. Per trasferire l'amministrazione in futuro, trasferire separatamente l'ownership del pool, di ProxyAdmin e di TAG; TAG usa l'accettazione a due passaggi. Il collegamento TAG → proxy è definitivo.


## Property demo su Nile

La prima istanza demo storica è stata distribuita con: nome `Rothbit Demo Property`, simbolo `RDEMO`, valore simulato 100.000 USD (100.000.000.000 unità minime USD), owner e destinatario uguali al deployer Nile. Usa l'artefatto Property dello stesso build TRON, senza modificare il contratto Solidity.

Il runner conserva transazioni e risultati in `deployments/nile/property.json`, confronta il runtime e l'immutable deployedAt, autorizza l'indirizzo attraverso il proxy del pool e collega Property al proxy con `setPool`. Il collegamento è definitivo. Il runner non approva o deposita token Property, non emette TAG e non crea liquidità. Il journal evita un secondo deploy durante una ripresa.

La supply iniziale è di 21.000.000 token, con 6 decimali, interamente nel wallet destinatario. Il valore USD è quello totale simulato della proprietà; non è il prezzo di ciascun token. Il primo budget di mint annuale è disponibile dopo 365 giorni dal deploy, con limite di 21.000 token per periodo. Questi dati seguono il contratto esistente; non è stato creato un immobile reale o modificato il modello economico.


## Nuovi deployment per categoria

I report e gli artefatti in `deployments/nile` descrivono le istanze storiche, con le loro ABI precedenti. Restano conservati e `npm run verify:nile` li verifica usando quelle ABI, inclusa la firma storica dell’initializer. Il rebuild di `out-tron` non modifica questi contratti né i loro artefatti archiviati. Per salvare una nuova verifica senza sostituire il report precedente, impostare `NILE_VERIFICATION_REPORT`, per esempio `/tmp/nile-verification.json`. Le istruzioni di deploy precedenti descrivono l’esecuzione storica; per le nuove istanze usare i parametri categoria indicati sopra.

I runner di deploy richiedono `TAG_CODE` non vuoto e `NILE_DEPLOYMENT_DIR` impostato a una sottocartella dedicata di `deployments/nile`, per esempio `deployments/nile/ita03a-v2`. Senza questa selezione rifiutano l’esecuzione prima di leggere il wallet. Non riutilizzare una cartella per un nuovo deployment: codice, wallet, rete e build devono corrispondere al journal durante una ripresa. Una distribuzione core già verificata va controllata tramite `verify:nile`, senza rilanciarne il deploy.

Per una futura esecuzione autorizzata, dalla cartella `contracts`:

```sh
export TAG_CODE=ITA03A
export NILE_DEPLOYMENT_DIR=deployments/nile/ita03a-v2
npm run deploy:nile
npm run deploy:property:nile
npm run verify:nile
```

Il codice viene registrato in `deployment.json` e nella configurazione di `property.json`; i runner controllano la corrispondenza di TAG, pool e Property. Gli artefatti vengono archiviati nella sottocartella prima del broadcast e non possono essere sostituiti da una build differente. Il simbolo demo `RDEMO` resta indipendente dal codice categoria. La verifica legge sempre gli artefatti della cartella selezionata, mai le ABI del build corrente.

TAG e Property esistenti non acquisiscono le funzioni categoria cambiando i sorgenti. Non aggiornare la pool Nile storica con questa implementazione senza una progettazione separata della migrazione: i vecchi token non espongono l’interfaccia richiesta. Il wallet usa ora la nuova pool `ITA03A`; il supporto contemporaneo a più pool è rinviato.


## Deployment attivo ITA03A

La revisione per categoria è stata distribuita su Nile con una Property da **300.000 USD**. [Report e indirizzi](deployments/nile/ita03a-v2/README.md); le sette transazioni sono confermate e verificate. L’app usa il nuovo proxy; i journal Nile precedenti restano storici e non vengono sovrascritti. Per verificare questa revisione usare `NILE_DEPLOYMENT_DIR=deployments/nile/ita03a-v2 npm run verify:nile`.
