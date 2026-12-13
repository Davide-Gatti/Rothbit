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
