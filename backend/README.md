# Servizi wallet: Ethereum L1 ed ERC-4337

Il proxy attivo è `ethereumProxy.mjs`. Le UserOperation vengono derivate e
firmate dal modulo ufficiale WDK sul dispositivo. Il server custodisce soltanto
la chiave Pimlico e inoltra JSON-RPC verso l’upstream fisso della rete scelta.
La configurazione incompleta disabilita Ethereum; Bitcoin resta indipendente.

## Configurazione e avvio

```sh
npm run ethereum:setup
# Completare .env.ethereum nell’editor.
npm run ethereum:check
npm run ethereum:server
```

Usare `.env.ethereum.example` come riferimento. Sono obbligatori RPC HTTPS,
chiave Pimlico, indirizzo paymaster verificato e token di accesso al proxy di
almeno 32 caratteri. `ETHEREUM_CHAIN_ID` ammette soltanto 1 o 11155111, default
Sepolia. Mainnet fissa il contratto USDT ufficiale; Sepolia richiede
`ETHEREUM_TEST_USDT_ADDRESS`, token di test con sei decimali verificato e
supportato dal paymaster. Non usare indirizzi inventati.

`/config` e `/health` richiedono `Authorization: Bearer …`, come
`/pimlico/bundler` e `/pimlico/paymaster`. La configurazione pubblica non
contiene la chiave Pimlico. Il controllo verifica chain ID RPC, EntryPoint v0.7,
bytecode dei contratti, decimali USDT, catalogo e paymaster restituito dalle
quote Pimlico. Il risultato viene conservato per 30 secondi.

Le richieste JSON-RPC sono singole, limitate a 128 KiB, ai metodi autorizzati e
alla rete/token configurati. Timeout 15 secondi, massimo 16 richieste simultanee
e 180 richieste al minuto sul servizio. Il proxy non accetta upstream arbitrari,
redirect o cambi di token tramite contesto paymaster. Non è un sistema di
sessioni per produzione: per un servizio pubblico integrare autenticazione
utente e gestione delle credenziali. Il token Expo è pubblico al client.

`npm start` prepara e collega via ADB il servizio locale se configurato. Il
client riceve `EXPO_PUBLIC_ETHEREUM_PROXY_URL` e
`EXPO_PUBLIC_ETHEREUM_ACCESS_TOKEN`. RPC EVM e deployment immobiliari sono
configurati in `walletConfig.ethereum`; ogni pool richiede indirizzo, categoria
esatta e blocco di deployment verificati. Nessun deployment è incluso.

La firma URL [MoonPay](MOONPAY.md) resta un servizio separato. Per limiti e
verifiche effettuate vedere [il rapporto di migrazione](../docs/ETHEREUM-MIGRATION.md).

## Procedura legacy: collegare GasFree TRON

> Il resto della guida conserva configurazione, comandi e fonti del proxy
> TRON/GasFree ancora presente. Non configura Ethereum o Sepolia e non
> dimostra l’integrazione ERC-4337. Le procedure non sono il nuovo percorso di produzione.

Questo server usa API Key e Secret del progetto GasFree per accedere al
servizio. Il wallet continua a creare e firmare le operazioni sul dispositivo.
Il server non riceve le parole di recupero o le chiavi private.

## Configurazione locale legacy

`npm start` e `npm run android` gestiscono avvio del proxy, verifica dei provider
e collegamento ADB automaticamente tramite `scripts/start-dev.mjs`. Dopo aver
configurato le credenziali come segue, non serve un terminale separato per GasFree.
`npm run dev:services` ripristina anche il servizio per una sessione Expo già aperta.
Il proxy resta attivo alla chiusura di Expo; i successivi avvii lo riutilizzano.
La configurazione locale passa a Expo un indirizzo provider ottenuto da una
risposta autenticata, senza inventare indirizzi o richiedere una seconda scoperta
nel dispositivo. Un backend remoto HTTPS viene verificato e conservato.

1. Nella cartella principale eseguire `npm run gasfree:setup`.
   Crea `.env.gasfree` senza sovrascrivere un file esistente.
2. Aprire `.env.gasfree` nell'editor e compilare soltanto:

   ```dotenv
   GASFREE_API_KEY=la_tua_api_key
   GASFREE_API_SECRET=il_tuo_secret
   ```

   Non inviare questi valori in chat. Se contengono `#` o spazi, racchiuderli
   tra virgolette nel file. Lasciare il token del proxy generato dal setup.
3. Il default è `GASFREE_NETWORK=testnet`, cioè TRON Nile per le prove.
   Le credenziali devono essere abilitate per la rete selezionata nel portale.
   Se il progetto GasFree è abilitato soltanto per mainnet, il controllo di
   accesso può essere eseguito impostando `mainnet`: è una lettura e non invia
   fondi. La rete del wallet deve poi coincidere con quella del server.
4. Eseguire `npm run gasfree:check`. Verifica una richiesta autenticata per
   ottenere l'elenco provider; non crea wallet e non trasferisce fondi.
   Stampa soltanto l'esito, la rete e il numero di provider.
5. Eseguire `npm start` o `npm run android`. Il server locale usa la porta 8787.
   `npm run gasfree:server` rimane disponibile per la diagnosi manuale.

Il file è escluso da Git e leggibile/scrivibile soltanto dal proprietario.
API Key e Secret non devono essere copiati in configurazioni Expo o frontend.

## Connessione del runtime legacy

Passare a `RothbitApp` o `RothbitWdkProvider` una configurazione ottenuta dal
flusso di autenticazione dell'app:

```tsx
<RothbitApp
    network="testnet"
    walletConfig={{
        tron: {
            gasFreeProvider: 'http://127.0.0.1:8787/nile',
            proxyAccessToken: sessionToken
        }
    }}
/>
```

`sessionToken` indica il token di accesso al proxy, non il Secret GasFree.
Per una prova locale il suo valore è `GASFREE_PROXY_TOKEN` nel file del server.
Il comando di sviluppo lo passa automaticamente al runtime tramite Expo;
non usare il bundle di sviluppo come build distribuita. L'app attuale accetta questi parametri ma
non implementa una schermata di accesso o l'emissione delle sessioni.

Per Android connesso via USB, `adb reverse tcp:8787 tcp:8787` permette al
dispositivo di raggiungere il server del computer su localhost. Per l'emulatore
Android è disponibile anche `http://10.0.2.2:8787/nile`.
Per mainnet usare `network="mainnet"` e il prefisso `/tron` su entrambi i lati.
L'indirizzo del service provider viene verificato dal comando di avvio in sviluppo
e recuperato dal runtime quando non viene passato esplicitamente. Se il servizio
ne restituisce più di uno, configurare `EXPO_PUBLIC_GASFREE_SERVICE_PROVIDER` nello
sviluppo o `tron.serviceProvider` nella configurazione applicativa.

## Deployment legacy TRON

Il token condiviso e l'HTTP locale servono per lo sviluppo. Per distribuire
l'app occorrono un server HTTPS e un sistema di sessioni utente con revoca e
limiti per utente; questa emissione delle sessioni non è implementata qui.
Conservare le credenziali in un secret store del server.
Un controllo di accesso riuscito non equivale a una transazione verificata sul dispositivo; le integrazioni legacy delle schermate sono descritte nel [README dell’app](../README.md).

Fonti: [specifiche Gasfree](https://docs.gasfree.io/),
[configurazione WDK](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-tron-gasfree/configuration/).
