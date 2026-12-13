# Contratti Rothbit

I contratti gestiscono l’emissione delle quote immobiliari, la conversione in TAG, i prestiti garantiti e la governance per immobile. La rete di produzione prevista è Ethereum L1 mainnet, con Sepolia per le prove. Per indirizzi, ABI e collegamenti usare i manifest e gli artefatti del deployment selezionato.

- [Token Property e TAG](#token-property-e-tag)
- [Conversione Property ↔ TAG](#conversione-property--tag)
- [Prestiti TAG e USDT](#prestiti-tag-e-usdt)
- [Commissioni e custodia](#commissioni-e-custodia)
- [Governance dell’immobile](#governance-dellimmobile)
- [Build, test e deploy Sepolia](#build-test-e-deploy-sepolia)
- [Archivio storico](#archivio-storico)

## Token Property e TAG

| Token | Deploy ed emissione | Permessi dopo il deploy |
| --- | --- | --- |
| [`Property`](src/Tokens/Property.sol) | `Property(name, symbol, category, owner, recipient, value)`. Il costruttore emette tutte le 21.000.000 quote a `recipient`. `value` è il valore totale iniziale, positivo, espresso in USD a 6 decimali. | L’owner collega la pool. La pool collegata può aggiornare il valore. Solo la custodia collegata può bruciare la base scaduta. |
| [`TAG`](src/Tokens/TAG.sol) | `TAG(owner, category)`. Il codice categoria è anche il simbolo ERC-20. La supply iniziale è zero. | L’owner collega la pool. Solo la pool collegata può emettere, bruciare e aggiornare il valore totale del TAG. La bruciatura dalla pool agisce sul saldo indicato senza consumare un’allowance. |

Entrambi sono ERC-20 a 6 decimali e si distribuiscono direttamente tramite costruttore. Un token intero corrisponde a `1_000_000` unità minime. L’ownership dei token si trasferisce in due passaggi con `transferOwnership` e `acceptOwnership`.

Il codice categoria è obbligatorio e definitivo. Il confronto distingue maiuscole e minuscole e usa il codice così come fornito. TAG distinti possono avere lo stesso codice, quindi identificare il token e la sua pool dagli indirizzi verificati. L’owner può chiamare `setPool` una volta per token. `TAG.setPool` verifica che la pool punti a quel TAG e abbia la stessa categoria. Per `Property.setPool`, la categoria deve coincidere e la pool deve aver già autorizzato quella Property con `addAllowedProperty`.

L’owner di `ConversionPool` chiama `updatePropertyValue(property, value)` per rivalutare una Property autorizzata. La prima modifica può avvenire dopo 365 giorni dal deploy. Le successive richiedono 365 giorni dall’ultima modifica. Il nuovo valore deve essere positivo e compreso fra la metà del precedente, arrotondata per eccesso, e il suo doppio. La pool aggiorna anche il valore del collaterale registrato per TAG.

### Storico usato da commissioni e DAO

[`TokenFeeHistory`](src/Tokens/TokenFeeHistory.sol) registra le variazioni di saldo, valore totale e supply. `balanceIntegral(wallet, from, to)` restituisce l’integrale del saldo nel tempo. `feeTermsBefore(timestamp)` legge valore e supply registrati strettamente prima del timestamp. `PropertyFees` usa questi dati per le medie delle commissioni. Per il voto, `PropertyDAO` verifica lo storage ERC-20 di Property al blocco della consultazione e somma i depositi attribuiti allo stesso wallet da `PropertyFees` a quel blocco.

## Conversione Property ↔ TAG

[`ConversionPool`](src/ConversionPool.sol) custodisce le quote Property depositate ed emette o brucia TAG della stessa categoria. Gli scambi TAG ↔ USDT avvengono su un mercato esterno. Per le operazioni del wallet il progetto prevede un paymaster che copre il gas in ETH e addebita USDT. Il wallet deve mostrare il preventivo e il limite massimo in USDT prima della firma.

1. Distribuire `TAG`, poi `ConversionPool` tramite `TransparentUpgradeableProxy` con la chiamata `initialize(tag, owner, category)` nel costruttore del proxy. Collegare `TAG` all’indirizzo del proxy con `setPool`.
2. Per ogni immobile, distribuire `Property` con la categoria esatta, autorizzarla sulla pool con `addAllowedProperty` e collegarla allo stesso proxy con `Property.setPool`.
3. Per convertire Property in TAG, approvare il proxy e chiamare `propertyToTAG(property, amount, minTAGAmount)`. Il primo deposito emette un TAG per USD di collaterale. I successivi usano il rapporto corrente tra valore totale e supply TAG.
4. Per riscattare, chiamare `TAGtoProperty(property, amount, minPropertyAmount)`. La pool brucia i TAG del chiamante e rilascia quote dal collaterale registrato per la Property selezionata. L’ultimo riscatto può rilasciare il residuo se quella Property copre l’intero valore da riscattare.

I due versi di conversione arrotondano per difetto e applicano il minimo di output della chiamata. Gli importi e i minimi si esprimono nelle unità minime del relativo token. Il valore di TAG segue il collaterale registrato e le rivalutazioni delle Property.

## Prestiti TAG e USDT

[`LendingPool`](src/Lending/LendingPool.sol) mantiene una riserva per TAG e una per USDT. Ogni deposito assegna quote interne che rappresentano il credito verso la riserva e fungono da garanzia per i prestiti. All’inizializzazione la pool verifica il collegamento tra TAG e `ConversionPool` e legge la categoria. Il prezzo TAG/USD per il rischio proviene dal feed configurato.

### Configurazione della lending pool

Distribuire l’implementazione e creare il `TransparentUpgradeableProxy` con la chiamata `initialize(usdt, tag, owner, tagRisk, usdtRisk, tagPriceFeed, tagPriceMaxAge)`. I due token devono avere indirizzi distinti ed entrambi devono avere 6 decimali. Il TAG deve essere già collegato a una pool che punti allo stesso token e abbia lo stesso codice categoria. Il valore contabile di 1 USDT per 1 USD è una regola del contratto. Su Sepolia usare un token di test verificato con i decimali richiesti.

Il feed TAG/USD deve implementare [`AggregatorV3Interface`](src/Lending/AggregatorV3Interface.sol). `latestRoundData` deve fornire un ID di round positivo, un prezzo positivo e un timestamp di aggiornamento valido, entro `tagPriceMaxAge` secondi. Il feed viene verificato all’inizializzazione e quando l’owner lo cambia con `setTagPriceFeed(feed, maxAge)`. Il [`TagPriceFeed`](src/Lending/TagPriceFeed.sol) del progetto pubblica con 8 decimali e può essere aggiornato dal suo owner tramite `setPrice`.

`tagRisk` e `usdtRisk` sono due strutture `RiskConfig`, nell’ordine dei campi qui sotto. Tutti i campi usano punti base, con `10_000` pari al 100%. L’implementazione attuale li imposta alla creazione del proxy e non espone setter.

| Campo | Effetto |
| --- | --- |
| `ltv` | Quota massima del valore del collaterale che contribuisce al limite di prestito. |
| `threshold` | Quota del valore del collaterale usata per calcolare la soglia di liquidazione. Deve valere `ltv < threshold < 10_000`. |
| `bonus` | Premio sul valore della garanzia liquidata. Deve essere positivo e rispettare `threshold × (10_000 + bonus) < 10_000²`. |
| `closeFactor` | Quota massima liquidabile in una singola operazione per il token di debito selezionato. Deve essere maggiore di zero e al massimo `10_000`. |
| `baseRate` | Tasso annuo di prestito a utilizzo zero. |
| `optimalUsage` | Utilizzo in cui il tasso cambia pendenza. Deve essere maggiore di zero e inferiore a `10_000`. |
| `slope1` | Aumento del tasso annuo da utilizzo zero a `optimalUsage`. |
| `slope2` | Aumento aggiuntivo del tasso da `optimalUsage` al 100% di utilizzo. |

`baseRate`, `slope1` e `slope2` sono limitati singolarmente a `10_000`. L’utilizzo è il rapporto tra debito e somma di debito e liquidità disponibile. Gli interessi aumentano il debito e il credito dei depositanti. Il calcolo usa un anno di 365 giorni e conserva le frazioni inferiori all’unità minima fra aggiornamenti.

### Operazioni su depositi e prestiti

| Chiamata | Effetto |
| --- | --- |
| `lend(asset, amount)` | Deposita TAG o USDT già approvati al proxy. L’importo è in unità minime, le quote ricevute sono interne. |
| `borrow(asset, amount)` | Prende in prestito un asset se ci sono liquidità, garanzia sufficiente entro l’LTV e riserve senza deficit. |
| `repay(asset, amount)` | Rimborsa il debito del chiamante. Il massimo `uint256` indica il rimborso integrale. L’asset da versare va approvato al proxy. |
| `withdraw(asset, amount)` | Ritira fino al valore della posizione e alla liquidità disponibile. Il massimo `uint256` indica il ritiro dell’intera posizione, subordinato alla liquidità e ai controlli sul debito residuo. |

`getReserve` include gli interessi maturati nella proiezione della riserva. `depositBalance` e `debtBalance` restituiscono importi del token in unità minime. `borrowRate` e `supplyRate` sono tassi annui in punti base. `accountData` restituisce capacità di prestito e debito in USD a 6 decimali e un *health factor* scalato a `1e18`.

### Liquidazione e deficit

Una posizione è liquidabile quando l’*health factor* scende sotto `1e18`. Con `liquidate(user, debtAsset, collateralAsset, maxRepay, minCollateralShares)`, il liquidatore approva e paga un importo fino a `maxRepay` in unità minime del token di debito. Il contratto applica il `closeFactor` del token di debito, il `bonus` del collaterale e il limite delle garanzie disponibili. L’operazione trasferisce quote interne di collaterale e richiede almeno `minCollateralShares`.

Il debito residuo privo di garanzie recuperabili diventa deficit della riserva, riducendo il valore delle quote dei depositanti. `closeInsolventPosition` chiude una posizione insolvente per la quale non rimangono liquidazioni eseguibili. Una riserva in deficit rifiuta nuovi depositi e un deficit in una delle due riserve blocca l’aumento del rischio. `coverDeficit` consente di ripristinare volontariamente parte o tutto il deficit a beneficio delle quote ancora in circolazione.

## Commissioni e custodia

[`PropertyFees`](src/PropertyFees.sol) si collega al token `Property` dell'immobile. Collegare prima la Property e il TAG alla loro pool, poi distribuire l'implementazione di `PropertyFees` e un `TransparentUpgradeableProxy`. Passare al costruttore del proxy la chiamata a `initialize(property, usdt, treasury, minimumExtra, owner)` con l'USDT a sei decimali della rete e il minimo aggiuntivo in unità di Property. Il contratto ricava il TAG dalla pool della Property e verifica il collegamento e la corrispondenza esatta del codice categoria.

Distribuire l'implementazione `PropertyDAO` e il suo `TransparentUpgradeableProxy`. Passare al costruttore del proxy DAO il proprietario del suo `ProxyAdmin` e la chiamata codificata a `PropertyDAO.initialize(property, deedHash, deedReference, feesProxy, designationRegistrar)`. Il proprietario della custodia chiama `setDAO` su `feesProxy` passando l'indirizzo del proxy DAO. Per approvazioni ERC-20 e depositi usare `feesProxy`. Per votazioni, firme e mandati usare il proxy DAO. I due proxy hanno ciascuno il proprio `ProxyAdmin`. Verificare su Sepolia con USDT di test.

Il Beneficiario approva `PropertyFees` e chiama `deposit` per versare almeno il 25% della supply corrente più il minimo aggiuntivo. La DAO verifica il deposito all'insediamento. I trasferimenti ERC-20 diretti al contratto restano fuori dalla contabilità della custodia. Per il voto fornire la prova del saldo del wallet al blocco della consultazione, anche se il saldo è zero. La DAO somma la custodia attribuita a quel wallet allo stesso blocco.

La commissione annua è il 6% del valore dell'immobile rimasto dopo aver sottratto il valore dei token del Beneficiario, con un minimo di zero. Per lo sconto contano la Property dell'immobile e il TAG della sua pool, sia nel wallet sia in custodia. Il contratto registra quanto tempo è stato mantenuto ogni saldo e calcola la media dei 30 giorni precedenti. Il primo periodo decorre dall'insediamento e usa la media dei 30 giorni che lo precedono. Il saldo antecedente al deploy del token vale zero. Ogni periodo successivo usa la media del periodo appena concluso e le valutazioni e supply registrate prima della chiusura. La media usata per lo sconto è al massimo la supply di riferimento. Le valutazioni delle commissioni sono limitate all'intervallo contabile `uint128`.

Chiunque può chiamare `refreshTerms`. La tariffa decorre dal confine del periodo, indipendentemente dal momento della chiamata. Le operazioni ordinarie coprono fino a 184 periodi, sufficienti per 15 anni. Per ridurre il gas delle singole transazioni, `refreshTerms` procede in gruppi di 24.

La custodia richiede versioni di Property e TAG che registrano lo storico on-chain. Usare implementazioni di `PropertyDAO` e `PropertyFees` compatibili con la chiusura del mandato nella stessa transazione.

La garanzia usa la Property dell'immobile e il TAG della pool collegata. Il Beneficiario può approvare il TAG e chiamare `depositTAG`. Il debito blocca prima i TAG valorizzati, poi la quota aggiuntiva in Property e infine la quota base. Il mandato risulta sospeso quando i TAG e la quota aggiuntiva in Property hanno esaurito la copertura. `position` mostra il saldo TAG depositato, bloccato e ritirabile. Durante il mandato `withdrawTAG` richiede il saldo integrale. Dopo la cessazione si può ritirare subito la parte libera e, una volta saldato il debito, quella bloccata.

`position` mostra il debito maturato, le due quote e l'importo ritirabile. Il cambio contabile è di 1 USDT per USD. `pay` accetta pagamenti parziali entro il massimo USDT approvato. Il blocco per debito e l'eventuale sospensione si azzerano al saldo integrale. La DAO chiude il mandato nella stessa transazione e la commissione matura al massimo fino alla scadenza effettiva. Il wallet usa `withdraw` per ritirare i Property liberi e, dopo il saldo integrale, quelli bloccati.

`statusAt` restituisce lo stato on-chain durante il mandato, anche se la soglia è stata raggiunta tra due transazioni. L'evento di sospensione può apparire alla prima operazione successiva e contiene il timestamp della soglia. Per un periodo senza mandato, un immobile diverso o una data futura lo stato è `Unknown`.

## Governance dell’immobile

[`AbstractDAO`](src/DAO/AbstractDAO.sol) contiene le regole comuni. [`PropertyDAO`](src/DAO/PropertyDAO.sol) è l’implementazione concreta e integra il deposito in custodia con i requisiti del Beneficiario e con il peso dei voti. Per inizializzare e collegare i proxy di `PropertyDAO` e `PropertyFees`, seguire la procedura nella sezione [Commissioni e custodia](#commissioni-e-custodia). Usare l’indirizzo del proxy DAO per le chiamate, le firme e le integrazioni.

La Property deve essere già collegata alla propria pool. Preparare l’hash Keccak-256 dell’atto completo accettato, un riferimento che consenta di leggerlo e l’indirizzo di servizio Rothbit per la designazione iniziale. Prima di configurare l’emissione, verificare il bytecode e gli slot ERC-20 negli artefatti della Property. La DAO legge i saldi di Property nello slot di mapping 0 e il totale emesso nello slot 2.

### Aggiornamenti

Per aggiornare la DAO, verificare la compatibilità dello storage e provare su Sepolia prima di chiamare `ProxyAdmin.upgradeAndCall`. Il proprietario del `ProxyAdmin` autorizza l'upgrade. Il registrar gestisce la prima designazione. Un upgrade compatibile conserva indirizzo, voti, mandati e collegamento alla custodia.

Quando la versione definitiva sarà verificata, il proprietario può chiamare `renounceOwnership()` sul `ProxyAdmin` della DAO. Con l'implementazione attuale, la rinuncia impedisce definitivamente altri upgrade e la DAO continua a funzionare allo stesso indirizzo. Prima della rinuncia, verificare che la versione definitiva esponga solo il percorso di aggiornamento del proxy. Una DAO già distribuita direttamente richiede una nuova istanza per usare il proxy.

### Mandato e successione

Per DAO V2 distribuire nuove istanze, inclusa una Property con burn e una ConversionPool con `onPropertyBurn`. Le vecchie Property non sono aggiornabili. Dopo `fees.setDAO(dao)` l'owner della Property verifica il proxy di custodia e chiama una sola volta `property.setCustody(fees)`. Usare i [nuovi ABI](abi/dao-v2). Il layout riserva gli slot preesistenti, ma i dati delle consultazioni e le firme V1 non sono migrabili automaticamente.

Il registrar registra la scelta del Proprietario con `registerInitialDesignation(wallet)`. Fino al primo insediamento può modificare la scelta o ritirarla con l'indirizzo zero. Il designato accetta tramite `acceptInitialMandate(designationNumber, deedHash, auth)`. Il deposito richiesto è `baseCollateral() + minimumExtra()`. La base e la soglia di candidatura sono il 25% della supply corrente. Il minimo aggiuntivo scala con il rapporto tra supply corrente e iniziale. Si arrotonda ogni soglia per eccesso all'unità minima.

Ogni mandato dura 15 anni civili dall'insediamento, dal rinnovo o dal trasferimento. Le date conservano l'ora UTC e il 29 febbraio passa al 28 negli anni comuni. Il termine finale è il 90° anniversario di `Property.deployedAt()`. La minuta dell'atto richiede coordinamento separato su decorrenza, irrevocabilità, successione, elezioni e riduzione della supply.

- `renewMandate(maxUSDT, auth)` fa ripartire i 15 anni conservando successore, garanzie e periodi contabili.
- `transferMandate(maxUSDT, deedHash, from, to)` richiede le due autorizzazioni e un destinatario senza arretrati. Trasferisce la base e il minimo aggiuntivo, lascia eccedenze e TAG al cedente e cancella il successore.
- Per entrambe le operazioni, approvare la custodia per il saldo dovuto. Il pagamento avviene nella stessa transazione entro il limite firmato, anche per la quota maturata nel blocco. Se il limite è insufficiente, l'intera operazione fallisce.
- `setSuccessor(wallet, auth)` e `removeSuccessor(auth)` modificano la designazione fino alla scadenza. La sospensione per debito non rende vacante il mandato.
- `acceptSuccession(deedHash, auth)` è disponibile dalla scadenza inclusa fino a `successionDeadline()` escluso, al massimo 90 giorni. Nel frattempo le commissioni si fermano e i depositi restano vincolati. Il successore eredita depositi Property e TAG, debiti, blocchi e sospensione, conservando eventuali proprie posizioni. Le disponibilità personali restano nei wallet.
- `resign(mandateId, auth)` rende subito disponibile l'elezione senza burn. Se manca un successore o scade la finestra, `syncDAO()` addebita al precedente Beneficiario la sola base e la brucia dal saldo della custodia. Il debito residuo rimane sul vecchio account. Alla fine dei 90 anni la destinazione termina senza burn né elezioni.

Il burn riduce definitivamente la supply. La pool aggiunge al valore del TAG la differenza tra i valori delle riserve calcolati con la nuova e la vecchia supply, nella stessa transazione e senza emettere TAG. La LendingPool continua a leggere il feed TAG/USD separato in `LendingAccounting.readTagPrice`.

### Elezioni e prove

`mandateStatus()` ricava lo stato dal tempo, anche senza transazioni. Chiunque può chiamare `syncDAO()`. Dopo le dimissioni la prima chiamata apre la votazione. Dopo il burn serve una nuova chiamata almeno nel blocco successivo. Lo snapshot usa il blocco precedente all'apertura. Dopo un'interruzione del servizio l'intera finestra di voto decorre dall'apertura effettiva.

1. Prima di `closesAt`, chiamare `recordSnapshot(id, header, accountProof, supplyProof)`. L'intestazione RLP deve corrispondere a `getConsultation(id).snapshotHash`. Usare `eth_getProof` al blocco indicato per la Property, con slot supply 2 su 32 byte. La libreria [Snapshot](src/DAO/Snapshot.sol) verifica anche il codice del token.
2. `nominate(id, deedHash, auth)` richiede il saldo minimo tra wallet e custodia. `vote(id, candidate, proof, auth)` conta una sola volta il saldo positivo allo snapshot, sommando la custodia. Per il wallet usare la prova dello slot `keccak256(abi.encode(wallet, uint256(0)))`, anche in caso di assenza. Pool e custodia non votano. Le riserve della pool contano nel denominatore e possono rendere il quorum irraggiungibile.
3. Allo scadere dei 10 giorni, `recordOutcome(id)` o `syncDAO()` applica il quorum del 50%, risolve le parità a favore dell'ultimo voto tra i primi e ricontrolla saldo e deposito. Senza prova, candidati, quorum o vincitore idoneo, la prossima apertura è possibile da `closesAt + 30 days`. Nessuna votazione durante il mandato o la successione.

### Autorizzazioni

Per agire direttamente usare `(msg.sender, 0, "0x")`. Per inoltrare una firma EOA o ERC-1271, usare EIP-712 con nome `PropertyDAO`, versione `2`, chain ID e indirizzo del proxy DAO. Firmare `Authorization(address wallet,uint8 action,uint256 referenceId,bytes32 dataHash,uint256 nonce,uint256 deadline)`. Leggere `nonces(wallet)` prima della firma. Anche le operazioni dirette consumano un nonce. Le scadenze sono timestamp Unix inclusivi.

| Azione | referenceId | dataHash |
| --- | --- | --- |
| 0 Nominate | consultazione | deedHash |
| 1 Vote | consultazione | indirizzo candidato su 32 byte |
| 2 Resign | mandato | zero |
| 3 AcceptInitialMandate | designazione | deedHash |
| 4 Renew | mandato | maxUSDT su 32 byte |
| 5 Transfer e 6 AcceptTransfer | mandato | `keccak256(abi.encode(from.wallet, to.wallet, deedHash, maxUSDT))` |
| 7 SetSuccessor | mandato | indirizzo successore su 32 byte |
| 8 RemoveSuccessor | mandato | zero |
| 9 AcceptSuccession | mandato scaduto | deedHash |

### Prova e automazione Sepolia

Dopo `forge build`, usare Node con ethers 6.17.0 del progetto, RPC Sepolia in `ETHEREUM_RPC_URL` e l'account di test configurato in `.deploy/sepolia`. Lo script di integrazione usa un ERC-20 di prova a sei decimali con mint libero, un atto simulato e un minimo iniziale di 1.000.000 Property come nei test. Il medesimo account di prova ricopre i ruoli amministrativi, di tesoreria e di primo Beneficiario. Nessun valore reale o compatibilità paymaster è implicito.

```bash
npm run deploy:dao:sepolia
npm run deploy:dao:sepolia -- --broadcast
npm run sync:dao
npm run sync:dao -- --broadcast
```

Il primo runner crea e collega i proxy, prova l'insediamento e le dimissioni e apre la prima elezione. Riprende dal registro locale `.deploy/sepolia/dao-v2.json` verificando le ricevute. Il secondo esegue un ciclo per invocazione sul [manifest di prova](deployments/ethereum/sepolia/ITA03A-dao-v2/manifest.json) o sul proxy indicato in `DAO_ADDRESS`. Senza `--broadcast` simula le operazioni disponibili. Per il servizio periodico eseguire il secondo comando di sincronizzazione ogni pochi minuti senza sovrapposizioni. Riprovare se il nodo è in ritardo o usare un RPC con prove storiche. Dopo un burn attendere il blocco successivo. Il runner registra la prova e finalizza le elezioni scadute. Qualunque wallet può eseguire le stesse operazioni pubbliche. Il runner non sceglie i candidati.

Per la sincronizzazione si può usare un firmatario separato con `DAO_SIGNER_DIR`. La directory contiene `account.json` con `address`, `chainId` e nome del file `keystore`, il keystore cifrato e il file locale `password`. Tenerli fuori dal repository. In caso di revert confermato nel deploy, verificare la causa e riprendere con `RETRY_REVERTED` impostato all'hash della singola transazione. Il registro conserva il tentativo precedente.

- `npm run verify:dao:sepolia` confronta ricevute, implementazioni dei proxy, bytecode e prova della prima elezione con il [rapporto Sepolia](deployments/ethereum/sepolia/ITA03A-dao-v2/verification.json). Per generare il primo rapporto indicare l'hash di registrazione in `SNAPSHOT_TX` e aggiungere `-- --write`.
- `npm run check:dao:fork` richiede un RPC con accesso allo stato storico. Sul fork locale al blocco della registrazione usa la prova reale del saldo del votante, simula candidatura e voto, avanza alla chiusura e poi alla scadenza del mandato. Nessuna trasmissione sulla rete.
- `npm run abi:dao` rigenera gli ABI dalla build corrente. `npm run check:dao` controlla ABI, slot rilevanti e dimensioni.

## Build, test e deploy Sepolia

### Build e test locali

Dalla cartella `contracts`, usare Foundry e il compilatore Solidity 0.8.31 previsto da [`foundry.toml`](foundry.toml), con target EVM Cancun. `npm run setup:evm` prepara il compilatore configurato dal progetto.

```bash
forge build
npm run check:dao
forge test --summary
npm run validate:upgrades
```

Per verifiche mirate usare `forge test --match-contract LendingTest` per prestiti, interessi e liquidazioni, oppure `forge test --match-contract '^(TokensTest|PropertyCategoryTest|PropertyAnnualValueTest)$'` per token, categoria e rivalutazioni. Il validatore OpenZeppelin verifica che `ConversionPool`, `PropertyDAO` e `PropertyFees` siano adatti ai proxy. Per una nuova implementazione da installare su un proxy, passare `--contract`, `--reference` e `--reference-dir` al [validatore del repository](scripts/validate-upgrades.mjs) e usare come riferimento la build effettivamente distribuita.

### Verifica formale

Il profilo Foundry `formal` seleziona `test/formal/**` e usa lo stesso compilatore Solidity 0.8.31, target Cancun e ottimizzatore del build ordinario. La configurazione Kontrol usa Cancun. Il database della campagna corrente e il suo manifesto sono in `out-kontrol/`. Rapporti, manifesti e database delle campagne precedenti si riferiscono ai bytecode originali.

```sh
FOUNDRY_PROFILE=formal forge test --fuzz-runs 256 --summary
scripts/formal.sh smoke
scripts/formal.sh build
scripts/formal.sh prove PoolFormal.test_conversionDeposit
scripts/formal.sh list
```

Foundry esegue le specifiche come test. Il comando `smoke` valida i controlli positivo e negativo del prover. Dopo il build, `prove` tenta una dimostrazione simbolica sul bytecode registrato da Kontrol.

Le specifiche esercitano `ConversionPool` tramite il proxy e verificano depositi, riscatti, arrotondamenti, valore del collaterale registrato, rollback e autorizzazioni. Le verifiche di `Property` e `TAG` coprono inoltre supply, trasferimenti e permessi. I casi partono dal deploy e verificano operazioni o sequenze finite con le precondizioni espresse nei test.

Per verificare lo storico di saldi, valori e supply, eseguire `scripts/check-history-math.sh` e, dopo lo smoke test, `scripts/formal-history.sh`. La [guida alle prove dello storico](verification/HISTORY.md) descrive le 40 proprietà Kontrol, le prove per induzione in Z3, le verifiche modulari del bytecode di `TAG`, `Property` e `PropertyFees` e le sequenze casuali di 512 operazioni con controllo della custodia.

La suite aggiuntiva [ConversionSafetyFormal](test/formal/ConversionSafety.t.sol) distingue il titolare iniziale dal secondo utente e verifica anche cicli tra due immobili, donazioni, rivalutazioni e conservazione dei saldi dopo un upgrade. Per riprodurre le verifiche dopo lo smoke test, eseguire dalla cartella `contracts` i comandi seguenti.

```sh
scripts/check-conversion-math.sh
scripts/formal-conversion.sh
```

Il primo comando controlla con Z3 il [modello aritmetico](verification/lemmas/conversion.smt2). Il secondo compila ed esegue le sole prove Kontrol aggiuntive in una copia isolata. La [guida alle prove di conversione](verification/CONVERSION.md) descrive i limiti delle dimostrazioni e come riprenderle.

Le specifiche di lending verificano i flussi TAG e USDT attraverso il proxy di `LendingPool`, usando token di test e un oracolo locale. Coprono contabilità delle riserve, limiti di rischio, interessi e arrotondamenti, liquidazioni, deficit, controlli dell'oracolo e rollback. Le proprietà isolate di `LendingAccounting` partono da riserve esplicitamente definite nei test.

```sh
FOUNDRY_PROFILE=formal forge test --match-contract 'Lending.*Formal' --fuzz-runs 4096 --summary
scripts/formal.sh prove 'Lending.*Formal.test'
```

Le specifiche sul ciclo del prestito distinguono TAG con garanzia USDT e USDT con garanzia TAG. Per ogni direzione, l'apertura varia l'importo fino al limite LTV. Le due verifiche di rimborso partono da un prestito di 400 token già aperto nello stesso blocco. Una varia il rimborso parziale e controlla il debito residuo. L'altra verifica che il saldo completo azzeri il debito e restituisca tutta la garanzia. Il test Foundry del ciclo completo varia insieme l'importo del prestito e quello del rimborso.

```sh
forge test --match-test testFuzzBorrowAndRepayBothAssets --fuzz-runs 4096
scripts/formal.sh prove 'Lending.+RepaymentFormal.test_fullRepaymentReleasesCollateral' --workers 2
scripts/formal-lending.sh repayment
```

Per i due rimborsi parziali, `repayment` verifica con Z3 le identità aritmetiche in `verification/lemmas/lending.smt2` e ricompila Kontrol con `lending.k` in una cartella isolata. A parità di debito e quote residue positive, i lemmi semplificano il resto e il quoziente della divisione esatta. La campagna limita i tentativi SMT con `--smt-timeout 1200 --smt-retry-limit 1` e conserva i controlli di overflow del bytecode.

Il comando stampa il percorso della campagna in `verification/runs/`. Consultare `list.log` e `results.csv` in quella cartella. Per riprendere le prove sugli stessi sorgenti usare `scripts/formal-lending.sh resume verification/runs/arithmetic-XXXXXXXX` sostituendo il percorso con quello stampato.

### Deploy Sepolia

`ConversionPool`, `LendingPool`, `PropertyDAO` e `PropertyFees` usano `TransparentUpgradeableProxy`. Passare al costruttore l’indirizzo dell’implementazione, il proprietario iniziale del `ProxyAdmin` e i dati codificati per `initialize`. Il proprietario del `ProxyAdmin` autorizza gli upgrade. I permessi operativi, come `addAllowedProperty`, `setTagPriceFeed` o la designazione del primo Beneficiario, seguono i ruoli configurati nell’implementazione. Usare l’indirizzo del proxy per le integrazioni.

Gli script Ethereum del repository sono configurati per Sepolia e per il caso ITA03A. Gli script leggono `ETHEREUM_RPC_URL` ed `ETHEREUM_CHAIN_ID=11155111` da `.env.ethereum` nella directory superiore a `contracts` e i dati del signer amministrativo da `.deploy/sepolia/`. Eseguire `forge build`, poi `node scripts/simulate-sepolia-category.mjs`. Dopo una simulazione riuscita, `node scripts/deploy-sepolia-category.mjs --broadcast` usa il signer Sepolia configurato e registra proxy, ricevute, hash e collegamenti in `deployments/ethereum/sepolia/ITA03A-conversion-v1`. Il percorso Property usa `node scripts/deploy-property-sepolia.mjs` per il preflight e `--broadcast` per la pubblicazione. Conservare il manifest del deploy originale ITA03A come storico.

Consultare i [manifest Sepolia](deployments/ethereum/sepolia) per il deployment da usare. I runner documentati coprono TAG, ConversionPool, Property, PropertyDAO e PropertyFees. Per LendingPool le sezioni sopra descrivono l’inizializzazione del proxy e la configurazione da verificare su Sepolia.

## Archivio storico

Il codice della pool storica Ethereum è in [`verification/legacy`](verification/legacy) e le procedure di verifica sono in [`verification`](verification). Gli artefatti e le prove EVM storiche si riferiscono alle build e agli hash indicati nei relativi report. Per le integrazioni usare indirizzi Ethereum da deployment verificati.
