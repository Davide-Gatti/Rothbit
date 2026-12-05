# Scambio USDT ↔ TAG

Il flusso “Scambia” supporta USDT Ethereum ↔ Fondi per il deployment verificato
ITA03A su Sepolia. Gli importi sono quantità di token con massimo sei decimali.
USDT su Sepolia è il token di test indicato nel manifest del deployment.

Il controller `runtime/fundSwap.ts` riutilizza `readLiquiditySnapshot`: rete,
collegamenti, categoria esatta, decimali, backing, saldi, allowance e riserve
sono verificati sullo stesso blocco. La formula replica le operazioni uint256
del contratto, commissione pool 0,5% compresa. Il minimo ricevuto è l’uscita
arrotondata per difetto meno una tolleranza dello 0,5%, anch’essa per difetto.

Il preventivo dura 60 secondi. La conferma ricontrolla saldo in ingresso,
USDT per importo e limite gas, allowance, preventivo WDK e minimo ricevuto.
La vendita richiede USDT già disponibili per il gas. Le approvazioni mancanti
sono limitate all’importo; un’allowance positiva insufficiente viene prima
azzerata nello stesso batch WDK dello swap. Il limite USDT viene passato
al runtime Ethereum esistente, che condivide il blocco persistente del nonce.

Il diario `fund-swap:v1:` conserva separatamente ciascuno smart account.
Un’operazione con esito incerto viene riconciliata senza reinvio automatico.
Una conferma canonica e un evento `Swapped` della pool, account, direzione,
input e minimo approvati sono necessari per mostrare i token ricevuti e
aggiornare saldi, fondi e liquidità. Un esito senza hash resta da verificare;
non può essere cancellato per autorizzare un reinvio.

Verifiche:

```sh
npm run typecheck
node --test tests/fund-swap*.test.mjs tests/property-conversion*.test.mjs tests/swap-*.test.mjs
npm test
npx expo export --platform android --output-dir /tmp/rothbit-fund-swap-export
```

Per il fork locale, esportare `FUND_SWAP_FORK_RPC_URL` con un RPC Sepolia
verificato, poi eseguire nella cartella `contracts`:

```sh
forge test --match-path test/fundSwapFork.t.sol -vv
```

La prova carica i contratti esistenti nel fork, assegna saldi esclusivamente
nella VM locale, aggiunge liquidità locale e verifica entrambi i versi,
eventi, formula, consumo delle allowance e rifiuto sotto il minimo.
Senza variabile RPC viene saltata. Non invia transazioni alla rete pubblica.
Questa prova verifica il contratto distribuito; l’invio WDK con paymaster
reale richiede separatamente un dispositivo con wallet sbloccato.

Riferimento ufficiale WDK per batch e `transactionMaxFee`:
https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/guides/send-transactions/

Sotto l’uscita prevista, Price Impact confronta l’uscita effettiva stimata con
quella al prezzo spot iniziale (`amountIn × reserveOut / reserveIn`), includendo
la commissione pool. Il calcolo segue la definizione di differenza fra prezzo
spot ed esecuzione dell’[SDK Uniswap](https://github.com/Uniswap/v3-sdk/blob/main/src/entities/trade.ts).
Il delta è `(reserveUSDT × tagSupply / (reserveTAG × tagValue) − 1) × 100`:
prezzo USDT per TAG della pool rispetto al valore intrinseco per TAG.
La freccia mostra il delta attuale e quello previsto con le riserve dopo lo
swap, che includono l’intero input e sottraggono l’output stimato. Tutti i
rapporti sono calcolati con bigint; solo la visualizzazione arrotonda a due
decimali. In assenza di valore intrinseco verificabile, il delta mostra `—`.

## USDT → singolo immobile

La selezione USDT Ethereum → Immobiliare / Singolo immobile usa gli stessi
componenti, preventivo, pulsante ed esito degli altri swap. L’indirizzo deve
essere autorizzato e depositato nella pool ITA03A verificata. Rete, categoria
esatta, collegamenti, decimali, riserve, allowance, NAV e collaterale vengono
letti allo stesso blocco; non occorre possedere TAG prima dello swap.

Il batch WDK contiene approvazioni USDT eventualmente azzerate, `swap`,
approvazione limitata alla commissione TAG di riscatto (eventualmente
azzerata) e `TAGtoProperty`. Per evitare che il secondo passaggio consumi TAG
precedentemente posseduti, la quantità riscattata è fissata al minimo TAG
garantito dal primo swap: uscita stimata × 995 / 1000, per difetto. È anche
il minimo passato a `swap`; una minore uscita annulla l’intero batch.

L’uscita immobiliare mostrata viene calcolata su questa quantità garantita,
con la commissione di riscatto dello 0,2% e gli arrotondamenti del contratto.
Il minimo Property aggiunge la protezione dello 0,5% sulle unità Property.
Le quote immobiliari sono visualizzate in EUR come nella conversione
fondo → immobile. La commissione di rete è unica per il batch, preventivata
e limitata in USDT; il saldo richiesto comprende input e commissione massima.

I TAG acquistati oltre il minimo riscattato restano liberi nel wallet.
Il preventivo mostra anche le quote fondo aggiuntive stimate; l’esito
registra sia le quote immobiliari effettivamente ricevute sia i TAG residui.
Questi ultimi non sono compresi nel solo controvalore EUR dell’immobile.
Il delta finale della pool considera anche commissione TAG, riduzione della
supply e nuovo valore intrinseco dopo il riscatto.

La conferma richiede `Swapped` seguito da `TAGConvertedToProperty` nella
stessa UserOperation canonica, con pool, account, immobile, input, fee e
minimi corretti. Il diario conserva entrambe le quantità e si riconcilia
senza reinvio automatico. La suite fork verifica anche che un riscatto
fallito annulli swap e approvazioni, preservando tutti i saldi iniziali.
Nessun contratto di produzione viene modificato o distribuito.

## Singolo immobile → USDT

Il percorso inverso usa il medesimo controller e gli stessi componenti.
L’importo immobiliare resta espresso in EUR, con due decimali come nel flusso
immobile → fondo; il cambio pubblico già usato dal wallet determina le unità
Property da depositare. La quantità Property approvata viene poi fissata nel
preventivo. L’uscita è in USDT, con controvalore EUR, price impact e delta.

Le letture Property, allowance, NAV e riserve avvengono allo stesso blocco.
La stima segue `propertyToTAG`, inclusi fee 0,2%, arrotondamenti e variazione
aggregata del collaterale. La vendita usa i TAG netti stimati × 995 / 1000,
arrotondati per difetto, e le riserve TAG dopo l’aggiunta della fee di deposito.
Il minimo USDT è l’uscita dello swap × 995 / 1000. La commissione swap è 0,5%.
I TAG emessi in più restano nel wallet e vengono riportati nel preventivo e
nell’esito. Gli USDT del gas devono essere già disponibili prima della vendita.

`propertyToTAG` non dispone di un minimo TAG on-chain. Per questo il batch
include `PropertySwapBalanceGuard.checkpoint(TAG)` prima del deposito e
`requireIncrease(TAG, TAGDaVendere)` prima della vendita. Il controllo usa
solo l’aumento del saldo del chiamante: non custodisce o trasferisce fondi,
non ha owner e non consente a un altro account di consumare il checkpoint.
Se i TAG nuovi sono insufficienti, l’intero batch si annulla anche quando
l’account possiede già molti TAG. L’allowance Property è limitata al deposito,
quella TAG alla vendita; gli azzeramenti necessari fanno parte del batch.

Il risultato richiede tre eventi nella stessa ricevuta canonica, in ordine:
`PropertyConvertedToTAG`, `BalanceIncreaseChecked`, `Swapped`. Account,
Property, guard, token, importi e minimo devono corrispondere al preventivo.
Il diario mantiene la protezione dai reinvii, il blocco del nonce condiviso
e la riconciliazione dopo il riavvio.

### Attivazione del contratto di controllo

Il controllo è distribuito e verificato su Sepolia all’indirizzo
`0x67930be33e3024450A8661e9E38882D2139355Ca`, blocco `11928084`.
La transazione è `0xcd86bacf43971b98e938e2e981e00c15d7616fd182a1620725e4c49e9ba037d2`.
Ricevuta canonica con due conferme, sorgente e bytecode sono verificati;
gli artefatti pubblici sono in
`contracts/deployments/ethereum/sepolia/ITA03A/property-swap-guard/`.
`runtime/propertySwapGuardDeployment.ts` contiene il descrittore verificato
che abilita la vendita. Il deployment riguarda solo il nuovo controllo,
senza aggiornare pool o TAG. Mainnet resta disabilitata.

Nell’app ricaricata selezionare Scambia → Immobiliare → Singolo immobile,
scegliere un immobile posseduto e USDT su Ethereum come destinazione.
L’importo è in EUR; il preventivo mostra uscita e minimo in USDT e commissioni.
Occorre un saldo USDT di test già disponibile
per il gas e liquidità sufficiente nella pool. L’invio completo da dispositivo
con wallet sbloccato e paymaster reale resta da verificare separatamente.

Il piano originale, conservato come preparazione storica, è in
`contracts/verification/property-swap-guard/plan.json`. Il controllo RPC
precedente al deployment si esegueva con:

```sh
node scripts/check-property-swap-guard.mjs
```

Il deployment pubblico Sepolia è stato eseguito con:

```sh
node contracts/scripts/deploy-property-swap-guard.mjs --broadcast
```

Lo script verifica piano, sorgente, bytecode, rete, account, nonce, costo massimo,
ricevuta e due conferme canoniche. Salva il journal prima del broadcast;
un esito incerto blocca un nuovo invio. Dopo la verifica del runtime genera
manifest, ricevuta e artefatti pubblici e aggiorna il descrittore usato dall’app.
Occorre quindi ricompilare o ricaricare l’app per acquisire il descrittore.
Il costo indicato nel piano è in ETH di test e resta soggetto alle fee di rete;
lo script interrompe il deployment oltre il limite proposto.

Verifiche aggiuntive:

```sh
node --test tests/fund-swap*.test.mjs tests/usdt-property-state.test.mjs
# Nella cartella contracts:
forge test --match-path test/propertySwapBalanceGuard.t.sol -vv
FUND_SWAP_FORK_RPC_URL=... forge test --match-path test/fundSwapFork.t.sol -vv
```

I test fork distribuiscono il guard solo nella VM locale e verificano i due
versi, la conservazione dei TAG preesistenti, un’emissione minore dopo il
preventivo e il rollback completo in caso di output USDT insufficiente.
