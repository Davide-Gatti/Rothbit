# Pool USDT/TAG

## Destinazione Ethereum L1 e stato del progetto

Il requisito attivo è Ethereum mainnet, con prove su Sepolia. TAG e pool
`ITA03A` sono stati deployati su Sepolia il 10 ottobre 2026; receipt,
bytecode e collegamenti sono verificati via RPC. Mainnet e verifica dei
sorgenti sull'explorer restano da eseguire. Non usare bytecode TVM o indirizzi
Nile per Ethereum. Il percorso attivo di build, test, controllo storage e upgrade è EVM/Foundry.

Per l’app usare WDK ERC-4337 con gas coperto in ETH dal paymaster e commissioni
addebitate all’utente in USDT; vedere [integrazione wallet](../README.md).
Il deploy amministrativo Foundry è distinto dalle operazioni utente dello
smart account e non attiva automaticamente un paymaster.

## Percorso EVM/Foundry

### Deployment Sepolia ITA03A

`script/DeploySepoliaCategory.s.sol` distribuisce TAG, implementazione della
pool, proxy con ProxyAdmin e collega definitivamente TAG al proxy. Accetta
soltanto chain ID 11155111 e un token di test con 6 decimali. Non distribuisce
Property e non emette TAG. Il codice categoria viene conservato esattamente.

L'account amministrativo locale dedicato è
`0x18A3652c82F602bB8073AD34aEf298Ffe8E57a3E`. Il keystore cifrato e il file
password si trovano in `.deploy/sepolia/`, escluso da Git e protetto con
permessi locali. Non copiarli nei servizi backend o nell'app.

Dalla radice del progetto, `node contracts/scripts/simulate-sepolia-category.mjs`
legge `.env.ethereum`, verifica la rete RPC e simula senza broadcast. Il log
locale è `.deploy/sepolia/simulation.log`: gli indirizzi ottenuti sono soltanto
previsti dalla simulazione, non deployment confermati.

Il primo broadcast Foundry è fallito per gas insufficiente senza creare il
TAG. La stima RPC per la creazione è maggiore della simulazione EVM Paris;
il deployment effettivo è stato completato con
`scripts/deploy-sepolia-category.mjs`, stime RPC, limiti di costo e journal
persistente di ogni transazione firmata. La creazione dello stato può avere
costi diversi rispetto alla simulazione locale; vedere la
[specifica EIP-8037](https://eips.ethereum.org/EIPS/eip-8037).
Il runner rifiuta un nuovo deploy se esiste il manifest; `--resume` accetta
soltanto transazioni già confermate e non le reinvia. Se una transazione è
pendente o l'esito è incerto, riconciliare hash e nonce prima di proseguire.

- TAG: `0x2c576091649dc83ea0c62F0e13967ea3b53112fB`.
- Pool proxy: `0xb0a5F23C7C748A973203578bF56543751279dd15`.
- Blocco proxy: `11884064`; collegamento TAG definitivo: `11884066`.
- Al deployment del core: nessuna Property, nessuna emissione TAG e riserve iniziali zero.

Il [manifest](deployments/ethereum/sepolia/ITA03A/manifest.json) archivia
indirizzi, hash, verifiche e hash dei sorgenti; la stessa cartella conserva
receipt, ABI, bytecode, input Solidity completi e controllo delle riserve.
La configurazione dell'app include esclusivamente il deployment Sepolia,
con contratto USD₮ di test fissato; mainnet non usa questi indirizzi. Le
letture immobiliari attendono che il blocco di deployment sia finalizzato.

### Property Sepolia da 500.000 USD

Il 12 ottobre 2026 è stata distribuita `Rothbit Demo Property` (`RDEMO`),
categoria `ITA03A`, all'indirizzo `0x9C2A46E7eD767C7bb6f7A5fF59a1F044B9f4210f`.
Il valore totale è `500000000000` unità USD a 6 decimali, pari a 500.000 USD.
Tutti i 20 milioni di token iniziali sono stati assegnati direttamente dal
costruttore a `0xF692ff3297BC7f9a9D6b20Df10EE7dE97af5F492`; l'owner resta
l'amministratore `0x18A3652c82F602bB8073AD34aEf298Ffe8E57a3E`.
Il mint annuale è limitato a 20.000 token e la supply massima a 21 milioni.
Questi parametri descrivono il contratto già distribuito: il nuovo sorgente
Property crea invece 21 milioni di token al deploy e impedisce ulteriori mint.
La Property è autorizzata e collegata definitivamente alla pool ITA03A,
senza depositi di collaterale o emissioni TAG.

Il [manifest Property](deployments/ethereum/sepolia/ITA03A/properties/property-500000-f692ff3297bc7f9a9d6b20df10ee7de97af5f492/manifest.json)
conserva configurazione, indirizzo, hash, blocchi e verifiche. La stessa
directory archivia receipt, ABI, bytecode e sorgente Property. Il deployment
è nel blocco `11899768`, il collegamento nel blocco `11899772`.

`node contracts/scripts/deploy-property-sepolia.mjs` verifica configurazione,
pool, nonce, saldo e stima RPC senza inviare transazioni. Con `--broadcast`
usa il keystore amministrativo locale e il journal dedicato, senza creare
un secondo contratto se il deployment esiste già. Una transazione irrisolta
blocca la prosecuzione finché non vengono riconciliati receipt e nonce.
Il runner è fissato a questa configurazione e preserva gli artefatti storici.

Da `contracts`, usare Foundry e il compilatore EVM fissato nel manifest
`evm-compiler.json`: `.tools/solc-evm-0.8.31`. Il profilo default esistente
usa Paris, optimizer a 200 runs e `via_ir = false`; il profilo `formal` ha
impostazioni storiche diverse. Verificare gli hash dei binari prima dell’uso.
`npm run setup:evm` verifica e installa esclusivamente il compilatore EVM.
Gli output attivi sono `out` e `out-upgrades`; i comandi TRON/Nile hanno
prefisso `legacy:` e conservano gli strumenti e gli artefatti originali.

```sh
npm ci --ignore-scripts
npm run setup:evm
forge build
forge test --summary
FOUNDRY_PROFILE=security forge test --summary
npm run test:scripts
npm run check:storage:categories
npm run validate:upgrades
```

`script/DeployLiquidityPool.s.sol` legge `USDT_ADDRESS`, `TAG_ADDRESS`,
`POOL_OWNER` e `TAG_CODE`: distribuisce implementazione e proxy con initializer
atomico, non TAG o Property. Distribuire prima TAG con il codice scelto;
collegare poi token e Property secondo la sequenza sotto. Gli indirizzi devono
provenire da contratti verificati sulla rete scelta e i codici devono essere
non vuoti e coincidere esattamente. Non esiste una factory globale; TAG
distinti possono condividere il codice e restano collegati ciascuno a una sola pool.

Dopo avere configurato RPC e account locale del deployer e verificato il chain
ID, simulare su Sepolia senza broadcast:

```sh
forge script script/DeployLiquidityPool.s.sol:DeployLiquidityPool --rpc-url "$ETHEREUM_RPC_URL" --account "$DEPLOYER_ACCOUNT"
```

`ETHEREUM_RPC_URL` e `DEPLOYER_ACCOUNT` sono valori da configurare, non provider
o account già scelti. Il broadcast EVM richiede `--broadcast` sul medesimo
comando dopo una simulazione riuscita; questa documentazione non esegue deploy.
La chiave del deployer resta nel wallet locale, mai nel backend. Per mainnet
ripetere simulazione e controlli con RPC, chain ID e contratti mainnet verificati.
Su Sepolia usare un token USDT esplicitamente di test con contratto/decimali
verificati; il suo uso nel wallet richiede anche compatibilità con il paymaster.

Archiviare ABI, bytecode EVM, build-info, impostazioni, indirizzi e receipt in
un percorso nuovo per ogni deployment Ethereum, preservando quelli Nile.
Verificare sorgenti e runtime on-chain, slot ERC-1967, owner di pool/ProxyAdmin,
`USDT()`, `TAG()`, `poolTAG()`, whitelist e collegamenti definitivi. Provare su
Sepolia depositi, riscatti, liquidità, swap, rollback e upgrade, poi validare
l’integrazione con gli smart account WDK. I test locali non sostituiscono
questi controlli. [Script Foundry](https://www.getfoundry.sh/forge/scripting),
[verifica dei contratti](https://www.getfoundry.sh/guides/deploying-contracts).

## Archivio legacy TRON/Nile

La [procedura TRON](TRON.md), i [rapporti Nile](deployments/nile/README.md) e la
[revisione ITA03A](deployments/nile/ita03a-v2/README.md) conservano indirizzi,
transazioni, costi e risultati originali. Il codice applicativo non usa questi indirizzi; richiede deployment Ethereum
verificati configurati esplicitamente.
Le vecchie prove EVM/TVM restano legate ai rispettivi hash e non diventano
valide per la nuova rete con questo aggiornamento.

## Token Property e TAG

`src/Tokens/Property.sol` e `src/Tokens/TAG.sol` implementano ERC20 con OpenZeppelin e **6 decimali**: un token corrisponde a `1_000_000` unità minime. Anche i valori USD restituiti da `getValue()` hanno 6 decimali e rappresentano il valore totale, non il prezzo di un token.

Property riceve nel costruttore `(name, symbol, propertyTAG, owner, recipient, value)`. Crea subito tutti i **21 milioni di token**, pari a `21_000_000 * 10**6` unità minime, e li assegna al destinatario. La supply è fissa: non esiste una funzione pubblica `mint`, nemmeno per l'owner. L'unica emissione avviene nel costruttore. La sola costante di emissione è `INITIAL_SUPPLY`; il budget annuale, il tetto separato e i getter del calendario di mint sono stati rimossi. La modifica vale per nuovi deployment Property: i contratti già distribuiti non sono aggiornabili e gli artefatti storici conservano i parametri originali.

Solo l'owner del pool può rivalutare un immobile tramite `updatePropertyValue(property, value)`, con valore positivo. Property accetta `updateValue(value)` soltanto dal pool collegato. Ogni immobile può essere rivalutato al massimo una volta ogni 365 giorni: la prima rivalutazione è disponibile dopo 365 giorni dal deploy, le successive dopo 365 giorni dall’ultimo aggiornamento riuscito. `lastValueUpdate()` espone la data di riferimento. Gli anni inutilizzati non danno diritto ad aggiornamenti aggiuntivi e un cambio di owner non azzera il termine. Il nuovo valore deve essere compreso tra metà del precedente, arrotondata per eccesso, e il doppio del precedente; i limiti sono inclusivi. Anche confermare lo stesso valore consuma l’intervallo annuale. Una transazione fallita, compreso un errore nell’aggiornamento TAG, non modifica valore né data. Nella stessa transazione il valore totale TAG viene aumentato o diminuito della differenza tra il valore nuovo e quello precedente dei soli token Property registrati in `depositedProperties`, usando la supply corrente e arrotondando ciascuna valutazione per difetto. Le donazioni dirette sono escluse; senza depositi il valore TAG non cambia. Ripetere la stessa valutazione non incrementa il totale TAG. La nuova Property non emette altri token e non richiama `onPropertyMint`. Il callback del pool resta disponibile per le Property precedenti autorizzate; la loro ammissione richiede di verificarne il codice e il modello di emissione. Le valutazioni sono amministrative, non verificate da un oracolo. Ogni modifica emette `ValueUpdated`.

TAG riceve `(owner, tagCode)`: al deploy supply, saldi e valore sono zero. I TAG vengono creati dal pool solo dopo un deposito Property. Quando supply e valore TAG sono entrambi zero, il deposito emette un TAG per USD di collaterale, con 6 decimali e arrotondamento per difetto; non viene applicata la fee di avvio, così è possibile fornire la prima liquidità. Con supply positiva si usa il rapporto corrente valore/supply e la commissione dello 0,2%. Una supply nulla con valore TAG positivo viene rifiutata. Dopo un riscatto completo che azzera supply e valore, un nuovo deposito può riavviare le emissioni. Solo il pool collegato può chiamare `mint`, `burn` e `updateValue`; il valore può diventare zero. Il burn dal saldo dell'utente non consuma allowance: nella conversione TAG → Property l'approvazione serve per la commissione. Il pool è quindi un'autorità fidata sui saldi TAG.

### Contabilità del collaterale e arrotondamenti

Con proprietà affidabili e collegate correttamente, il valore totale TAG coincide con la somma dei valori delle quote Property registrate: per ciascuna proprietà si usa `floor(depositedProperties * getValue / totalSupply)`. Le donazioni dirette restano escluse. Depositi, riscatti e rivalutazioni aggiornano TAG usando la differenza fra il valore aggregato precedente e quello successivo. Non si sommano più i valori arrotondati separatamente dei singoli depositi e non si sottrae un controvalore che il riscatto non ha effettivamente rilasciato.

Le emissioni TAG continuano a usare il valore arrotondato per difetto del solo importo depositato, con le commissioni previste. Un eventuale residuo recuperato nella valutazione aggregata aumenta il valore di copertura, senza creare TAG aggiuntivi per l'ultimo depositante. Nei riscatti parziali l'output resta arrotondato per difetto; il collaterale che rimane nel pool resta incluso nel valore TAG.

Quando il burn consuma tutta la supply TAG, la proprietà scelta deve rappresentare tutto il valore TAG registrato: vengono restituiti tutti i suoi token registrati, compreso il residuo, ma non le donazioni. Supply e valore diventano entrambi zero e le emissioni possono ripartire. Se resta valore registrato in altre proprietà, l'operazione fallisce con `Collateral remains in other properties`; occorrono riscatti parziali compatibili con la precisione e il collaterale disponibile prima della chiusura. Il riscatto totale è possibile soltanto quando la commissione arrotonda a zero e non restano TAG detenuti da altri indirizzi, incluso il pool.

Rivalutazioni che renderebbero nullo il valore TAG mentre esiste supply vengono annullati con `Insufficient collateral precision`. È un limite esplicito della precisione USD a 6 decimali, non un azzeramento silenzioso: il rollback comprende valore e data della rivalutazione. Allo stesso modo una proprietà residua con valore registrato zero non può essere rivalutata a valore positivo mentre la supply TAG è zero; è prima necessario riavviare le emissioni con un deposito valido. Non è introdotto ulteriore storage né una scansione delle proprietà. La correzione è destinata a un nuovo deployment, non migra la contabilità di contratti già distribuiti.

### Distribuzione e autorizzazioni

1. Distribuire `TAG(owner, tagCode)`, senza emissioni iniziali.
2. Distribuire `LiquidityPool()` e `TransparentUpgradeableProxy(implementation, owner, data)`, con `data = abi.encodeCall(LiquidityPool.initialize, (usdt, TAG, owner, poolTAG))`. Lo script EVM indicato sopra esegue questo passaggio: il pool viene inizializzato atomicamente alla creazione del proxy e lo stesso owner controlla inizialmente pool e ProxyAdmin. Nei passaggi successivi `pool` indica sempre il **proxy**, mai l’implementazione.
3. Dall'owner TAG chiamare `setPool(pool)`: il collegamento è definitivo. Il contratto verifica che il destinatario abbia codice e dichiari questo TAG tramite `TAG()` e la stessa categoria tramite `poolTAG()`; questo controllo non certifica l'affidabilità del codice. Verificare il pool prima di collegarlo.
4. Distribuire Property e autorizzarlo tramite `addAllowedProperty(property)` dall'owner del pool. Poi, dall'owner di Property, chiamare `setPool(pool)`: il collegamento è definitivo e verifica che il pool abbia autorizzato quella proprietà e abbia la stessa categoria. Ogni proprietà è un'istanza distinta. Prima di accettare un deposito, `propertyToTAG` verifica anche che `Property.pool()` sia questo pool: proprietà non collegate o collegate altrove vengono rifiutate con `Property pool mismatch`, senza trasferimenti né emissioni TAG. La whitelist resta separata dal collegamento per consentire questa sequenza di configurazione. Il controllo non certifica l'affidabilità di un token malevolo che dichiari un collegamento falso.
5. Approvare Property al pool e chiamare `propertyToTAG(property, amount)` per emettere i primi TAG coperti. Approvare poi USDT e TAG e chiamare `addLiquidity`; eventuali commissioni già accumulate dalle conversioni non impediscono l’avvio.

Non esiste più una supply TAG iniziale senza copertura. Il pool verifica che il deposito Property ricevuto corrisponda all’importo richiesto prima di emettere TAG; un errore annulla l’intera operazione. Un trasferimento diretto di Property al pool non incrementa `depositedProperties` e non emette TAG. La copertura è espressa nelle valutazioni amministrative delle proprietà autorizzate, che devono essere affidabili.

Entrambi i token usano `Ownable2Step`: il nuovo owner deve accettare con `acceptOwnership()`. Rimane disponibile `renounceOwnership()` di OpenZeppelin: su Property impedisce, se non ancora effettuato, il collegamento al pool; dopo il collegamento le rivalutazioni restano amministrate dal pool; su TAG, prima del collegamento, impedisce di configurare il pool. Dopo il collegamento, cambiare o rinunciare all'owner TAG non cambia i poteri del pool. TAG e Property non sono aggiornabili e non prevedono rebasing o commissioni sui trasferimenti; il pool è aggiornabile come descritto sotto.

`src/liquidityPool.sol` gestisce swap e liquidità USDT/TAG con quote interne non trasferibili. Le operazioni usano le unità minime di ciascun token: non viene assunto lo stesso numero di decimali. Il contratto è destinato a una nuova distribuzione, senza migrazione automatica di riserve esistenti.

## Proxy e aggiornamenti

Il proxy e il suo `ProxyAdmin` sono quelli di OpenZeppelin Contracts 5.7.0. `OwnableUpgradeable` proviene dalla distribuzione ufficiale 5.7.0, inclusa in `lib/openzeppelin-contracts-upgradeable` senza modifiche ai sorgenti e bloccata al commit registrato in `foundry.lock`. Il costruttore dell’implementazione disabilita gli initializer; `initialize(usdt, TAG, owner, poolTAG)` configura soltanto lo storage del proxy e può essere eseguito una volta sola. `USDT()` e `TAG()` restano disponibili, ma gli indirizzi sono ora nello storage e non hanno setter.

Lo script `script/DeployLiquidityPool.s.sol` è il percorso EVM per simulazione e futuro broadcast Ethereum descritto sopra. Il test `forge test --match-contract LiquidityDeploymentTest` verifica distribuzione, inizializzazione atomica e collegamenti dei token. La [procedura TRON](TRON.md) resta esclusivamente legacy.

`ProxyAdmin` è il contratto amministratore del proxy; il suo owner è l’indirizzo che autorizza gli upgrade. Il contratto ProxyAdmin non può chiamare le funzioni operative attraverso il proxy, mentre il suo owner può farlo. Trasferire o rinunciare all’ownership del pool non modifica l’ownership di ProxyAdmin, e viceversa: per trasferire entrambe servono due transazioni. Rinunciare alla proprietà di ProxyAdmin rende gli upgrade indisponibili; rinunciare soltanto alla proprietà del pool non elimina il potere di cambiarne la logica.

### Procedura di upgrade

1. Conservare sorgenti, dipendenze, impostazioni del compilatore, indirizzi e build-info di ogni implementazione distribuita. Per la V1, dopo `npm run validate:upgrades`, archiviare `out-upgrades/build-info` in una directory distinta, ad esempio `verification/releases/pool-v1`; conservarla prima delle build successive.
2. Preparare la nuova implementazione mantenendo tipi e ordine delle variabili esistenti, inclusi i namespace ereditati. Aggiungere nuovi campi soltanto in coda e mantenere gli indirizzi dei token. Eventuali migrazioni devono avere un reinitializer protetto, eseguito atomicamente dall’amministratore del proxy. La V2 in `test/helpers` è solo una fixture e non va distribuita.
3. Eseguire test e validazione contro gli artefatti della versione realmente distribuita. Per una futura implementazione `src/liquidityPoolV2.sol:LiquidityPoolV2`:

```sh
npm run validate:upgrades -- --contract src/liquidityPoolV2.sol:LiquidityPoolV2 --reference pool-v1:src/liquidityPool.sol:LiquidityPool --reference-dir verification/releases/pool-v1
```

4. Distribuire la nuova implementazione e, dall’owner di ProxyAdmin, chiamare `upgradeAndCall(proxy, implementation, data)`. Usare `data = 0x` in assenza di migrazione e valore ETH zero. Non chiamare l’upgrade direttamente sul proxy dall’EOA. Verificare evento `Upgraded`, slot ERC-1967 dell’implementazione, owner, token, riserve, quote e collaterale prima/dopo.

Il validatore ufficiale `@openzeppelin/upgrades-core` è bloccato nel lockfile npm. Il comando senza argomenti controlla V1, V2 di test e il rifiuto di un layout incompatibile. Gli upgrade reali richiedono esplicitamente contratto, riferimento e directory storica. Non viene disabilitato il controllo dello storage. L’unica eccezione del validatore riguarda il costruttore del `ReentrancyGuard` OpenZeppelin: scrive nel proprio namespace dell’implementazione; lo stato zero del proxy è già non-entered e i test verificano la reentrancy dalla prima chiamata. Gli altri errori restano bloccanti. La V2 di test omette intenzionalmente un nuovo initializer V1 ed esercita un reinitializer V2, verificato dai test.

L’owner degli upgrade è un’autorità fidata: può installare codice che cambia contabilità, permessi o gestione dei fondi. Il proxy controlla autorizzazione e presenza di codice, ma non verifica on-chain la compatibilità del layout o la correttezza economica dell’implementazione. Non sono introdotti timelock o multisig obbligatori. Le verifiche locali non sono un audit né una prova contro un amministratore malevolo.

Questa modifica è destinata a un nuovo deployment: contratti esistenti, saldi e collegamenti definitivi TAG/Property non vengono migrati. Le revisioni e le prove Kontrol storiche restano riferite ai rispettivi hash; il [riesame storico](verification/FORMAL-REVIEW-2026-09-27.md) registra le prove sul bytecode con proxy di quella revisione, senza certificare un deployment Ethereum futuro.

## Depositi e prelievi

Prima del deposito, approvare al pool entrambi i token sui rispettivi contratti ERC20.

- `addLiquidity(maxUSDT, maxTAG, minLiquidity)` restituisce `(amountUSDT, amountTAG, liquidityAmount)`. I massimali limitano la spesa; gli importi inutilizzati restano nel wallet. `minLiquidity` deve essere positivo e rappresentare il minimo accettabile dalla quotazione verificata dal chiamante.
- `removeLiquidity(liquidityAmount, minUSDT, minTAG)` restituisce `(amountUSDT, amountTAG)` e ritira solo le quote del chiamante. I token vengono inviati al chiamante. I minimi proteggono il prelievo dalle variazioni delle riserve.
- Depositi e prelievi non hanno una scadenza temporale; vengono eseguiti se rispettano i controlli sugli importi e sulle quote.
- `liquidity(user)` e `totalLiquidity()` espongono le quote; `getReserves()` espone solo le riserve attribuite alle quote.
- Gli eventi `LiquidityAdded` e `LiquidityRemoved` riportano utente, importi e quote effettivi.

Il primo depositante sceglie gli importi iniziali. Le eventuali commissioni TAG accumulate prima dell’avvio si aggiungono al suo deposito nelle riserve: il rapporto effettivo iniziale comprende anche queste commissioni. Il totale iniziale delle quote è `floor(sqrt(amountUSDT * amountTAG))`: 1.000 unità di quote vengono assegnate permanentemente a `address(0)` e il resto al depositante. Il totale deve superare 1.000; un prodotto iniziale superiore a `uint256` causa revert. La liquidità bloccata impedisce di svuotare completamente il pool.

Dopo l'avvio, indicando con `L` le quote totali e con `R` le riserve, le nuove quote sono:

```
q = min(floor(maxUSDT * L / R_USDT), floor(maxTAG * L / R_TAG))
amountUSDT = ceil(q * R_USDT / L)
amountTAG  = ceil(q * R_TAG / L)
```

Il prelievo restituisce `floor(q * R / L)` di ogni token. Depositi con zero quote e prelievi con zero unità di uno dei token vengono rifiutati. Gli arrotondamenti proteggono le quote esistenti. Le operazioni usano `Math.mulDiv`; risultati non rappresentabili e somme in overflow causano revert atomico.

## Eventi di swap e conversione

Gli eventi vengono emessi dopo i trasferimenti e il controllo finale delle riserve. Utente e direzione dello swap, oppure utente e indirizzo della proprietà, sono indicizzati.

- `Swapped(user, isUSDT, amountIn, amountOut)`: `isUSDT = true` indica USDT → TAG, `false` indica TAG → USDT. Gli importi sono quelli effettivamente scambiati; il calcolo dell'output include la commissione dello 0,5%.
- `PropertyConvertedToTAG(user, property, propertyAmount, tagAmount, feeTAG)`: `tagAmount` è il totale lordo creato; l'utente riceve `tagAmount - feeTAG`.
- `TAGConvertedToProperty(user, property, tagAmount, propertyAmount, feeTAG)`: `tagAmount` è il totale speso dall'utente; vengono bruciati `tagAmount - feeTAG` e restituiti `propertyAmount` token della proprietà.

Tutti gli importi sono nelle unità minime dei rispettivi token. Le commissioni delle conversioni sono riportate anche quando arrotondano a zero. Una transazione annullata non produce eventi persistenti.

## Commissioni e donazioni

Le commissioni swap e le commissioni TAG delle conversioni immobiliari restano sempre in `reserveTAG` e quindi appartengono proporzionalmente alle quote di liquidità, incluse quelle bloccate. Le commissioni accumulate prima della prima liquidità sono attribuite alle quote create all’avvio: il primo depositante ne beneficia in proporzione alle proprie quote, mentre la parte delle quote bloccate resta nel pool. Il numero di quote iniziali dipende solo dai token versati e non aumenta per le commissioni pregresse.

I trasferimenti diretti al pool non assegnano quote e non incrementano le riserve. Queste eccedenze non sono recuperabili attraverso le API del pool, nemmeno dal proprietario. Per fornire liquidità usare sempre `addLiquidity`.

## Modello di sicurezza

Le nuove operazioni condividono la protezione contro la reentrancy con swap e conversioni. Quote e riserve vengono aggiornate prima dei trasferimenti; un errore annulla l'intera transazione, inclusi i trasferimenti precedenti.

`SafeERC20` supporta token che non restituiscono un valore. I trasferimenti USDT/TAG verificano sia l'addebito sia l'accredito effettivo; mint e burn TAG verificano anche la variazione della supply. I token con commissioni di trasferimento o rebasing non sono supportati. Le operazioni di liquidità verificano la copertura delle riserve. Anche swap e conversioni immobiliari eseguono questa verifica alla fine: se fallisce, tutti gli aggiornamenti e i trasferimenti vengono annullati.

Il modello presuppone token affidabili, saldi veritieri, autorizzazioni corrette per mint/burn/updateValue TAG e proprietà autorizzate affidabili. Le suite ordinarie distribuiscono i contratti Property e TAG di produzione, rispettandone supply, decimali e permessi; le suite avversariali usano token simulati per iniettare errori non riproducibili con i contratti reali. La whitelist e le valutazioni immobiliari preesistenti restano responsabilità del relativo sistema. Token sospesi, blacklist e privilegi amministrativi esterni possono impedire i trasferimenti. I test locali non verificano una distribuzione USDT/TAG su una rete specifica e non costituiscono una prova di sicurezza assoluta.

## Verifiche

```
forge test --summary
FOUNDRY_PROFILE=security forge test --summary
forge coverage --report summary --no-match-contract LiquidityInvariantTest
forge build --sizes
npm ci --ignore-scripts
npm run validate:upgrades
FOUNDRY_PROFILE=formal forge test --fuzz-runs 10000 --summary
```

Il profilo `security` esegue 10.000 casi per test fuzz e 1.000 sequenze di invarianti da 100 chiamate, con `fail_on_revert = true`.

Gli esiti della modifica al proxy, la copertura e i limiti delle verifiche sono nel [rapporto dedicato](verification/PROXY-UPGRADE-2026-09-25.md).

Le suite ordinarie, di integrazione e di invarianti usano `src/Tokens/Property.sol` e `src/Tokens/TAG.sol`. Il setup condiviso `test/helpers/RealTokens.sol` distribuisce i contratti, collega TAG al pool e usa `test/helpers/BackedTAG.sol` per depositare una proprietà di copertura separata. I TAG così emessi vengono trasferiti a tre utenti; i prezzi TAG non unitari sono ottenuti rivalutando quella copertura attraverso aggiornamenti distanziati di almeno 365 giorni, ciascuno entro i limiti di variazione. In queste suite non vengono utilizzati contratti token simulati, chiamate mock, `deal`, `etch` o scritture dirette nello storage. Le unità minime rispettano i 6 decimali; i limiti degli input tengono conto dei saldi reali. Nei test isolati dei permessi TAG si impersona il pool con `prank`; nelle sequenze di integrazione e invarianti mint, burn e aggiornamento TAG avvengono solo attraverso le conversioni del pool.

Il lato chiamato USDT dal pool usa un'istanza separata del contratto Property, denominata Quote. È un ERC20 locale di produzione, **non il contratto USDT di Tether**: questi test non certificano compatibilità con blacklist, pause o peculiarità di una distribuzione USDT. Per tale verifica serve una suite su fork della rete prescelta con il relativo indirizzo USDT.

Le invarianti combinano aggiunta/rimozione di liquidità, swap, conversioni, donazioni, round trip, avanzamento del tempo, tentativi di mint Property rifiutati, rivalutazioni, un upgrade a V2 e tentativi non autorizzati. Il valore iniziale per TAG è diverso da quello per Property; i riscatti sono calcolati dai valori e dalle supply effettive, anche dopo emissioni e rivalutazioni. Un test di ciclo completo verifica il rifiuto del mint anche dopo un upgrade del pool, insieme a deposito, rivalutazione e riscatto riusciti.

Le verifiche comprendono copertura contabile di saldi e riserve, somma delle quote, quota bloccata, separazione delle donazioni, collaterale Property registrato, conservazione delle supply, variazioni del valore TAG, limite annuale e assenza di profitto nei round trip di liquidità senza operazioni intermedie. Le fixture verificano anche la presenza del collaterale che finanzia i TAG di partenza; questo non certifica le valutazioni amministrative né dimostra la solvibilità in ogni sequenza possibile.

La suite `liquidityProxy.t.sol` verifica inizializzazione e upgrade, anche con token avversariali e finanziamento ETH tramite `deal` per il caso non payable; non usa scritture artificiali nello storage.

I test mirati coprono anche minimi, commissioni, arrotondamenti, input estremi, whitelist, ownership e rollback dovuti a saldo insufficiente, allowance insufficiente o pool non autorizzato. Le prove con callback malevoli, trasferimenti inesatti, return vuoti/falsi, mint/burn difettosi e storage corrotto sono conservate in `test/adversarial/`. Qui i token simulati e la fault injection sono necessari per verificare le difese del pool contro reentrancy, token non standard e deficit artificiali. Non sostituiscono i test di integrazione con i contratti reali.

I test di avvio verificano che conversioni e riscatti con commissioni prima della prima liquidità non blocchino `addLiquidity`. Verificano anche la ripartizione delle commissioni, l’esclusione delle donazioni, i minimi e il rollback in caso di trasferimento fallito. Gli swap richiedono comunque entrambe le riserve positive.

La corrispondenza fra i 148 test precedenti e le suite attuali è documentata in [test/TEST-MIGRATION.md](test/TEST-MIGRATION.md). Ogni caso precedente mantiene un test identificabile; i test prima accorpati sono nuovamente separati.

## Verifica formale

Il profilo `formal`, le specifiche `test/formal/` e gli script Kontrol sono descritti in
[verification/README.md](verification/README.md). Il [riesame storico](verification/FORMAL-REVIEW-2026-09-27.md)
e il [rapporto della campagna storica](verification/REPORT.md) distinguono gli esiti per bytecode. I risultati Foundry e le
prove Kontrol sono registrati separatamente; una prova incompleta non è una garanzia.

La campagna Kontrol precedente è stata eseguita sul bytecode EVM 0.8.37/Prague, incluso il proxy, e registra separatamente le proprietà dimostrate, quelle incomplete e i limiti del prover. Le prove archiviate nel rapporto storico restano riferite al vecchio bytecode. Eseguire il profilo Foundry `formal` non equivale a una prova Kontrol.

Il porting TRON storico usa un altro compilatore, target e optimizer: le campagne Kontrol archiviate non certificano il bytecode TVM né il futuro deployment Ethereum. Ripetere le verifiche sul build EVM effettivamente destinato alla nuova rete, con nuovi manifesti; preservare le campagne precedenti. Vedere [archivio TRON](TRON.md).


## Categorie immobiliari TAG

Ogni TAG rappresenta una categoria scelta dall’owner: `TAG(owner, tagCode)` usa il codice come simbolo ERC20 e `getTAG()` restituisce quel simbolo. Property si distribuisce con `(name, symbol, propertyTAG, owner, recipient, value)`: nome e simbolo della singola proprietà sono indipendenti dalla categoria restituita da `getTAG()`. I codici vuoti sono rifiutati; i codici sono immutabili nelle API e vengono confrontati esattamente, senza conversione di maiuscole o rimozione degli spazi.

`initialize(usdt, TAG, owner, poolTAG)` imposta la categoria una sola volta e richiede che coincida con `TAG.getTAG()`. `poolTAG` resta in coda allo storage lineare, slot 8; gli slot storici 0–7 conservano ordine e tipi. `addAllowedProperty` richiede un contratto, la stessa categoria e un collegamento ancora vuoto oppure già rivolto a questa pool. Deposito, riscatto, rivalutazione e callback del mint verificano categoria e collegamento prima della contabilità. Un errore annulla tutta la transazione. La nuova Property ha supply fissa e non richiama il callback del mint.

Per esempio, le pool `ITA03A` e `ITA09C` accettano ciascuna soltanto Property del proprio codice. `TAG.setPool` e `Property.setPool` sono definitivi; il primo verifica indirizzo TAG e categoria dichiarati dalla pool, il secondo whitelist e categoria. Non viene introdotta una factory: due token TAG distinti possono condividere lo stesso codice, ciascuno con il proprio collegamento.

Questa estensione richiede nuovi deployment. I TAG e le Property Nile esistenti non acquisiscono `getTAG()` o i nuovi parametri modificando i sorgenti. La pool e i token storici restano invariati; le nuove istanze sono registrate nel report del deployment legacy Nile qui sotto; non esiste ancora un deployment Ethereum verificato. Anche la compatibilità dello storage della pool non rende compatibili le vecchie istanze token. L’estensione del wallet a più pool resta un lavoro successivo.

Verifiche locali, dalla cartella `contracts`:

```sh
npm test
npm run test:scripts
forge build
npm run check:storage:categories
npm run validate:upgrades
FOUNDRY_PROFILE=formal forge build
```

Le fixture formali espongono le nuove API. Le prove Kontrol archiviate conservano i rispettivi hash e non certificano questa revisione; compilare o eseguire le fixture con Foundry non costituisce una nuova prova formale.


## Deployment storico Nile ITA03A

La revisione per categoria è stata distribuita su Nile con una Property da **300.000 USD**. [Report e indirizzi](deployments/nile/ita03a-v2/README.md); le sette transazioni sono confermate e verificate. Il runtime Ethereum non usa questo proxy; i journal Nile precedenti restano storici e non vengono sovrascritti. Per verificare questa revisione usare `NILE_DEPLOYMENT_DIR=deployments/nile/ita03a-v2 npm run legacy:verify:nile`.
