# Rothbit Wallet

Wallet Android React Native con WDK di Tether, custodia sul dispositivo e worklet
BareKit. Il runtime attivo registra Bitcoin e Ethereum L1 ERC-4337 con Pimlico.
TAG e pool `ITA03A` sono deployati su Sepolia, senza Property; receipt,
bytecode e collegamenti verificati sono archiviati nel
[manifest Ethereum](contracts/deployments/ethereum/sepolia/ITA03A/manifest.json).
Nessun deployment mainnet è stato eseguito. I rapporti Nile restano storici.

## Runtime e configurazione

Core WDK resta `1.0.0-beta.14`, Bitcoin `1.0.0-beta.17`; il modulo ufficiale
`@tetherto/wdk-wallet-evm-erc-4337` è fissato a `1.0.0-beta.20`. Usare npm 11.6.0
come indicato nel manifest. Derivazione, seed e firma restano nei moduli WDK;
il backend non riceve seed o chiavi private. Bitcoin mantiene BIP84 e lo storage
esistente. Ethereum usa Safe modules `0.3.0`, EntryPoint v0.7, `isSponsored: false`
e `useNativeCoins: false`.

`network="testnet"` è il default: Bitcoin testnet e Ethereum Sepolia, chain ID
11155111. Produzione richiede `network="mainnet"`, chain ID 1. Non sono registrate
altre reti. Il paymaster copre ETH e addebita USDT allo smart account; le
commissioni previste e il massimo approvato vengono mostrati prima della firma.
L’app non aggiunge margini al preventivo WDK. Un incremento richiede un nuovo
preventivo. Su Sepolia USDT indica esclusivamente un token di test verificato.

```sh
npm ci
npm run ethereum:setup
# Completare .env.ethereum nell’editor, senza pubblicare credenziali.
npm run ethereum:check
npm start
```

[Configurazione del proxy](backend/README.md). La chiave Pimlico resta in
`.env.ethereum`; Expo riceve solo `EXPO_PUBLIC_ETHEREUM_PROXY_URL` e
`EXPO_PUBLIC_ETHEREUM_ACCESS_TOKEN`, un token di accesso al proxy per lo sviluppo.
I backend locali vengono avviati e collegati tramite ADB automaticamente.
La configurazione Ethereum mancante o incompatibile lascia disponibili
creazione/importazione, custodia e Bitcoin. Quando cambia la configurazione
WDK il vecchio worklet viene terminato: il wallet conservato richiede un nuovo
sblocco. Un servizio remoto richiede HTTPS e sessioni utente gestite dal server.

## API e operazioni

`useRothbitWallet()` espone `bitcoinAccount`, `ethereumAccount`, `bitcoin`,
`ethereum` e `fiat`. `ethereum.getAddress()` restituisce lo smart account.
Le operazioni ERC20 usano `quoteTransfer()` e `transfer(options, transferMaxFee)`;
le chiamate ai contratti usano `quoteSendTransaction()` e
`sendTransaction(calls, transactionMaxFee)`. I limiti sono unità minime USDT.
Le chiamate accettano operazioni da firmare nel dispositivo; UserOperation già
firmate sono rifiutate per evitare il percorso WDK che salta il controllo del limite.

Si verificano separatamente saldo dell’asset e saldo USDT per le commissioni;
per USDT il saldo copre importo e massimo. Una riserva persistente condivisa
serializza invii, chiamate e vendite dello stesso smart account. Un timeout
conserva la riserva: non autorizza un secondo invio. Se il servizio non ha
restituito un hash, occorre verificare esternamente l’esito prima di poter
risolvere il record incerto; non esiste un pulsante che lo cancelli automaticamente.

`userOperationHash` e `transactionHash` restano distinti. La conferma richiede
l’esito esplicito della UserOperation, oltre alla finalità Ethereum. Il campo
WDK `fee` della receipt è gas ETH e non viene mostrato come addebito USDT.
Il risultato mostra il preventivo USDT, non un addebito effettivo ricostruito.
Cache e journal Ethereum hanno namespace nuovi: dati e saldi Nile non vengono
trasferiti né reinterpretati.

## Immobili e MoonPay

Passare deployment Ethereum verificati in `walletConfig.ethereum.pools`:
`{ address: proxyAddress, deploymentBlock, category }`. Il deployment Sepolia
`ITA03A` è incluso nella configurazione locale dell'app e non viene usato su
mainnet. Le letture usano il primo blocco che include il deployment; una pool vuota
verificata contribuisce zero al totale. In assenza di pool compare “Configurazione immobili Ethereum
mancante”; il valore è non disponibile e le operazioni immobiliari sono disabilitate.
Le Property ricevute si scoprono tramite log Transfer paginati, poi si verificano
whitelist, collegamenti pool/TAG/Property, categorie esatte, supply, saldo e valore
tramite RPC allo stesso blocco incluso (`latest`), senza attendere la finalizzazione. Il confronto delle categorie non normalizza
maiuscole o spazi. I trasferimenti Property sono diretti dallo smart account,
con commissioni USDT. La prima conferma di invii e conversioni avvia subito
un aggiornamento di immobili, fondi e del totale del portafoglio.

MoonPay conserva il modulo ufficiale e la firma URL separata sul backend.
BTC usa Bitcoin; USDT si abilita solo per catalogo Ethereum mainnet, contratto,
sei decimali e ambiente compatibili. La sandbox non viene considerata supporto
per Sepolia. La vendita comunica al checkout la transactionHash Ethereum dopo
la receipt riuscita, conservando anche userOperationHash. I flussi dimostrativi
restano dimostrativi. [Guida MoonPay](backend/MOONPAY.md).

## Conversione Property ↔ TAG

Il wallet usa il nuovo convertitore ITA03A su Sepolia per emettere TAG dalle quote Property depositate e riscattare TAG in quote Property. Il preventivo indica la quantità minima da ricevere e il massimo costo di rete in USDT. Gli scambi TAG ↔ USDT avvengono su un mercato esterno. [Contratti di conversione](contracts/README.md).

## Verifica

```sh
npm run check
npm run android:prepare
# Con SDK Android configurato:
cd android
./gradlew :app:assembleDebug
# Da contracts:
npm run setup:evm
npm run check
npm run test:scripts
```

Le suite applicative usano upstream simulati; non certificano un invio reale
Pimlico. [Rapporto della migrazione](docs/ETHEREUM-MIGRATION.md),
[protezione della custodia](SECURITY.md), [contratti EVM](contracts/README.md).
Le suite TRON archiviate in `tests/legacy/` richiedono le vecchie dipendenze e
non fanno parte di `npm test`. Gli strumenti GasFree sono conservati ma non
vengono richiamati dai comandi ordinari.

Fonti verificate: [configurazione WDK](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/configuration/),
[API WDK](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/api-reference/),
[catalogo token Pimlico](https://docs.pimlico.io/references/paymaster/erc20-paymaster/endpoints/pimlico_getSupportedTokens).

## Archivio delle istruzioni precedenti: Bitcoin e TRON/GasFree

> Tutte le sezioni seguenti sono archiviate e descrivono il runtime precedente,
> comprese API `tron`, cataloghi TRC20, Property Nile e recupero con commissioni
> in TRX. Non costituiscono istruzioni per Ethereum né prove del nuovo deployment.
> Le fonti GasFree riportate sotto riguardano esclusivamente questa implementazione.

## Configurazione legacy TRON/GasFree

`RothbitWdkProvider` e `RothbitApp` accettano `network` (`testnet` o `mainnet`)
e `walletConfig`. Il default dell'app è testnet: Bitcoin testnet e TRON Nile.

All'avvio il provider recupera l'indirizzo reale del servizio tramite
`GET /api/v1/config/provider/all` sull'endpoint della rete scelta.
Se viene restituito un solo indirizzo valido, completa automaticamente la
configurazione WDK. Se sono presenti più provider, richiede una scelta
esplicita tramite `walletConfig.tron.serviceProvider`; lo stesso campo può
essere usato per saltare il recupero automatico.

Gli endpoint e il contratto di verifica hanno default tratti dalla
documentazione ufficiale; possono essere sovrascritti con `provider`,
`gasFreeProvider` e `verifyingContract`. I percorsi vengono normalizzati per
non generare doppie barre nelle richieste WDK.

Timeout, errori HTTP e risposte non valide vengono esposti in
`configurationError` e impediscono l'inizializzazione automatica del wallet.
Il recupero viene annullato quando cambia la configurazione o il provider
viene smontato. Non vengono inviati seed o chiavi private.
La riconnessione avviene automaticamente dopo 2, 4, 8, 16 e al massimo 30 secondi,
senza richieste sovrapposte. I tentativi si sospendono in background e riprendono
al ritorno nell'app. L'onboarding non richiede interventi sui servizi di rete.

`walletConfig.bitcoin` accetta un descrittore `client` WDK (o una lista),
`bip` (84 di default, oppure 44) e `transactionMaxFee` in satoshi come bigint.
I default pubblici di sviluppo sono esempi ufficiali WDK: per il deployment
configurare provider adeguati alla rete scelta.

Le configurazioni passate al worklet devono essere serializzabili.
Il [proxy Gasfree](backend/README.md) conserva API Key e Secret sul server,
autentica le richieste upstream e accetta soltanto letture e trasferimenti già
firmati sul dispositivo. Il modulo locale TRON estende il manager ufficiale
WDK per aggiungere il trasporto Bearer verso il proxy; derivazione e firma
restano nel modulo ufficiale. `walletConfig.tron.proxyAccessToken` è il token
di accesso al proxy, distinto dalle credenziali HMAC Gasfree.
In sviluppo `npm start` e `npm run android` preparano automaticamente i backend GasFree e MoonPay,
verificano autenticazione, ambiente e rete e collegano entrambe le porte ai dispositivi
Android già connessi tramite ADB. Le credenziali si configurano una volta in
`.env.gasfree` e `.env.moonpay`; i Secret restano nei processi server.
Endpoint, chiave pubblica MoonPay, token di sviluppo e indirizzo pubblico del
provider GasFree verificato vengono passati a Expo. I servizi rimangono attivi
dopo la chiusura di Metro e vengono riutilizzati al successivo avvio.
I log sono `.expo/gasfree.log` e `.expo/moonpay.log`.
Un endpoint remoto HTTPS in `.env.local` viene conservato e verificato senza avviare
un server locale. Un dispositivo collegato dopo l'avvio può essere associato
eseguendo `npm run dev:services`.
Per la distribuzione serve un backend HTTPS ospitato e un'autenticazione utente:
il proxy locale e il suo token condiviso sono esclusivamente strumenti di sviluppo.
Le transazioni su dispositivo devono ancora essere verificate.

## API applicativa attuale: Bitcoin e `tron` legacy

Usare `useRothbitWallet(accountIndex = 0)` sotto il provider.

| Operazione | API |
| --- | --- |
| Creazione e backup | `createNewWallet(walletId)` → mnemonica di 24 parole |
| Importazione | `restoreWalletFromSeed(mnemonic, walletId)` → identificatore |
| Sessione | `unlockWallet(walletId?)`, `lockWallet()` |
| Stato | `walletStatus`, `wallets`, `activeWalletId`, `configurationError` |
| Ricezione BTC | `bitcoin.getAddress()` |
| Saldo e UTXO | `bitcoin.getBalance()`, `bitcoin.getUtxos()` |
| Preventivo e invio BTC | `bitcoin.quoteSend({ to, value, feeRate?, confirmationTarget? })`, `bitcoin.send(...)` |
| Ricezione TRC20 | `tron.getAddress()` → indirizzo Gasfree |
| Saldo TRC20 | `tron.getTokenBalance(tokenAddress)` |
| Preventivo TRC20 | `tron.quoteTransfer({ token, recipient, amount })` |
| Invio TRC20 | `tron.transfer({ token, recipient, amount }, transferMaxFee?)` |
| Conferma | `bitcoin.getTransaction(hash)`, `tron.getTransaction(transferId)`, `waitForTransaction(id, options?)` su entrambe le reti |

Gli importi sono bigint nelle unità minime, senza conversione in Number:
`100000000n` satoshi = 1 BTC; per i token usare i decimali del contratto.
I preventivi restituiscono `fee`; TRON include anche `activationFee`.
L'invio restituisce `hash`, `fee` e, per TRON, `activationFee`.
Su Gasfree `hash` è il transfer ID del servizio, non necessariamente il txid TRON.

Creazione/importazione generano o recuperano la seed e salvano il wallet sul dispositivo tramite WDK; lo sblocco apre la sessione. Queste operazioni locali non richiedono il proxy Gasfree. Gli errori di configurazione dei servizi continuano a bloccare le operazioni di rete.
Attendere che lo stato sia `UNLOCKED` e che gli account siano disponibili.
Gli errori di configurazione o rete vengono propagati al chiamante.
Nella schermata Compra, il saldo dell’asset selezionato si aggiorna automaticamente
ogni 15 secondi e al ritorno dal checkout, con il wallet sbloccato e l’app attiva.
In caso di errore conserva l’ultimo valore noto e riprova dopo 30 secondi.
La lettura del saldo non conferma lo stato del pagamento MoonPay.
Il provider Bitcoin predefinito usa Electrum TLS su `electrum.blockstream.info`:
porta 60002 per testnet e 50002 per mainnet. `walletConfig.bitcoin.client`
permette di configurare un provider esplicito o una lista di client WDK.
L’adattatore Electrum invalida lo stato dopo una disconnessione e condivide
una sola riconnessione tra le richieste. Connessione e richieste hanno un limite
di 10 secondi; un timeout chiude il socket per consentire il tentativo successivo.
La chiusura del wallet annulla le richieste pendenti. Gli invii non vengono ripetuti.
Richiedere il preventivo e la conferma dell'utente prima dell'invio.

## Sviluppo e verifica dell’implementazione attuale

- `npm install`
- `npm run android:prepare`: genera il bundle e collega gli addon arm64 e x86_64.
- `npm run check`: typecheck e test, dopo la preparazione del bundle.
- `npm run android`: build e avvio sul dispositivo o emulatore.

La build supporta telefoni ARM64 e emulatori x86_64, incluso «Medium Phone».
Il minimo configurato è Android 10 (API 29). BareKit 0.15.6 corregge il
collegamento a una libreria di sistema Android 12 presente nella 0.15.0:
la build precedente poteva installarsi su Android 10 e 11 e chiudersi all'avvio.
La suite `check:bare` verifica il minimo del runtime precompilato e impedisce
di reintrodurre quella dipendenza incompatibile.
Per un APK con Ethereum raggiungibile senza computer usare la
[procedura di build verificata](docs/ANDROID-ETHEREUM.md) e `npm run apk:android`.
Il comando si ferma se il servizio HTTPS non è configurato o verificato.
La generazione conserva anche i riferimenti nativi durante la preparazione
dei thread; [diagnosi e verifica dell'avvio Android 11](docs/ANDROID-11.md).
La versione 0.1.4 adatta il layout alla larghezza del telefono e rende scorrevole
la Home; [modifiche e verifiche delle proporzioni](docs/ANDROID-LAYOUT.md).
La 0.1.5 corregge anche [la sezione liquidità e lo spazio dei tasti Android](docs/ANDROID-LIQUIDITY-LAYOUT.md).
Avviare l’emulatore dal Device Manager di Android Studio prima del comando.

Gli addon sono rigenerati in staging e sostituiti soltanto quando il link
termina; questa procedura riguarda gli artefatti della build, non lo storage
degli utenti.

Il primo accesso propone creazione/recupero e backup del wallet, oppure «Esplora prima»; la scelta viene ricordata sul dispositivo. Il Profilo permette di riaprire la configurazione o sbloccare un wallet salvato.

Con un wallet salvato, l'apertura dell'app avvia direttamente lo sblocco con
PIN o biometria e, dopo la conferma, entra nella home. I rientri entro la finestra
di 30 secondi in background mantengono la sessione; dopo la scadenza viene
richiesta nuovamente l'autenticazione. Annullamento o errore interrompono i
tentativi automatici fino a uno sblocco manuale riuscito o a un nuovo avvio.
Con più wallet senza uno attivo viene proposta la scelta del wallet da aprire.

«Compra in euro» e «Vendi per euro» aprono il checkout MoonPay dentro l’app e integrano MoonPay sandbox per BTC testnet (USDT su TRON è escluso dal catalogo test attuale). La vendita usa saldo reale, preventivo WDK e conferma del deposito con limite alle commissioni; il wallet firma localmente. Configurazione, comandi
e verifiche sul dispositivo sono descritti nella [guida MoonPay](backend/MOONPAY.md).
Le altre schermate e le chiamate ai contratti immobiliari mantengono il comportamento precedente.
Gasfree supporta trasferimenti TRC20; per TRX serve il modulo TRON standard.

Fonti: [Gasfree TRON](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-tron-gasfree/),
[Bitcoin](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-btc/).

La Home e i dettagli di rete condividono un riepilogo con saldi WDK reali:
BTC da Bitcoin testnet e USDT dall'account GasFree su TRON Nile nella configurazione
predefinita. Il contratto USDT e i suoi sei decimali sono letti dal catalogo
`/api/v1/config/token/all` del provider/proxy configurato, con l'autenticazione
esistente e senza dipendere da MoonPay. Lightning e RGB mostrano zero. XAUT legge il saldo ERC-20 via WDK: su mainnet il contratto XAUT, su Sepolia il MoonPayToken ricevuto dal checkout di prova. La simulazione testnet usa una unità MoonPayToken come una unità XAUT e applica il prezzo XAUT/EUR anche al totale del wallet.
I nomi dei pannelli «Bitcoin Mainnet» e «TRON Mainnet» conservano la navigazione
attuale e il riepilogo mantiene lo stile grafico precedente, senza note aggiuntive.

Le quotazioni pubbliche Bitfinex `tBTCEUR`, `tEURUST` e `tXAUT:UST` vengono lette insieme ogni
60 secondi, con timeout di 15 secondi; EUR/USDT viene invertito per ottenere
USDT/EUR, inclusa la variazione di mercato delle ultime 24 ore. Nei rettangoli
Bitcoin e USDT la percentuale segue il mercato, mentre la variazione in euro
è moltiplicata per la quantità attualmente posseduta; con saldo zero vale zero
e con saldo ancora indisponibile mostra `—`. La percentuale
XAUT/EUR combina XAUT/USDT e USDT/EUR; la riga sotto XAUT valorizza il saldo letto dalla rete
e assume il colore della variazione reale. Quantità e
controvalori usano interi e rapporti esatti, con arrotondamento ai centesimi solo
per la visualizzazione. I controvalori testnet sono stime ai prezzi di mercato.
Il valore immobiliare mantiene il modello dimostrativo precedente.

I saldi si aggiornano ogni 15 secondi e riprovano dopo 30 secondi in caso di errore.
Le letture dei saldi si sospendono con app in background o wallet bloccato.
Le quotazioni pubbliche si aggiornano anche senza wallet sbloccato e si sospendono
in background. Una cache MMKV
separata per wallet, rete, configurazione e account conserva quantità, quotazioni,
controvalori e ultimo totale completo anche al riavvio. Il riepilogo verifica gli
indirizzi disponibili e invalida i dati se cambiano. Un errore mantiene gli ultimi
valori; stato «Non aggiornato» e data restano disponibili nell’hook senza righe
aggiuntive nell’interfaccia. Prima del primo risultato mostra `—`.
Il totale conserva l'ultimo risultato completo finché tutti i contributi tornano
aggiornati. La riga «Variazione 24h» sotto il totale somma le variazioni in euro
sulle quantità BTC e USDT possedute e le rapporta al valore precedente dell'intero
portafoglio, mantenendo il contributo immobiliare corrente. Totale e variazione
vengono conservati insieme in cache. Swap e altri flussi dimostrativi mantengono i prezzi precedenti.

Riferimenti: [Bitcoin WDK](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-btc/api-reference/),
[TRON GasFree WDK](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-tron-gasfree/api-reference/),
[catalogo GasFree](https://docs.gasfree.io/),
[Bitfinex Tickers](https://docs.bitfinex.com/reference/rest-public-tickers).

## Valore immobiliare nel wallet legacy Nile

La Home e “I miei immobili” leggono la [Property demo distribuita su Nile](contracts/deployments/nile/ita03a-v2/README.md)
invece del portafoglio mock. La scheda mostra la categoria restituita da `Property.getTAG()`
(`ITA03A`), indipendentemente dal simbolo ERC20 della Property. Il valore USD della quota deriva da `balanceOf`, `totalSupply` e
`getValue` (valore totale USD a 6 decimali); il controvalore EUR usa la quotazione USDT/EUR
corrente, assumendo 1 USDT = 1 USD. Letture pubbliche dallo stato solidificato, senza chiavi,
tramite `runtime/propertyPortfolio.ts`. L’app scopre i token posseduti tramite l’indice TronGrid paginato e riconosce come immobili
quelli per cui il pool restituisce `allowedProperties(token) = true`. È configurata la nuova pool Nile della categoria `ITA03A`, non una lista di Property; nessun contratto Nile viene letto in mainnet. Errori, wallet bloccato e background segnalano
il dato non aggiornato; il totale non viene indicato come aggiornato senza una valutazione
immobiliare disponibile. I vecchi totali mock in cache non vengono riutilizzati.

La nuova Property `ITA03A` ha un valore totale di **300.000 USD**. I suoi 21.000.000 RDEMO iniziali
sono stati trasferiti a `TXyANctgR92QW4RAGpHSYkPJ39GPcyo63U`. Il wallet di deployment
`TYb2sanu4gBP1dfFzSc4Ap5WDSecfxjws1` mantiene l’ownership amministrativa del contratto.
Per visualizzarli serve il wallet attivo con questo indirizzo su Nile. I token della Property storica restano
al loro indirizzo precedente e non vengono inclusi nella nuova pool. La cache del totale è legata alla pool configurata. La scoperta include automaticamente ulteriori Property autorizzate possedute dal wallet.
La schermata “Invia” trasferisce la Property selezionata, convertendo l’importo EUR in unità token con aritmetica intera e arrotondamento per difetto. La lettura di partecipazioni TAG/LP resta da implementare.

Le Property non sono nel catalogo GasFree (attualmente USDT/USDD su Nile). Se le quote sono nel conto GasFree, “Sposta nel conto TRON” chiama `retrieve(address)` e recupera **tutto il saldo di quella Property** nel conto firmatario dello stesso wallet. Dopo la conferma, “Prepara invio” conserva destinatario e importo: il secondo passaggio firma `transfer(address,uint256)` dal conto TRON. L’app scopre e aggrega le quote nei due conti, verificando pool, categoria e valutazione. Questo recupero non modifica il proprietario amministrativo del contratto.

Le due operazioni usano il conto standard TRON già creato dal modulo WDK GasFree, all’interno del worklet; seed e chiavi non attraversano la UI o il backend. Le commissioni sono in TRX: la schermata mostra indirizzo del conto firmatario, saldo, stima e limite prima della firma. I limiti si ricontrollano al broadcast, con massimo assoluto di 100 TRX per operazione. Saldo e stima si aggiornano ogni 15 secondi. Il journal salva recupero e invio prima della pubblicazione e blocca la ripetizione di operazioni ancora incerte.

Verificato su Nile il 9 ottobre 2026: l’account GasFree `TXyANctgR92QW4RAGpHSYkPJ39GPcyo63U` è controllato dal conto TRON `TKG45Zu66JdFe55VmT72g2wDepJ4j3hjfT`. La simulazione del recupero ITA03A riesce; WDK stima 3,7668 TRX al momento della verifica. Il conto firmatario ha saldo TRX zero e va rifornito su Nile per eseguire le firme. Questi controlli non hanno trasferito fondi.

Fonti: [WDK TRON standard](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-tron/api-reference/), [limiti WDK GasFree](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-tron-gasfree/guides/send-transactions/), [recupero GasFree dei token non supportati](https://docs.gasfree.io/). Il pannello DeFi e i preventivi degli swap restano dimostrativi.
