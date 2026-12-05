# Liquidità USDT / TAG

La schermata Monetizza usa il deployment ITA03A verificato su Sepolia. Gli USDT
sono token di test. Non sono configurate pool mainnet e non vengono creati
nuovi contratti dal frontend.

## Deposito e ritiro

Il deposito seleziona soltanto fondi TAG posseduti. L'utente inserisce un intero
in USDT oppure il valore intero in EUR del fondo. Il secondo importo è derivato
con aritmetica intera, senza il cambio fisso dimostrativo. Al primo deposito i
valori versati sono equivalenti al NAV del fondo; successivamente il rapporto
segue le riserve della pool. I TAG preesistenti da commissioni non partecipano
al calcolo delle prime quote emesse. Le 1.000 quote bloccate dal contratto e i
TAG già nelle riserve sono indicati nel preventivo iniziale.

Aggiungi apre un preventivo, Conferma aggiunta invia il batch delle eventuali
approvazioni e addLiquidity. Le approvazioni sono limitate ai massimi accettati;
un'allowance non nulla insufficiente viene prima azzerata. Il wallet deve
avere USDT sufficienti per il massimo deposito e la commissione massima.

Rimuovi seleziona una posizione dalla lettura diretta liquidity(account), anche
senza TAG liberi nel wallet. Il pulsante Rimuovi sotto il valore della posizione apre la selezione dell’importo.
Una barra orizzontale seleziona la percentuale da ritirare da 0% a 100%,
con incrementi di un punto percentuale e supporto ai controlli di accessibilità.
Continua apre il preventivo soltanto con un importo valido e dati aggiornati;
la selezione iniziale non richiede un preventivo né invia operazioni.
La conferma nel preventivo chiama removeLiquidity e restituisce
USDT e TAG. Serve un saldo USDT libero per le commissioni anche al ritiro.

I preventivi scadono dopo 60 secondi. I minimi applicano una tolleranza dello
0,5%. Le modifiche a account, rete, selezione e importi, la chiusura del riepilogo
o il passaggio in background invalidano il preventivo. Prima dell'invio vengono
ricontrollati riserve, saldi, allowance, minimi e commissioni. La firma resta
nel wallet WDK; il backend non firma operazioni dell'utente.

## Posizioni e conferme

Le riserve registrate vengono distinte dai saldi effettivi della pool. Tutte le
letture di uno snapshot usano un unico blocco recente e verificano i token e i
collegamenti del deployment. Anche la scoperta delle Property usa il primo blocco incluso (`latest`); i
saldi dei contratti già scoperti, dei TAG liberi, degli USDT liberi e della
posizione LP sono allineati allo stesso snapshot per il totale. Durante
l’allineamento resta visibile la valutazione precedente come non aggiornata. Gli aggiornamenti sono ogni 15 secondi quando
l'app è attiva, al ritorno in primo piano e dopo una conferma.

Il riepilogo e Liquidity Mining mostrano posizione attuale, token riscattabili,
valore stimato e quota della pool. Il totale del portafoglio comprende la
posizione senza contare nuovamente i token liberi.

Il ritiro mostra il rendimento totale stimato in EUR: valore attuale della
posizione + ritiri storici − versamenti storici. La percentuale semplice è
rapportata a tutti i versamenti, non è annualizzata e comprende anche i cicli
chiusi precedenti nella medesima pool. Non identifica soltanto gli interessi o
le commissioni della pool: include variazioni del NAV e del cambio ed è al lordo
delle commissioni di rete.

I versamenti e i ritiri sono ricostruiti dagli eventi LiquidityAdded e
LiquidityRemoved filtrati per pool e account dal deployment, ordinati per
blocco e indice. Le quote ricostruite devono coincidere con liquidity(account).
Il NAV TAG deriva da getValue/totalSupply al blocco dell'operazione (valore di
fine blocco); il cambio EUR deriva dall'ultima candela Bitfinex tEURUST di un
minuto già chiusa prima dell'operazione, con anzianità massima di 24 ore. Si
tratta di una stima storica, non del prezzo di esecuzione di una vendita dei TAG.
La fonte è la [API ufficiale Bitfinex](https://docs.bitfinex.com/reference/rest-public-candles).

La scansione viene salvata progressivamente, separata dai saldi correnti,
con paginazione adattiva ai limiti RPC. La prima ricostruzione può richiedere
tempo su provider con intervalli ridotti. Al ritorno vengono verificati il
blocco del checkpoint e i 64 blocchi recenti; una riorganizzazione del checkpoint
invalida lo storico. Senza dati completi, NAV archivio o cambio storico valido
compare uno stato di caricamento/indisponibilità, mai un rendimento fittizio.
Il riepilogo mantiene leggibili i token riscattabili anche durante la scansione.

Il diario liquidity:v1 condivide il blocco del nonce con gli altri flussi.
Pending e uncertain sopravvivono al riavvio e non permettono reinvii automatici.
La conferma richiede successo della UserOperation, ricevuta canonica ed evento
LiquidityAdded/LiquidityRemoved della pool e dell'account corretti, con quantità
coerenti con i limiti approvati. I risultati mostrati provengono dall'evento.
Timeout senza hash richiedono riconciliazione: il diario non viene cancellato
per consentire un nuovo invio potenzialmente duplicato.

## Verifiche

- `npm run typecheck`
- `npm test` (comprende i test del modello e del flusso UI di liquidità)
- Da `contracts`: `forge test --match-path 'test/liquidity*.t.sol' --summary`
- Fork opzionale: impostare `LIQUIDITY_FORK_RPC` con un RPC Sepolia e lanciare
  `forge test --match-path test/liquiditySepoliaFork.t.sol -vv` da `contracts`.

La prova su fork usa il blocco 11921546, corrispondente alla verifica delle riserve
del 15 ottobre 2026: totale quote zero e 11,741379 TAG da commissioni. Finanzia
soltanto un account di prova sulla fork locale, deposita, ritira il 50% e poi il
resto, verificando saldi e quote bloccate. Non invia transazioni alla rete pubblica
e non sostituisce una verifica del percorso WDK/paymaster nell'ambiente scelto.

Riferimento WDK ufficiale:
https://docs.wdk.tether.io/sdk/wallet-modules/wallet-evm-erc-4337/guides/send-transactions/
