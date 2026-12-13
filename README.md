# Rothbit Wallet

Wallet Android React Native con WDK di Tether, custodia sul dispositivo e worklet
BareKit. Il runtime attivo registra Bitcoin e Ethereum L1 ERC-4337 con Pimlico.
TAG e pool `ITA03A` sono deployati su Sepolia, senza Property; receipt,
bytecode e collegamenti verificati sono archiviati nel
[manifest Ethereum](contracts/deployments/ethereum/sepolia/ITA03A/manifest.json).
Nessun deployment mainnet è stato eseguito.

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
```

Le suite applicative usano upstream simulati; non certificano un invio reale
Pimlico. [Rapporto della migrazione](docs/ETHEREUM-MIGRATION.md),
[protezione della custodia](SECURITY.md), [contratti EVM](contracts/README.md).
Fonti verificate: [configurazione WDK](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/configuration/),
[API WDK](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/api-reference/),
[catalogo token Pimlico](https://docs.pimlico.io/references/paymaster/erc20-paymaster/endpoints/pimlico_getSupportedTokens).
