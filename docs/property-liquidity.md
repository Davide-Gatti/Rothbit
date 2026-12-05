# Liquidità da un singolo immobile

La schermata Aggiungi permette di scegliere Fondi o Singolo immobile. Gli immobili provengono dal portafoglio verificato e devono appartenere alla categoria esatta di una pool supportata. La modalità immobiliare usa su Sepolia la pool e il PropertySwapBalanceGuard già distribuiti; gli USDT sono token di test.

Il campo Immobiliare EUR determina le unità Property da convertire. Il campo USDT determina la quantità Property necessaria ad abbinare al massimo gli USDT inseriti. La ricerca intera esplora prima le quantità inferiori e considera i salti dovuti agli arrotondamenti della commissione; se non può garantire il minimo entro 4096 intervalli, rifiuta il preventivo. Il preventivo fissa queste unità Property e rende utilizzabile il 99,5% dei TAG netti stimati. La conversione aggiorna NAV, supply e riserve TAG prima del calcolo delle quote, includendo la commissione di conversione dello 0,2% quando esiste supply TAG.

Il batch esegue checkpoint TAG, eventuali approvazioni Property, `propertyToTAG`, controllo dell’aumento TAG, eventuali approvazioni USDT/TAG e `addLiquidity`. Il controllo copre il massimo TAG autorizzato: i TAG precedenti restano nel wallet, insieme ai TAG nuovi non utilizzati. Gli USDT per deposito e gas devono già essere disponibili. Il riepilogo mostra una commissione di rete per il batch e il suo limite massimo; il Delta attuale usa le riserve precedenti alla conversione.

Il diario `liquidity:v1` conserva modalità, Property, unità fissate, guard, conversione stimata e residui. I record precedenti senza modalità mantengono il comportamento ordinario. Dopo il riavvio la conferma richiede ricevuta canonica e, nell’ordine, `PropertyConvertedToTAG`, `BalanceIncreaseChecked`, `LiquidityAdded` coerenti con quanto approvato. Deposito, commissione e residui effettivi vengono ricavati dagli eventi. La rimozione continua a restituire USDT e TAG.

Verifiche riproducibili:

- `npm run typecheck`
- `node tests/liquidity.test.mjs` e `node tests/liquidity-ui.test.mjs`
- `node tests/usdt-property-state.test.mjs`
- `npm test` (i test backend richiedono porte locali)
- Da `contracts`: `FUND_SWAP_FORK_RPC_URL=<RPC Sepolia> forge test --match-contract FundSwapForkTest --match-test test_forkPropertyLiquidity -vv`
- `npx expo export --platform android --output-dir /tmp/rothbit-property-liquidity-android`

I test fork scrivono solo sul fork locale e coprono deposito con zero TAG, conservazione dei TAG precedenti, ordine degli eventi e rollback di conversione, approvazioni e checkpoint in caso di errore. Non attestano una firma da dispositivo o un addebito del paymaster: queste prove richiedono separatamente l’app nativa e un wallet finanziato con gli USDT di test compatibili.
