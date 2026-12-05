# Acquisti e vendite in euro con MoonPay

Il runtime attivo conserva il modulo ufficiale WDK MoonPay, collegato a Bitcoin
e allo smart account Ethereum ERC-4337. La firma URL resta sul backend;
derivazione e firma blockchain restano sul dispositivo. Il backend non riceve
seed o chiavi private. I comandi `moonpay:setup`, `moonpay:check` e
`moonpay:server` usano `.env.moonpay`.

BTC arriva su Bitcoin. USDT richiede Ethereum mainnet, sei decimali e contratto
USDT ufficiale, con catalogo compatibile nell’ambiente selezionato. Il catalogo
viene controllato sia nel modulo sia nel servizio di firma. Un indirizzo EVM
non prova la rete. Se catalogo o configurazione non coincidono, l’asset viene
disabilitato. Sandbox non implica supporto di Sepolia; USDT di test non è USDT
reale e non abilita l’on-ramp.

La vendita USDT usa WDK ERC-4337 con preventivo e massimo in USDT approvati;
il saldo deve coprire deposito e gas, separati dalle commissioni MoonPay. Il
journal conserva l’hash UserOperation prima dell’attesa. Il checkout riceve
l’hash della transazione Ethereum soltanto dopo receipt e successo esplicito.
Timeout e riavvio non autorizzano un secondo deposito.

Non sono stati eseguiti controlli del catalogo reale Ethereum, acquisti,
vendite o accrediti sullo smart account. Chiusura del checkout e lettura del
saldo non certificano il pagamento. Vedere [il rapporto di migrazione](../docs/ETHEREUM-MIGRATION.md)
e [la guida backend](README.md).

Fonti ufficiali: [uso WDK MoonPay](https://docs.wdk.tether.io/sdk/fiat-modules/fiat-moonpay/usage/)
e [trasferimenti WDK ERC-4337](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/guides/transfer-tokens/).

## Implementazione e verifiche legacy: Bitcoin e TRON/GasFree

> Tutte le sezioni seguenti documentano l’implementazione precedente e i controlli
> storici, comprese versioni fissate, cataloghi TRON e verifiche sandbox.
> Non provano disponibilità o funzionamento di USDT su Ethereum. I requisiti
> di produzione GasFree sotto non sono quelli del nuovo percorso Ethereum.

Il protocollo ufficiale `@tetherto/wdk-protocol-fiat-moonpay` è fissato a
`1.0.0-beta.3`, verificata nel registro npm ufficiale Tether il 1 ottobre 2026.
L'adattatore locale ricostruisce `signUrl` nel worklet e registra il protocollo
fiat sugli account Bitcoin e GasFree TRON. Il Secret rimane nel server di firma.
`@tetherto/wdk-wallet` è fissato con override a `1.0.0-beta.17`, la versione
usata anche dal core WDK e dai wallet. Una seconda copia beta.14 richiesta
originariamente da MoonPay rende `FiatProtocol` incompatibile con il controllo
`instanceof` del core e impedisce la registrazione. Il test verifica che
l’adattatore venga effettivamente registrato per entrambe le reti.
Usare npm 11.6 o successivo per applicare gli override anche su installazioni
esistenti (`npx --yes npm@11.6.0 install --ignore-scripts`).

## XAUT su Ethereum

Il flusso MoonPay gestisce acquisto e vendita XAUT sullo smart account WDK
Ethereum ERC-4337. La disponibilità viene letta dal catalogo separatamente
per acquisto e vendita: asset assente, sospeso, non vendibile o privo di
`supportsTestMode` in sandbox resta disabilitato.

Il contratto è `0x68749665FF8D2d112Fa859AA293F07A622782F38`, pubblicato nei
[protocolli ufficiali Tether](https://tether.to/en/supported-protocols/).
Il catalogo deve indicare Ethereum, chain ID 1, quel contratto e sei decimali.
L'endpoint autenticato `/xaut` del proxy Ethereum verifica rete, bytecode e
decimali tramite RPC, oltre alla configurazione USDT/paymaster già verificata.
Non è previsto un ripiego su Sepolia o altre reti.

La vendita deposita XAUT e paga il gas in USDT: controlla separatamente saldo
XAUT e saldo USDT, mostra il massimo in USDT prima della firma e attende la
receipt Ethereum prima di comunicare l'hash al checkout. I test usano cataloghi
simulati; non dimostrano acquisto o vendita reali con MoonPay.

Il catalogo interrogato con la chiave sandbox locale il 10 ottobre 2026 non
include XAUT; USDT Ethereum dichiara `supportsTestMode: false`. L'integrazione
non modifica tali disponibilità. Le indicazioni storiche sotto che descrivono
XAUT come escluso dall'integrazione precedono questa implementazione.

## Test XAUT con MoonPayToken

Con ambiente `sandbox` e wallet `testnet`, selezionare **Compra in euro → XAUT**
per provare il flusso ERC-20. Il checkout usa la valuta MoonPay `usdc`, solo se
il catalogo la indica attiva, su Ethereum e con `supportsTestMode: true`.
È un test del flusso XAUT: il preventivo è USDC e l'accredito è MoonPayToken,
non una quotazione o un acquisto di oro. La vendita non usa questa sostituzione.

La [guida ufficiale sandbox](https://dev.moonpay.com/widget/sandbox-testing)
collega il MoonPayToken Sepolia `0x699cfe8997d647d03325ef4bfd039d5bb0984a17`.
L'endpoint autenticato `/moonpay-token` verifica chain ID `11155111`, bytecode
e 18 decimali tramite RPC. Il preventivo USDC resta a sei decimali; il saldo
MoonPayToken è letto a 18 decimali e mostrato separatamente nel flusso di prova.
La guida dichiara accrediti sandbox pari a 1/100 della quantità del preventivo.
Per il test richiesto, la scheda XAUT della Home usa il saldo MoonPayToken a 18 decimali come quantità XAUT simulata (una unità per una unità), applica il prezzo pubblico XAUT/EUR e lo include nel totale. Mainnet legge il contratto XAUT a sei decimali. Il token di prova non viene usato come token del paymaster.

Per provare: riavviare `npm run ethereum:server` e `npm run moonpay:server`,
ricaricare l'app con il bundle WDK aggiornato, selezionare il wallet testnet,
sbloccarlo e aprire **Compra in euro → XAUT**. Scegliere almeno 20 EUR e seguire
il checkout con una carta di prova della guida MoonPay. Chiudendo il checkout,
il flusso riprende la lettura del saldo MoonPayToken. La configurazione WDK
Ethereum/USDT di prova e del paymaster resta quella richiesta dal wallet.

Verifica in sola lettura del 10 ottobre 2026 con le credenziali locali:
USDC Ethereum disponibile in sandbox, codice MoonPayToken presente su Sepolia,
18 decimali confermati, preventivo WDK ottenuto e URL checkout sandbox firmato
con destinatario EVM di prova e IP binding. Non è stato eseguito il pagamento
né verificato un accredito reale. Restano da provare sul dispositivo checkout,
KYC di prova e accredito allo smart account corrente.

## Preparazione sandbox

1. Registrarsi nel [MoonPay Dashboard](https://dashboard.moonpay.com/) e creare
   l'integrazione sandbox. Recuperare la publishable key `pk_test_…` e il Secret
   sandbox MoonPay: sono credenziali separate da GasFree.
2. Eseguire `npm run moonpay:setup`. Il file `.env.moonpay` è escluso da Git,
   ha permessi 0600 e non viene sovrascritto. Inserire `MOONPAY_API_KEY` e
   `MOONPAY_API_SECRET` nell'editor locale; conservare il token generato.
   Non inviare Secret o parole di recupero in chat.
3. Preparare anche il [proxy GasFree](README.md), poi avviare tutto con:

   ```sh
   npm run android
   ```

   `npm start` avvia Metro con entrambi i backend; `npm run dev:services`
   prepara soltanto i servizi. I comandi riutilizzano i server attivi oppure
   li avviano, verificando autenticazione, chiave pubblica MoonPay, ambiente e
   rete. I log locali sono `.expo/gasfree.log` e `.expo/moonpay.log`.
   Android riceve automaticamente `adb reverse` per entrambe le porte
   (8787 e 8788, salvo configurazione diversa).
4. `.env.local` può contenere `EXPO_PUBLIC_WALLET_NETWORK=testnet`.
   Per endpoint locali, i comandi allineano automaticamente la configurazione
   pubblica ai valori di `.env.gasfree` e `.env.moonpay`; il Secret rimane nel
   processo backend. Non aggiungere Secret a variabili `EXPO_PUBLIC_*`.
   I server devono ascoltare su `127.0.0.1`; `10.0.2.2` viene normalizzato
   per utilizzare lo stesso collegamento Android.
5. Gli endpoint remoti HTTPS vengono conservati e richiedono configurazione
   pubblica esplicita: `EXPO_PUBLIC_MOONPAY_API_KEY`,
   `EXPO_PUBLIC_MOONPAY_ENVIRONMENT`, `EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT`
   e `EXPO_PUBLIC_MOONPAY_ACCESS_TOKEN`. Il servizio deve esporre `/health`
   autenticato con `{ environment, walletNetwork, apiKey, ipMatching: true }` e `/sign`.
   `apiKey` è esclusivamente la chiave pubblica.
6. `npm run moonpay:check` controlla separatamente il server locale.
   `npm run android` rigenera il bundle WDK e aggiorna la build nativa.
   Riavviare Expo dopo modifiche alla configurazione.

## Comportamento e limiti

«Compra in euro» accompagna alla creazione/importazione e allo sblocco.
La creazione genera 24 parole con WDK; salva il wallet solo dopo la conferma
esplicita del backup. Le parole vengono cancellate dalla schermata quando
l'app passa in background. Le operazioni restano sotto il controllo dell'utente.

Il catalogo MoonPay determina BTC su Bitcoin e USDT su TRON: nessun ripiego su
altre reti. Il catalogo sandbox attuale consente BTC testnet; USDT su TRON non supporta
la modalità test e mostra «Non disponibile in sandbox». Non viene simulato.
Il completamento del pagamento di prova dipende dal servizio MoonPay,
separatamente dal preventivo e dall’apertura del checkout.
Asset sospesi, non abilitati in test mode, ambigui o non disponibili
restano disabilitati. Per USDT, il contratto e i decimali devono coincidere con
il catalogo del servizio GasFree configurato. MoonPay può non offrire un token
compatibile con Nile: in tal caso USDT rimane indisponibile. Nessun indirizzo
viene inventato e nessun token viene ricevuto sulla rete sbagliata. XAUT mostra
«Non disponibile».

Il controllo attende l’account Bitcoin WDK, riparte dopo lo sblocco o il
cambio wallet e ignora risposte del wallet precedente. Gli errori di servizio
mostrano un messaggio con «Riprova», senza dichiarare tutti gli asset esclusi.
`getAvailability()` mantiene `assets` e aggiunge `reasons` per ogni asset:
`sandbox`, `unsupported`, `suspended`, `ambiguous`, `gasfree` oppure `null`.

Gli importi passano come bigint/stringhe intere. Il minimo applicativo è 20 EUR;
si verificano anche i limiti fiat MoonPay e quelli crypto sul preventivo.
Il limite fiat letto dal catalogo viene mostrato prima della richiesta:
«Mostra preventivo» resta disabilitato per importi fuori intervallo, con una
motivazione leggibile. I messaggi di errore JSON del bridge WDK vengono
normalizzati senza mostrare dati tecnici o credenziali.
Il preventivo mostra importo, commissioni, totale previsto e indirizzo Bitcoin/GasFree
reale. Scade secondo MoonPay (60 secondi in assenza di una scadenza esplicita)
e viene invalidato al cambio di importo, asset, wallet, account, rete o blocco.
L'importo definitivo viene confermato nel checkout.

Il checkout si apre in una schermata interna a Rothbit, tramite WebView Android,
con una barra compatta e il solo pulsante «Torna al wallet». L’URL firmato da WDK
viene caricato senza ricostruirne i parametri. Pagamento e identificazione sono
le schermate MoonPay; l’app non raccoglie dati delle carte.
La WebView consente navigazioni HTTPS e blocca file locali, contenuti misti e
avvii automatici di altre app. Alcuni metodi che richiedono app esterne possono
non essere utilizzabili nella WebView: scegliere un altro metodo nel checkout.

La chiusura, il tasto Indietro o il passaggio in background non confermano un
pagamento. Il saldo WDK si legge automaticamente alla selezione dell’asset
e al ritorno dal checkout appena l’account è disponibile, poi ogni 15 secondi
mentre la schermata Compra è aperta, l’app è attiva e il wallet è sbloccato.
Questo rileva anche un accredito successivo alla prima lettura. Le richieste
non si sovrappongono; un errore conserva l’ultimo saldo noto e riprova dopo
30 secondi. Background, checkout aperto, blocco, cambio wallet/rete/asset e
chiusura della schermata interrompono le letture e scartano risposte obsolete.
WDK conserva il blocco automatico in background; il checkout viene rimosso
anche al cambio di wallet, account, asset, importo o rete.
Il pulsante «Aggiorna saldo reale» è stato rimosso.
L’aggiornamento avviene senza messaggi informativi ripetuti: la schermata
mostra il saldo e segnala soltanto eventuali errori di lettura.
Il riepilogo Home mantiene i precedenti dati dimostrativi.

`fiat.getAvailability()`, `fiat.quoteBuy({ asset, fiatAmountCents })`,
`fiat.createBuyUrl(quote)` e `fiat.getTransactionDetail(id)` sono esposti da
`useRothbitWallet`. Il checkout incorporato attuale non acquisisce un transaction
ID: la UI non interroga uno stato inventato. Quando è disponibile un ID reale,
la API restituisce solo lo stato normalizzato, senza conservare metadati cliente.

Il server accetta solo `POST /sign` autenticato, valida origine, percorso,
publishable key, catalogo asset/rete, importo, destinatario e parametri consentiti.
Rifiuta firme preesistenti, `allowedIpAddress` forniti dal client e parametri
duplicati. Il backend aggiunge `allowedIpAddress` come HMAC SHA256 dell’IP del
cliente, poi firma la query completa, aggiungendo `signature` per ultima.
Non riordina né ricodifica la query originale WDK. L’adattatore consente solo
questi due parametri aggiunti dal firmatario e verifica che il prefisso resti
identico all’URL originale. IP e Secret non vengono stampati nei log.
Il server
impone timeout, limite di body e limite globale di richieste. Nessun URL arbitrario,
seed o chiave privata è inviato al backend. `GET /health` richiede lo stesso token.

## Verifica locale del 4 ottobre 2026

Typecheck e 147 test superati; bundle WDK arm64/x86_64 rigenerato e APK debug
compilato. I test coprono firma e vincolo IP, preservazione dei byte firmati,
navigazione interna HTTPS, errori e chiusura senza conferma di pagamento.
APK installato e verificato sull’emulatore Android: sblocco, selezione BTC,
preventivo e schermata di accesso MoonPay dentro il processo Rothbit, senza
aprire il browser. Verificati il pulsante di ritorno e la rimozione del checkout
al passaggio in background; la chiusura non viene presentata come pagamento riuscito.
Non è stato completato un pagamento né verificato un accredito.

La diagnosi della precedente schermata «Signature check failed» ha rilevato
la risposta API `5_PARTNERS_IP_MISSING`: mancava `allowedIpAddress`.
Le credenziali locali sono rimaste invariate. Aggiungendo il parametro prima
della firma, l’API MoonPay `verify_widget_signature` restituisce HTTP 200
con `success: true` e il checkout sandbox reale carica senza quella schermata.

Nel server locale, `adb reverse` presenta solo un indirizzo loopback. Il server
sandbox legge l’IP pubblico corrente dalla risposta MoonPay di
`GET /v4/ip_address` e lo firma. Questa modalità è adatta all’emulatore o a un
dispositivo con la stessa uscita Internet del computer. Un dispositivo su rete
mobile o VPN diversa deve usare un backend remoto che osservi il suo IP reale.
Il fallback è vietato in production. Non si accettano IP arbitrari dal body
né header client non verificati. Un backend dietro CDN deve fornire
`getCustomerIp(request)` dalla propria configurazione proxy attendibile;
il server diretto usa l’indirizzo della connessione. Gli IP IPv6 vengono
normalizzati; gli IPv4 mappati in IPv6 tornano alla forma IPv4.

La precedente chiamata `getBalance` falliva con `ECONNREFUSED`: il provider
`testnet.hsmiths.com:53011` non era raggiungibile. La configurazione predefinita
usa ora Electrum TLS `electrum.blockstream.info:60002`; il genesis restituito
è quello della stessa Bitcoin testnet. La mainnet usa la porta 50002 e gli
endpoint Bitcoin impostati esplicitamente rimangono configurabili.
Il trasporto locale adatta i metodi socket richiesti da Electrum a Bare TLS
(`setTimeout`, `setKeepAlive`, `setNoDelay`) e attende il completamento della
connessione TLS. La verifica del certificato e del nome host resta attiva;
i client restano gestiti e chiusi dal manager WDK. I test coprono anche la
riconnessione e il timeout, senza modifiche globali alle dipendenze.
Verificato nella nuova build sull’emulatore: dopo lo sblocco e la selezione
Bitcoin, la lettura automatica completa `getBalance` e mostra il saldo
restituito dal provider, senza il precedente errore.
Un errore di rete non diventa un saldo zero o un pagamento riuscito.

## Vendita per euro

«Vendi per euro» usa `quoteSell()` e `sell()` del modulo WDK MoonPay. L’utente
inserisce la quantità di crypto; il preventivo mostra il ricavo stimato e le
commissioni MoonPay. Disponibilità, precisione, minimi e massimi provengono
dal catalogo di vendita (`isSellSupported`, `minSellAmount`, `maxSellAmount`),
separatamente dall’acquisto. Il catalogo sandbox verificato il 5 ottobre 2026
consente BTC Bitcoin testnet con precisione di 5 decimali; USDT su TRON è
vendibile ma escluso dalla sandbox. XAUT resta fuori dall’integrazione.

L’URL di vendita è generato da WDK con il wallet reale come indirizzo di
rimborso, importo bloccato, euro e un identificativo univoco per la vendita.
Il server `/sign` valida separatamente gli URL buy e sell. Aggiunge il vincolo
`allowedIpAddress` prima della firma HMAC SHA256 anche per sell: il checkout
sandbox reale ha restituito `5_PARTNERS_IP_MISSING` senza questo parametro.
Il SDK ufficiale `@moonpay/react-native-moonpay-sdk` 1.1.8 gestisce
gli eventi del checkout nella WebView. La modalità `legacy` conserva l’URL
WDK firmato; `mpSdk` viene incluso prima della firma per abilitare il flusso
integrato di vendita. Il SDK MoonPay non gestisce chiavi o firma blockchain.

Il checkout attuale può reindirizzare a `https://buy.moonpay.com/v2/sell`,
anche con chiavi test. Gli eventi di deposito sono ammessi da questo percorso
e dall'origine sell corrispondente all'ambiente; URL con credenziali, porte
non standard, origini esterne o il percorso buy vengono rifiutati. L'URL WDK
firmato iniziale viene conservato senza ricostruire la query.

La conferma del deposito copre la WebView in un pannello nativo scorrevole,
così destinatario, importo, commissione e pulsante d'invio restano accessibili.
Gli errori di preparazione vengono mostrati nel checkout. Se l'evento SDK
`onReady` non arriva entro 15 secondi, viene mostrato un avviso di collegamento
non attivo: la sola apertura del checkout non conferma la connessione SDK.

Il 7 ottobre 2026, l'ispezione in sola lettura del checkout nell'emulatore ha
mostrato `widgetSdkIntegratedOffRamp: true`, ma `allowedIframeAncestorUrls:
"none"`. Il widget caricato su `/v2/sell` usa internamente l'ambiente
`production` anche con chiavi test e blocca l'inizializzazione della
comunicazione se questa configurazione è assente o `none`. Un messaggio di
handshake di verifica ha ricevuto risposta dal SDK nativo; non è stato
richiesto né inviato alcun deposito. Per abilitare il percorso completo occorre
configurare gli URL autorizzati nel proprio account MoonPay e riaprire il
checkout. Questa configurazione del provider non si modifica nel repository.

I test `moonpay-sell-checkout.test.mjs` usano il SDK MoonPay installato per
verificare handshake, evento dopo il redirect, conferma visibile, risposta
con hash solo dopo l'approvazione, annullamento ed errori. Non costituiscono
una verifica di un deposito reale nel provider.

L’evento ufficiale `onInitiateDeposit` prepara una conferma nativa. Prima di
mostrare il deposito, il worklet verifica l’ordine attraverso
`getTransactionDetail(id, 'sell')`: stato `waitingForDeposit`, identificativo
esterno, wallet di rimborso, asset/rete, importo e scadenza. L’indirizzo di
deposito proviene dall’evento SDK e viene validato per la rete selezionata;
non viene ricavato da stringhe HTML o da un indirizzo statico. Eventi con tag,
asset, contratto o importi incompatibili vengono rifiutati.

Il 7 ottobre 2026 l’API dell’ordine aperto nell’emulatore ha restituito
`waitingForDeposit` con `quoteExpiresAt: null`. Questo valore non indica
un ordine scaduto. In questo caso la conferma nativa ha una validità locale
di 60 secondi, registrata nella sessione WDK insieme a importo in euro,
destinatario e commissione. All’invio si rilegge l’ordine e si confrontano
i dati approvati; scadenze esplicite scadute o malformate restano bloccate.
Quando l’API fornisce `depositWallet`, indirizzo e tag devono coincidere
con l’evento SDK. La verifica diagnostica è stata di sola lettura: nessuna
crypto inviata. I test coprono BTC e USDT con scadenza nulla, conferme
scadute o modificate e cambio dell’ordine prima dell’invio.

L’utente conferma destinatario completo, quantità e commissione massima.
BTC viene firmato localmente con WDK; prima del broadcast si controllano la
commissione effettiva e l’output destinato a MoonPay. USDT usa `transfer()`
GasFree sul contratto verificato, con `transferMaxFee` per operazione. Il saldo
deve coprire quantità e commissioni. Non viene eseguito alcun invio alla sola
apertura del checkout o alla ricezione dell’evento SDK.

Il worklet e un registro MMKV locale impediscono un secondo deposito per lo
stesso ordine. Il registro salva solo identificativi ed esiti, mai chiavi o
dati bancari; viene scritto prima dell’invio e resta bloccato anche quando
l’esito di rete è incerto. In questo caso non si ripete automaticamente il
deposito: si verificano ordine e cronologia del wallet. Un errore precedente
al broadcast durante la conferma è trattato conservativamente nello stesso
modo. La chiusura e il background annullano le conferme ancora pendenti.

Lo stato dell’ultimo ordine verificato viene conservato per wallet/account/
rete e ricontrollato all’apertura di Vendi dopo lo sblocco. Il polling usa
l’API MoonPay ogni 15 secondi in foreground e termina su `completed` o
`failed`. L’invio crypto e la chiusura del checkout non vengono mostrati come
accredito in euro riuscito. Dopo un riavvio si può monitorare l’ultimo ordine;
il flusso non riprende né ritenta automaticamente un deposito.

La verifica locale comprende typecheck, test di firma, disponibilità,
precisione, ordini scaduti/incompatibili, saldo, commissioni, output BTC,
trasferimenti GasFree, blocco wallet e protezione persistente dai doppi invii.
Un preventivo di vendita BTC è stato verificato contro l’API sandbox reale
tramite WDK. Il checkout firmato è stato aperto nel browser di verifica:
`POST /v3/verify_widget_signature` restituisce HTTP 200 e `success: true`,
e carica la schermata di accesso MoonPay. Build Android compilata e schermata
Vendi verificata nell’emulatore. Nessun deposito o accredito fiat è stato
eseguito dalla verifica; la conferma e l’invio sono coperti da test con account
WDK simulati, non da un pagamento completo nel servizio sandbox.

Fonti: [vendita WDK](https://docs.wdk.tether.io/sdk/fiat-modules/fiat-moonpay/guides/buy-and-sell/),
[invio BTC WDK](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-btc/guides/send-transactions/),
[limiti GasFree](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-tron-gasfree/guides/send-transactions/),
[parametri off-ramp](https://dev.moonpay.com/widget/off-ramp/customization/parameters),
[eventi SDK](https://dev.moonpay.com/widget/off-ramp/integration-methods/sdks/events),
[dati deposito](https://dev.moonpay.com/widget/on-ramp/integration-methods/sdks/event-properties),
[SDK React Native](https://dev.moonpay.com/widget/off-ramp/integration-methods/sdks/react-native).

## Verifica e produzione

`npm run check` esegue typecheck e test, inclusi precisione, rete, contratto
GasFree, indirizzo reale, limiti, wallet bloccato, cambio account, firma HMAC,
autenticazione, richieste eccessive e parametri non consentiti.
`npm run bundle:wdk` rigenera il worklet per Android arm64 e x86_64.

Con le credenziali sandbox completare sul dispositivo: creazione e conferma
backup, importazione, sblocco, preventivo per ogni asset disponibile, checkout,
annullamento, ritorno, nuovo sblocco e lettura del saldo. Verificare anche errori
di rete e pressioni ripetute. Nessun acquisto reale fa parte delle verifiche.

La produzione richiede scelta esplicita `production`, chiave `pk_live_…`,
Secret live, wallet mainnet e provider GasFree mainnet. Il server fornito ascolta
solo su loopback. Un deployment pubblico richiede HTTPS, autenticazione utente,
sessioni revocabili, limiti per utente e verifica del destinatario rispetto
all'account autenticato. Il token condiviso locale non è autenticazione utente
né dimostra la proprietà del destinatario. Quella parte va implementata prima
di distribuire il servizio pubblico.

Fonti ufficiali: [configurazione WDK MoonPay](https://docs.wdk.tether.io/sdk/fiat-modules/fiat-moonpay/configuration/),
[API WDK](https://docs.wdk.tether.io/sdk/fiat-modules/fiat-moonpay/api-reference/),
[repository Tether](https://github.com/tetherto/wdk-protocol-fiat-moonpay).

Fonti MoonPay: [firma URL](https://dev.moonpay.com/widget/on-ramp/customization/url-signing),
[vincolo IP](https://dev.moonpay.com/widget/on-ramp/customization/ip-matching),
[checkout mobile](https://dev.moonpay.com/widget/on-ramp/integration-methods/sdks/react-native).
