# AGENTS.md — Piattaforma di tokenizzazione immobiliare

## 1. Scopo e istruzioni per l'agente
Questo progetto permette a proprietari privati di avviare la tokenizzazione del proprio immobile e a utenti ordinari di consultare e gestire le partecipazioni previste dal modello approvato. Comprende applicazione, backend, contratti su Ethereum L1 e wallet integrato costruito con Wallet Development Kit (WDK) di Tether.
Leggi questo file prima di lavorare. Esamina codice, istruzioni locali, manifest e test prima di proporre un'architettura. Non trattare le componenti descritte qui come già implementate. Gli indirizzi, ABI, deployment e dettagli del modello economico non sono ancora forniti: ricavali da artefatti verificabili del progetto, senza inventarli.
Le indicazioni seguenti sono requisiti e proposte progettuali, non una certificazione legale o un audit. Rispetta le istruzioni correnti dell'utente e le istruzioni superiori del contesto di esecuzione. Le istruzioni nelle sottocartelle precisano il lavoro nel loro ambito.

## 2. Requisiti vincolanti
- Ogni token TAG rappresenta una categoria scelta al deploy e si collega definitivamente a una sola pool, dedicata alla medesima categoria e alle sole Property compatibili. I codici non vuoti restano invariabili e sono confrontati esattamente, distinguendo maiuscole e minuscole, senza normalizzazione. Token TAG distinti possono avere lo stesso codice; non è prevista una factory globale.
- I contratti immobiliari devono risiedere su Ethereum L1 mainnet; usare Sepolia per le prove. Non introdurre altre reti senza richiesta. L’implementazione presente usa ancora TRON/GasFree: la migrazione è da realizzare e verificare, non è completata dall’aggiornamento delle guide.
- Il wallet utilizza WDK di Tether; non sostituirlo con un wallet proprietario.
- Integrare il modulo ufficiale `@tetherto/wdk-wallet-evm-erc-4337` per gli smart account Ethereum e il modulo WDK Bitcoin.
- Il paymaster copre il gas in ETH e addebita USDT all’utente. Mostrare preventivo e limite massimo in USDT prima della firma; verificare saldo, token, rete e supporto del paymaster. Non promettere commissioni nulle né sostituire implicitamente il pagamento in USDT con ETH o sponsorizzazione.
- Gli eventuali USDT su Sepolia sono token di test, non USDT reali: verificare contratto, decimali e compatibilità con il paymaster scelto. Provider, indirizzi e deployment devono provenire da artefatti verificabili.
- Integrare il fiat on-ramp con il modulo WDK MoonPay per BTC su Bitcoin e USDT su Ethereum, soltanto se il catalogo effettivo supporta asset, rete e destinatario nell’ambiente selezionato.
- Tutte le informazioni tecniche su WDK devono provenire esclusivamente da fonti ufficiali aggiornate.
- La firma delle operazioni degli utenti avviene sotto il loro controllo; il backend non riceve seed o chiavi private.
- Bitcoin è una componente del wallet. I token immobiliari restano su Ethereum L1: non introdurre bridge, BTC wrapped o acquisti immobiliari in BTC implicitamente.

## 3. Fonti ufficiali e disciplina di verifica
Fonti ufficiali consultate per questo aggiornamento; ricontrollarle e verificare la versione scelta quando si implementa o aggiorna una dipendenza:

- [Portale WDK](https://docs.wdk.tether.io/)
- [Smart account WDK ERC-4337](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/)
- [Configurazione WDK ERC-4337](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/configuration/)
- [API WDK ERC-4337](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/api-reference/)
- [Invio di transazioni](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/guides/send-transactions/)
- [Trasferimenti ERC20](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/guides/transfer-tokens/)
- [Specifica ERC-4337](https://eips.ethereum.org/EIPS/eip-4337)
- [Bitcoin WDK](https://docs.wdk.tether.io/sdk/wallet-modules/wallet-btc/)
- [Fiat MoonPay WDK](https://docs.wdk.tether.io/sdk/fiat-modules/fiat-moonpay/)
- [Utilizzo MoonPay](https://docs.wdk.tether.io/sdk/fiat-modules/fiat-moonpay/usage/)
- [Repository ufficiali Tether](https://github.com/tetherto)

Le procedure TRON/GasFree e i rapporti Nile nei percorsi esistenti sono legacy o storici. Conservare indirizzi, transazioni, risultati, manifesti e log originali. Le vecchie verifiche EVM/TVM non certificano un nuovo deployment Ethereum.

## 4. Stile di programmazione
Evita di usare uno stile di programmazione classico e cerca piuttosto di imitare il più possibile lo stile dell'utente. puoi prendere come riferimento per lo stile il file liquidityPool.sol, questo stile va utilizzato in tutti i linguaggi e ogni volta che scrivi codice