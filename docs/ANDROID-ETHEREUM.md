# Ethereum nell'APK autonomo

L'APK 0.1.1 corregge l'avvio su Android 11, ma non include il collegamento al
proxy Ethereum. L'emulatore avviato con `npm run android` riceve invece la
configurazione tramite `scripts/start-dev.mjs` e usa ADB per raggiungere il
servizio locale. Il telefono senza computer richiede un servizio online.

## Servizio di prova privato

`render.yaml` prepara un servizio Node per Sepolia. Usa la porta assegnata
dall'hosting e ascolta su tutte le interfacce in quell'ambiente; l'avvio locale
mantiene il binding a `127.0.0.1`. `GET /ready` risponde soltanto con
`{ "ready": true }` senza chiamare provider o pubblicare configurazioni.
`/health`, `/config` e le operazioni Ethereum richiedono ancora il token.

Le variabili segrete non sono nel manifest: devono essere impostate nel
servizio usando i valori verificati di `.env.ethereum`. La chiave Pimlico resta
sul server; la firma e le chiavi del wallet restano nel dispositivo.
`ETHEREUM_DEPLOYMENT_MODE=private-test` impedisce l'avvio su mainnet.

Il token condiviso è destinato esclusivamente a questa prova privata su
Sepolia. Una distribuzione pubblica o mainnet richiede sessioni utente gestite
dal server, come indicato nella guida backend. Il controllo `/ready` è di sola
liveness: la compatibilità effettiva è verificata da `/health` autenticato.

La pubblicazione richiede un account di hosting collegato e una sorgente
pubblicabile autorizzata. La presenza del manifest non indica che il servizio
sia già online. Il piano di prova può sospendere il servizio quando inattivo;
la build concede fino a 60 secondi alla verifica iniziale.

Riferimenti: [Blueprint Render](https://render.com/docs/blueprint-spec),
[servizi web Render](https://render.com/docs/web-services).

## Build verificata

Dopo la pubblicazione, creare `.env.android` nella radice del progetto con
queste variabili:

```dotenv
EXPO_PUBLIC_WALLET_NETWORK=testnet
EXPO_PUBLIC_ETHEREUM_PROXY_URL=
EXPO_PUBLIC_ETHEREUM_ACCESS_TOKEN=
EXPO_PUBLIC_MOONPAY_API_KEY=
EXPO_PUBLIC_MOONPAY_ENVIRONMENT=sandbox
EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT=
EXPO_PUBLIC_MOONPAY_ACCESS_TOKEN=
```

Compilare l'indirizzo HTTPS e il token del proxy Ethereum, quindi i valori
dell'ambiente MoonPay sandbox indicati nella [guida MoonPay](ANDROID-MOONPAY.md).
Lasciare la chiave Pimlico e il segreto MoonPay nelle configurazioni dei servizi.

```sh
npm run apk:android
```

Il comando verifica l'accesso al servizio online, Sepolia, EntryPoint,
paymaster, token di test e decimali prima di compilare. Non accetta indirizzi
locali o dell'emulatore. L'assenza di configurazione interrompe la build:
non viene prodotto un nuovo APK apparentemente completo.

Solo le variabili pubbliche Ethereum e MoonPay previste sono incorporate. I file `.env`
locali non vengono caricati da Expo. Un digest della configurazione invalida
la cache Gradle e il bundle Metro viene rigenerato, anche quando cambia
soltanto l'indirizzo del servizio. Il risultato e il checksum sono in
`.expo/apk/`; gli APK precedenti restano disponibili.

La verifica finale deve includere il nuovo APK su Android 11, l'assenza
dell'errore di configurazione e l'accesso al backend remoto senza `adb reverse`.
La verifica locale dei provider non sostituisce questa prova.

L'APK dalla versione 0.1.3 richiede anche la configurazione MoonPay sandbox:
chiave pubblica, ambiente, endpoint HTTPS `/sign` e token di accesso.
Prima della build vengono verificati `/health` autenticato, rete, ambiente,
chiave pubblica e supporto IP matching. Il Secret MoonPay resta nel servizio.
Vedere [MoonPay su Android](ANDROID-MOONPAY.md).

## Stato della verifica — 17 ottobre 2026

La configurazione esistente in `.env.ethereum` ha superato il controllo reale
su Sepolia, senza inviare transazioni. TypeScript e 490 test sono passati.
Il processo ospitato è stato verificato sulla porta assegnata e il pacchetto
minimo del servizio supera i test anche separato dal resto del progetto.
La configurazione Gradle della cache ha superato `assembleRelease --dry-run`.

Il comando APK è stato provato senza `.env.android` e si è fermato prima
della compilazione, come previsto.

Dopo il collegamento Render e la conferma dello spazio `My Workspace`, il
servizio è stato pubblicato sul piano free a
`https://rothbit-ethereum-sepolia.onrender.com`. Il ramo dedicato
`deploy/ethereum-private-test` contiene soltanto il pacchetto minimo del
servizio, senza credenziali; il ramo principale e i file locali non sono stati
modificati dalla pubblicazione. Commit del servizio:
`b8d44f25125706dccca9c199ed073e5d5ecd6812`.

Render ha completato i sette test del pacchetto e il deploy risulta `live`.
La verifica HTTPS autenticata di `/health` ha confermato Sepolia, EntryPoint,
paymaster e token di test; `/config` senza autenticazione restituisce 401.
Le credenziali server sono impostate separatamente nelle variabili Render.

La build `npm run apk:android` ha prodotto
`.expo/apk/rothbit-wallet-testnet-0.1.2.apk`, versione 0.1.2, codice 3,
min SDK 29, ABI arm64-v8a e x86_64. SHA-256:
`5f33f6135fb23fd01310f6e7ff73cd83964b2ea9753d1da4563c0586418926db`.
La firma coincide con la versione 0.1.1, quindi l'APK si installa come
aggiornamento. Il bundle contiene endpoint e token di accesso previsti;
le chiavi private dei servizi controllate sono assenti sia in UTF-8 sia
in UTF-16LE.

L'aggiornamento è stato installato sull'emulatore Android 11 e avviato a
freddo. Dopo venti secondi l'app è attiva, la home è accessibile e non compare
l'errore di configurazione né la verifica Ethereum in corso. Durante questa
prova tutti gli inoltri ADB dell'emulatore sono stati rimossi e il processo
che li ricrea è stato sospeso e poi ripristinato. Non sono stati creati
wallet né inviate transazioni: questa verifica riguarda configurazione,
avvio e accesso remoto, non certifica le operazioni finanziarie.
