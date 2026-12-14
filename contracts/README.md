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
| [`Property`](src/Tokens/Property.sol) | `Property(name, symbol, category, owner, recipient, value)`. Il costruttore emette tutte le 21.000.000 quote a `recipient`. `value` è il valore totale iniziale, positivo, espresso in USD a 6 decimali. | L’owner collega la pool. La pool collegata può aggiornare il valore. Alla scadenza senza successione la custodia può bruciare il saldo libero dell’ex Beneficiario registrato dalla Governance. |
| [`TAG`](src/Tokens/TAG.sol) | `TAG(owner, category)`. Il codice categoria è anche il simbolo ERC-20. La supply iniziale è zero. | L’owner collega la pool. Solo la pool collegata può emettere, bruciare e aggiornare il valore totale del TAG. La bruciatura dalla pool agisce sul saldo indicato senza consumare un’allowance. |

Entrambi sono ERC-20 a 6 decimali e si distribuiscono direttamente tramite costruttore. Un token intero corrisponde a `1_000_000` unità minime. L’ownership dei token si trasferisce in due passaggi con `transferOwnership` e `acceptOwnership`.

Il codice categoria è obbligatorio e definitivo. Il confronto distingue maiuscole e minuscole e usa il codice così come fornito. TAG distinti possono avere lo stesso codice, quindi identificare il token e la sua pool dagli indirizzi verificati. L’owner può chiamare `setPool` una volta per token. `TAG.setPool` verifica che la pool punti a quel TAG e abbia la stessa categoria. Per `Property.setPool`, la categoria deve coincidere e la pool deve aver già autorizzato quella Property con `addAllowedProperty`.

L’owner di `ConversionPool` chiama `updatePropertyValue(property, value)` per rivalutare una Property autorizzata. La prima modifica può avvenire dopo 365 giorni dal deploy. Le successive richiedono 365 giorni dall’ultima modifica. Il nuovo valore deve essere positivo e compreso fra la metà del precedente, arrotondata per eccesso, e il suo doppio. La pool aggiorna anche il valore del collaterale registrato per TAG.

### Storico per il calcolo delle commissioni

[`TokenFeeHistory`](src/Tokens/TokenFeeHistory.sol) salva solo i checkpoint di saldo, valore totale e supply. `PropertyFees` legge `feeTermsAt(wallet, timestamp)` per conoscere le condizioni valide dal secondo indicato fino alla prossima variazione. Più movimenti nello stesso secondo lasciano valido solo l’ultimo dato. Il lending registra la liquidità per quota e le quote di ciascun depositante. `feeBalanceAt` restituisce il saldo liquido al secondo richiesto e il prossimo checkpoint rilevante. Ogni checkpoint occupa due slot, uno per il timestamp e uno per la liquidità per quota o per le quote del depositante.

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

[`PropertyFees`](src/PropertyFees.sol) si collega al token `Property` dell'immobile. Collegare prima la Property e il TAG alla loro pool, poi distribuire l'implementazione di `PropertyFees` e un `TransparentUpgradeableProxy`. Passare al costruttore del proxy la chiamata a `initialize(property, usdt, treasury, owner)` con l'USDT a sei decimali della rete. Il contratto ricava il TAG dalla pool della Property e verifica il collegamento e la corrispondenza esatta del codice categoria.

Distribuire l'implementazione `Governance` e il suo `TransparentUpgradeableProxy`. Passare al costruttore del proxy Governance il proprietario del suo `ProxyAdmin` e la chiamata codificata a `Governance.initialize(property, deedHash, deedReference, feesProxy, designationRegistrar)`. Il proprietario della custodia chiama `setGovernance` su `feesProxy` passando l'indirizzo del proxy Governance. Per approvazioni ERC-20 e depositi usare `feesProxy`. Per firme e mandati usare il proxy Governance. I due proxy hanno ciascuno il proprio `ProxyAdmin`. Verificare su Sepolia con USDT di test.

### Registro dei beneficiari e collegamento del lending

1. Distribuire un solo [`BeneficiaryRegistry`](src/BeneficiaryRegistry.sol) per la piattaforma sulla rete selezionata. Il proprietario di ogni `ConversionPool` chiama una volta `setBeneficiaryRegistry(registry)` con lo stesso indirizzo verificato. Registri indipendenti non condividono il vincolo.
2. Dopo `fees.setGovernance(governance)` collegare `property.setCustody(fees)`. Il proprietario del registro verifica la Property e chiama `registry.register(property)`. La registrazione collega automaticamente la custodia. Senza registrazione non si può avviare un mandato.
3. Per abilitare lo sconto sul lending, il proprietario del registro verifica il proxy e chiama una volta `registry.linkLending(tag, lendingPool)` per ogni TAG. Il contratto verifica il token e inizializza lo storico della liquidità. Il collegamento è definitivo. La lettura dello storico deve restare disponibile anche dopo eventuali upgrade della LendingPool. La fixture Sepolia della Governance crea un registro isolato di test e non distribuisce il lending.

Un indirizzo può avere un solo mandato attivo, anche durante la tolleranza e la liquidabilità, per codice categoria. Il confronto usa `keccak256(bytes(codice))`, anche tra pool e TAG distinti. La designazione non prenota l'indirizzo. Il controllo avviene all'insediamento, al subentro, al trasferimento e alla successione. Il rinnovo estende il vincolo. Dimissioni, trasferimento e scadenza liberano l'indirizzo precedente. La scadenza è efficace anche durante l'attesa del successore. Per consultare il vincolo usare `registry.activeCustody(hashCodice, wallet)`. Il registro associa indirizzi pubblici e custodie senza raccogliere identità o collegare wallet diversi.

Prima di migrare verificare tutte le dipendenze. I token Property e TAG sono distribuiti direttamente. Le versioni prive di `feeTermsAt` richiedono nuovi contratti e un piano di migrazione delle posizioni. Il solo aggiornamento dei proxy lascerebbe la custodia senza lo storico necessario. Servono anche un registro e un lending compatibili con `feeBalanceAt`. Non applicare la nuova tariffa retroattivamente a intervalli già maturati con il vecchio modello. Prima di attivare i mandati verificare che non siano in conflitto e che tutte le Property usino il registro comune.

### Calcolo delle commissioni

Solo l’owner di `PropertyFees` può chiamare `setTreasury(nuovoIndirizzo)` sul proxy. Il contratto rifiuta l’indirizzo zero e quello del proxy stesso. L’evento `TreasuryChanged` registra il destinatario precedente e quello nuovo. La nuova tesoreria riceve tutti i pagamenti successivi, anche per debiti già maturati. Gli USDT già versati restano alla tesoreria precedente.

Il Beneficiario approva `PropertyFees` e chiama `deposit` per versare il 10% della supply corrente, arrotondato per eccesso all'unità minima di Property. Il deposito può essere frazionato fino a questa soglia. Durante il mandato sono esclusi ulteriori depositi e ritiri. Se al subentro il destinatario ha depositi propri o la supply è diminuita, la custodia restituisce al wallet ogni eccedenza rispetto al 10%. La Governance verifica il deposito all'insediamento. I trasferimenti ERC-20 diretti al contratto restano fuori dalla contabilità della custodia.

La commissione matura al secondo dall'insediamento alla chiusura del mandato. Il tasso è il 6% annuo sulla parte del valore dell'immobile rimasta scoperta, con un anno di 365 giorni. Si sottrae il valore dei Property dell'immobile detenuti nel wallet e in custodia e dei TAG collegati detenuti nel wallet, oltre alla liquidità attribuita dal lending. Le valutazioni sono limitate a `uint128.max`. Il minimo di zero si applica separatamente a ogni intervallo. Un saldo in eccesso non genera crediti per il futuro.

Ogni variazione di saldo, valore, supply o liquidità rilevante divide il calcolo in due tratti. Se il Beneficiario riceve TAG il giorno 10 e li cede il giorno 12, lo sconto vale per il tempo compreso fra le due operazioni. Nessun saldo precedente al mandato entra nel calcolo. Una rivalutazione cambia la tariffa e la copertura da quell'istante, conservando il debito maturato.

Dal collegamento del lending, `feeBalanceAt` attribuisce al depositante `quote utente × cash TAG / quote totali`, con risultato zero senza quote. [`LendingFeeHistory`](src/Lending/LendingPool.sol) registra la liquidità per quota con precisione `1e24` e arrotonda per difetto anche la quota individuale in unità minime. La liquidità riconosciuta si ferma a `uint128.max` unità minime. Le quote della pool, le donazioni dirette e gli interessi ancora da incassare non generano sconti aggiuntivi.

Con 1.000 TAG depositati e 400 prestati rimangono al massimo 600 TAG da attribuire ai depositanti. I 400 trasferiti contano dove sono detenuti. Il debito non viene sottratto una seconda volta. Il lending non copre gli arretrati e non cambia i requisiti di deposito.

Il costo dipende dal numero di variazioni da ricostruire. Anche più anni senza variazioni richiedono un solo intervallo. Le operazioni che aggiornano il debito del mandato contabilizzano fino a 64 intervalli per transazione. Depositi, ritiri e pagamenti di altri wallet sono indipendenti da questo aggiornamento. Se il limite viene superato, chiunque può chiamare `refreshTerms()` più volte. Ogni chiamata salva i progressi e restituisce `true` quando raggiunge il presente o la scadenza. Con uno storico molto attivo conviene avanzare prima di leggere `position` o `mandateStatus`, che ricostruiscono tutte le variazioni mancanti in una sola lettura. Non esiste una scadenza mensile.

### Garanzia e liquidazione del mandato

La garanzia comprende solo i Property depositati. I TAG danno diritto allo sconto sulle commissioni. `position(wallet)` mostra il debito maturato, i Property vincolati e quelli ritirabili. Durante il mandato mostra anche il prezzo di subentro `collateralUSDT`, la copertura residua `remainingUSDT` e la prima data di liquidazione `liquidatableAt` (zero finché la garanzia copre il debito). Il cambio contabile è di 1 USDT per USD. Gli importi USDT hanno sei decimali e sono arrotondati per eccesso singolarmente. La soglia usa la precisione interna del debito.

1. In `Active`, il Beneficiario può pagare anche solo una parte del debito con `pay(maxUSDT)`. La copertura residua aumenta dell'importo pagato.
2. Quando il debito raggiunge il valore corrente del deposito, anche per svalutazione, parte `GracePeriod`. Il Beneficiario ha 30 giorni di tolleranza. Le commissioni continuano a maturare. Da quel momento, durante il mandato, solo il saldo integrale chiude la procedura e consente di dimettersi. Un successivo aumento del valore può aumentare il prezzo di subentro senza cancellare la scadenza.
3. Dal primo secondo successivo ai 30 giorni lo stato è `Liquidatable`. Fino alla scadenza del mandato, il primo tra saldo integrale e subentro completato determina l'esito. In assenza di subentro restano valide le normali regole di scadenza e successione.

Per acquisire il mandato, un altro wallet idoneo senza arretrati presso questa custodia approva `PropertyFees` per gli USDT e chiama `Governance.liquidateMandate(mandateId, maxUSDT, deedHash, auth)`. Il prezzo è il valore corrente dell'intero deposito. Se supera il massimo autorizzato, la transazione fallisce. La tesoreria incassa gli USDT e la custodia riassegna i Property senza burn. L'eventuale debito eccedente resta al precedente Beneficiario. Il nuovo mandatario parte con debito zero, senza successore e con una durata di cinque anni civili entro il termine della destinazione. Gli eventi `CollateralReassigned`, `MandateEnded` e `MandateStarted` documentano il passaggio.

Per lo stato corrente leggere `Governance.mandateStatus()`. Per lo storico usare gli eventi di mandato insieme agli eventi della custodia. `GraceStarted` registra la decorrenza effettiva e la scadenza alla prima contabilizzazione utile, anche se la soglia è stata superata giorni prima. `GraceInherited` indica la scadenza ereditata dal successore. La liquidabilità decorre dalla scadenza indicata se il mandato è ancora in corso e non è intervenuto un saldo integrale (`Resumed`). Il passaggio del tempo da solo non emette eventi. Lo storico dei saldi e delle valutazioni resta disponibile per il calcolo delle commissioni.

## Governance dell’immobile

[`Governance`](src/Governance.sol) gestisce mandati e successioni. [`PropertyFees`](src/PropertyFees.sol) verifica deposito e debiti all’avvio del mandato. Per inizializzare e collegare i proxy di `Governance` e `PropertyFees`, seguire la procedura nella sezione [Commissioni e custodia](#commissioni-e-custodia). Usare l’indirizzo del proxy Governance per le chiamate, le firme e le integrazioni.

La Property deve essere già collegata alla propria pool. Preparare l’hash Keccak-256 dell’atto completo accettato, un riferimento che consenta di leggerlo e l’indirizzo di servizio Rothbit per la designazione iniziale. Prima di configurare l’emissione, verificare il bytecode e gli slot ERC-20 negli artefatti della Property. Per conoscere il deposito richiesto leggere `fees.collateral()`.

### Aggiornamenti

Per aggiornare la Governance, verificare la compatibilità dello storage e provare su Sepolia prima di chiamare `ProxyAdmin.upgradeAndCall`. Il proprietario del `ProxyAdmin` autorizza l'upgrade. Il registrar gestisce la prima designazione. Un upgrade compatibile conserva indirizzo, mandati e collegamento alla custodia.

Quando la versione definitiva sarà verificata, il proprietario può chiamare `renounceOwnership()` sul `ProxyAdmin` della Governance. Con l'implementazione attuale, la rinuncia impedisce definitivamente altri upgrade e la Governance continua a funzionare allo stesso indirizzo. Prima della rinuncia, verificare che la versione definitiva esponga solo il percorso di aggiornamento del proxy. Una Governance già distribuita direttamente richiede una nuova istanza per usare il proxy.

### Mandato e successione

Il layout di Governance e PropertyFees è cambiato anche rispetto alla prima versione con garanzia fissa. Non aggiornare direttamente i proxy precedenti. Le integrazioni devono leggere `collateral()` e i campi `available` e `locked` di `position`. Solo `withdrawable` indica la quantità ritirabile. Per Governance V3 distribuire nuove istanze, inclusa una Property con burn e una ConversionPool con `onPropertyBurn`. Le vecchie Property non sono aggiornabili. Dopo `fees.setGovernance(governance)` l'owner della Property verifica il proxy di custodia e chiama una sola volta `property.setCustody(fees)`. Usare gli [ABI V3](abi/governance-v3). Gli [ABI V2](abi/dao-v2) e il [manifest Sepolia V2](deployments/ethereum/sepolia/ITA03A-dao-v2/manifest.json) restano associati al deployment precedente. V3 separa le firme con un nuovo dominio.

**Distribuire nuovi proxy per Governance, PropertyFees e LendingPool.** Il layout V3 elimina i campi della DAO V2 e riduce da tre a due gli slot dei checkpoint del lending. Un aggiornamento diretto di proxy con il vecchio layout leggerebbe i dati nelle posizioni sbagliate. Le posizioni e i mandati precedenti richiedono una migrazione separata. Per i futuri aggiornamenti conservare come riferimento la build distribuita e verificare il layout con il validatore OpenZeppelin.

Il registrar registra la scelta del Proprietario con `registerInitialDesignation(wallet)`. Fino al primo insediamento può modificare la scelta o ritirarla con l'indirizzo zero. Il designato accetta tramite `acceptInitialMandate(designationNumber, deedHash, auth)`. Il deposito richiesto è `collateral()`.

Ogni mandato dura 5 anni civili dall'insediamento, dal trasferimento o dall'ultimo rinnovo automatico o manuale. Le date conservano l'ora UTC e il 29 febbraio passa al 28 negli anni comuni. Il termine finale è il 90° anniversario di `Property.deployedAt()`. La minuta dell'atto richiede coordinamento separato su decorrenza, irrevocabilità, successione, subentro e riduzione della supply.

- Ogni pagamento positivo riuscito tramite `PropertyFees.pay(maxUSDT)` del Beneficiario in carica rinnova il mandato per cinque anni dalla data del pagamento. Anche 0,000001 USDT bastano in `Active` se esiste un debito. Il debito residuo continua a maturare secondo le stesse regole. In `GracePeriod` e `Liquidatable` serve il saldo integrale.
- Nella stessa transazione la custodia aggiorna il registro e la Governance emette `MandateRenewed`, conserva il successore e aggiorna la data dell'eventuale burn. Il rinnovo non anticipa mai la scadenza, anche tra il 28 e il 29 febbraio. Resta valido il limite di 90 anni.
- I pagamenti di ex Beneficiari e quelli effettuati dalla scadenza inclusa non rinnovano il mandato. Un pagamento fallito lascia invariata la scadenza. La funzione `renewAfterPayment` è riservata alla custodia.
- `renewMandate(maxUSDT, auth)` consente il rinnovo manuale anche con debito zero, per esempio se gli sconti azzerano le commissioni. Se esiste debito, richiede il saldo integrale.
- `transferMandate(maxUSDT, deedHash, from, to)` richiede le due autorizzazioni e un destinatario senza arretrati. Trasferisce la garanzia e cancella il successore.
- Per il rinnovo manuale e il trasferimento, approvare la custodia per il saldo dovuto. Il pagamento avviene nella stessa transazione entro il limite firmato, anche per la quota maturata nel blocco. Se il limite è insufficiente, l'intera operazione fallisce.
- `setSuccessor(wallet, auth)` designa o sostituisce il successore fino alla scadenza. Per cancellarlo usare `setSuccessor(address(0), auth)`. Il mandato rimane occupato anche quando è liquidabile.
- `acceptSuccession(deedHash, auth)` è disponibile dalla scadenza inclusa fino a `successionDeadline()` escluso, al massimo 90 giorni. Nel frattempo le commissioni si fermano e i depositi restano vincolati. Il successore deve essere senza arretrati propri presso questa custodia. Eredita la garanzia, il debito e la data di liquidabilità del mandato precedente. Le disponibilità personali restano nei wallet.
- `resign(mandateId, auth)` cancella il successore e libera subito il mandato senza burn se la procedura di liquidazione non è in corso.

### Scadenza senza successione

**L’ex Beneficiario perde tutti i Property di questo immobile presenti nel suo wallet alla scadenza prevista, anche se ha pagato tutte le commissioni e dispone ancora delle chiavi.** Il burn è irreversibile e non richiede un’approvazione ERC-20. La garanzia depositata, i TAG, le altre Property e i saldi di altri indirizzi restano esclusi.

Senza successore, la scadenza coincide con la fine del mandato. Se il Beneficiario ha designato un successore, si attende la fine della finestra di accettazione. Un’accettazione valida sostituisce la scadenza precedente. Rinnovo, trasferimento, liquidazione e dimissioni aggiornano o cancellano il termine. Alla fine della destinazione di 90 anni non si genera un nuovo burn. Rimangono dovuti i burn già maturati prima di quel termine.

`Property.expiringWallet()` e `burnAt()` identificano il wallet e il termine. Da quel momento, fino alla sincronizzazione, i trasferimenti che ne modificano il saldo falliscono con `Sync expired mandate`. Il tempo da solo non esegue transazioni su Ethereum. Chiunque può chiamare `syncGovernance()` per eseguire il burn una volta sola. L’evento `ExpiredBalanceBurned` indica saldo eliminato e supply residua. Il registro libera il wallet alla scadenza del mandato e le commissioni si fermano. La custodia conserva il deposito in attesa del pagamento.

Per subentrare, un altro wallet idoneo senza arretrati deve seguire questi passaggi.

1. Leggere `fees.takeoverQuote()`. La funzione considera anche il burn già dovuto e restituisce prezzo in USDT, garanzia trattenuta ed eccedenza in Property. Verificare la disponibilità tramite `mandateStatus()`.
2. Approvare `PropertyFees` per gli USDT e chiamare `claimExpiredMandate(mandateId, maxUSDT, deedHash, auth)`. La chiamata esegue anche la sincronizzazione se necessaria. Se fallisce, annulla tutte le modifiche della stessa transazione.
3. La treasury riceve il valore corrente dell’intero deposito precedente, calcolato sulla supply dopo il burn e arrotondato per eccesso all’unità minima di USDT. La custodia trattiene il 10% della supply ridotta, arrotondato per eccesso. Il nuovo Beneficiario riceve nel wallet tutta l’eccedenza e recupera anche eventuali depositi propri già effettuati. `CollateralRebalanced` indica quota trattenuta ed eccedenza del deposito acquistato. L’eventuale debito oltre il prezzo resta all’ex Beneficiario.

Con 21.000.000 Property iniziali e 6.300.000 bruciati, la supply scende a 14.700.000. Dei 2.100.000 Property acquistati, 1.470.000 restano in custodia e 630.000 vanno al wallet. Se l’immobile vale 21.000.000 USD, il pagamento totale è di 3.000.000 USDT.

Il burn riduce definitivamente la supply. La pool aggiunge al valore del TAG la differenza tra i valori delle riserve calcolati con la nuova e la vecchia supply, nella stessa transazione e senza emettere TAG. La LendingPool continua a leggere il feed TAG/USD separato in `LendingAccounting.readTagPrice`.

### Subentro al primo richiedente idoneo

Dopo le dimissioni, il primo portafoglio idoneo che esegue con successo `claimMandate(deedHash, auth)` assume il mandato. Conta l'ordine di esecuzione delle transazioni, anche nello stesso blocco. Un deposito anticipato non dà priorità.

Il richiedente deve accettare l'atto, avere già depositato almeno `collateral()` presso `PropertyFees` e avere debito zero. Valgono gli stessi requisiti della prima nomina. Anche il precedente Beneficiario può subentrare se li soddisfa. Non occorre l'autorizzazione del registrar. L'evento `MandateStarted` identifica il nuovo Beneficiario e la scadenza.

| Stato di `mandateStatus()` | Disponibilità |
| --- | --- |
| 0 InitialDesignation | Il primo incarico rimane riservato al designato. |
| 1 Active, 2 GracePeriod | Il Beneficiario conserva il mandato. |
| 3 AwaitingSuccession | Solo il successore può subentrare con `acceptSuccession`. |
| 4 Expired | Usare `syncGovernance` o procedere direttamente con `claimExpiredMandate`. |
| 5 Vacant | Dopo le dimissioni, usare `claimMandate` con deposito proprio. |
| 6 Terminated | La destinazione è conclusa. |
| 7 Liquidatable | Un altro wallet idoneo può usare `liquidateMandate`. |
| 8 AwaitingPayment | Burn già contabilizzato. Il deposito resta riservato al subentro a pagamento con `claimExpiredMandate`. |

Chiunque può chiamare `syncGovernance()` per eseguire il burn separatamente o chiudere la destinazione. Chiamate ripetute non bruciano altre quote. La sincronizzazione di una scadenza non abilita `claimMandate`.

### Autorizzazioni

Per agire direttamente usare `(msg.sender, 0, "0x")`. Per inoltrare una firma EOA o ERC-1271, usare EIP-712 con nome `Governance`, versione `3`, chain ID e indirizzo del proxy Governance. Firmare `Authorization(address wallet,uint8 action,uint256 referenceId,bytes32 dataHash,uint256 nonce,uint256 deadline)`. Leggere `nonces(wallet)` prima della firma. Anche le operazioni dirette consumano un nonce. Le scadenze sono timestamp Unix inclusivi.

| Azione | referenceId | dataHash |
| --- | --- | --- |
| 2 Resign | mandato | zero |
| 3 AcceptInitialMandate | designazione | deedHash |
| 4 Renew | mandato | maxUSDT su 32 byte |
| 5 Transfer e 6 AcceptTransfer | mandato | `keccak256(abi.encode(from.wallet, to.wallet, deedHash, maxUSDT))` |
| 7 SetSuccessor | mandato | indirizzo del successore su 32 byte oppure zero per ritirare la designazione |
| 9 AcceptSuccession | mandato scaduto | deedHash |
| 10 ClaimMandate | ultimo mandato (mandateCount) | deedHash |
| 11 Liquidate | mandato in corso | `keccak256(abi.encode(deedHash, maxUSDT))` |
| 12 ClaimExpired | mandato scaduto | `keccak256(abi.encode(deedHash, maxUSDT))` |

### Prova e automazione Sepolia

Dopo `forge build`, usare Node con ethers 6.17.0 del progetto, RPC Sepolia in `ETHEREUM_RPC_URL` e l'account di test configurato in `.deploy/sepolia`. Lo script di integrazione usa un ERC-20 di prova a sei decimali con mint libero, un atto simulato e una garanzia iniziale di 2.100.000 Property come nei test. Il medesimo account di prova ricopre i ruoli amministrativi, di tesoreria e di primo Beneficiario. Nessun valore reale o compatibilità paymaster è implicito.

```bash
npm run deploy:governance:sepolia
npm run deploy:governance:sepolia -- --broadcast
npm run sync:governance
npm run sync:governance -- --broadcast
```

Il primo script crea e collega i proxy, prova l'insediamento, le dimissioni, il saldo di eventuali commissioni e il subentro con `claimMandate`. Riprende dal registro locale `.deploy/sepolia/governance-v3.json` verificando le ricevute. Il secondo esegue un ciclo per invocazione sul proxy del manifest generato in `deployments/ethereum/sepolia/ITA03A-governance-v3/manifest.json` o su quello indicato in `GOVERNANCE_ADDRESS`. Verifica il dominio V3, contabilizza un gruppo di variazioni se lo storico supera il limite della singola operazione e, quando è aggiornato, chiama `syncGovernance` se necessario. Senza `--broadcast` simula le operazioni disponibili. Il servizio non assume il mandato per conto degli utenti.

Per la sincronizzazione si può usare un firmatario separato con `GOVERNANCE_SIGNER_DIR`. La directory contiene `account.json` con `address`, `chainId` e nome del file `keystore`, il keystore cifrato e il file locale `password`. Tenerli fuori dal repository. In caso di revert confermato nel deploy, verificare la causa e riprendere con `RETRY_REVERTED` impostato all'hash della singola transazione. Il registro conserva il tentativo precedente.

- `npm run verify:governance:sepolia` confronta ricevute, implementazioni dei proxy, bytecode e insediamento del secondo mandato con il rapporto V3. Per generare il primo rapporto aggiungere `-- --write`.
- `npm run check:governance:fork` richiede un RPC con accesso allo stato storico. Sul fork locale al blocco delle dimissioni simula il pagamento di eventuali arretrati, il subentro e il burn alla scadenza. Nessuna trasmissione sulla rete.
- `npm run abi:governance` rigenera gli ABI dalla build corrente. `npm run check:governance` controlla ABI, slot rilevanti e dimensioni.

## Build, test e deploy Sepolia

### Build e test locali

Dalla cartella `contracts`, usare Foundry e il compilatore Solidity 0.8.31 previsto da [`foundry.toml`](foundry.toml), con target EVM Cancun. `npm run setup:evm` prepara il compilatore configurato dal progetto.

```bash
forge build
npm run check:governance
forge test --summary
npm run validate:upgrades
```

Per verifiche mirate usare `forge test --match-contract LendingTest` per prestiti, interessi e liquidazioni, oppure `forge test --match-contract '^(TokensTest|PropertyCategoryTest|PropertyAnnualValueTest)$'` per token, categoria e rivalutazioni. Il validatore OpenZeppelin verifica che `ConversionPool`, `LendingPool`, `Governance` e `PropertyFees` siano adatti ai proxy. Per una nuova implementazione da installare su un proxy, passare `--contract`, `--reference` e `--reference-dir` al [validatore del repository](scripts/validate-upgrades.mjs) e usare come riferimento la build effettivamente distribuita.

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

Per verificare lo storico di saldi, valori e supply, eseguire `scripts/check-history-math.sh` e, dopo lo smoke test, `scripts/formal-history.sh`. La [guida alle prove dello storico](verification/HISTORY.md) descrive le proprietà Kontrol, le prove per induzione in Z3, le verifiche modulari del bytecode di `TAG`, `Property` e `LendingPool` e le sequenze casuali di 512 operazioni con controllo della custodia.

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

`ConversionPool`, `LendingPool`, `Governance` e `PropertyFees` usano `TransparentUpgradeableProxy`. Passare al costruttore l’indirizzo dell’implementazione, il proprietario iniziale del `ProxyAdmin` e i dati codificati per `initialize`. Il proprietario del `ProxyAdmin` autorizza gli upgrade. I permessi operativi, come `addAllowedProperty`, `setTagPriceFeed` o la designazione del primo Beneficiario, seguono i ruoli configurati nell’implementazione. Usare l’indirizzo del proxy per le integrazioni.

Gli script Ethereum del repository sono configurati per Sepolia e per il caso ITA03A. Gli script leggono `ETHEREUM_RPC_URL` ed `ETHEREUM_CHAIN_ID=11155111` da `.env.ethereum` nella directory superiore a `contracts` e i dati del signer amministrativo da `.deploy/sepolia/`. Eseguire `forge build`, poi `node scripts/simulate-sepolia-category.mjs`. Dopo una simulazione riuscita, `node scripts/deploy-sepolia-category.mjs --broadcast` usa il signer Sepolia configurato e registra proxy, ricevute, hash e collegamenti in `deployments/ethereum/sepolia/ITA03A-conversion-v1`. Il percorso Property usa `node scripts/deploy-property-sepolia.mjs` per il preflight e `--broadcast` per la pubblicazione. Conservare il manifest del deploy originale ITA03A come storico.

Consultare i [manifest Sepolia](deployments/ethereum/sepolia) per il deployment da usare. I runner documentati coprono TAG, ConversionPool, Property, Governance e PropertyFees. Per LendingPool le sezioni sopra descrivono l’inizializzazione del proxy e la configurazione da verificare su Sepolia.

## Archivio storico

Il codice della pool storica Ethereum è in [`verification/legacy`](verification/legacy) e le procedure di verifica sono in [`verification`](verification). Gli artefatti e le prove EVM storiche si riferiscono alle build e agli hash indicati nei relativi report. Per le integrazioni usare indirizzi Ethereum da deployment verificati.
