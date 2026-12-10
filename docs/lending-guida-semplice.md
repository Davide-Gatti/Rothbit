# Capire il contratto di lending passo dopo passo

Il lending permette di depositare token e di chiedere token in prestito lasciando una garanzia. Qui puoi usare TAG e USDT. Chi presta può maturare interessi; chi prende in prestito deve restituire anche gli interessi.

Partiamo da zero. Prima seguiamo un esempio, poi colleghiamo ogni passaggio alle funzioni del codice.

Questa spiegazione riguarda i sorgenti del progetto. I numeri degli esempi non sono condizioni di un servizio già attivo né parametri di produzione.

## 1 Le parole da conoscere

| Parola nel codice | Significato semplice |
| --- | --- |
| `asset` | Il token scelto: TAG oppure USDT. |
| Pool di lending | Il contratto che raccoglie depositi e concede prestiti. |
| Riserva | I conti relativi a un solo token. Ci sono una riserva TAG e una riserva USDT. |
| Garanzia o collateral | I tuoi depositi, che il contratto usa per coprire i tuoi debiti. |
| Quote o shares | Numeri nel registro del contratto che indicano la tua parte dei depositi o dei debiti. |
| Liquidità o `cash` | I token che la riserva può inviare adesso. |
| Liquidazione | Un altro utente paga parte del tuo debito e riceve parte della tua garanzia. |

La pool di lending è separata dalla pool immobiliare di [liquidityPool.sol](../contracts/src/liquidityPool.sol). Il collegamento del TAG alla sua pool immobiliare resta quello esistente: il lending non lo sostituisce.

## 2 Un esempio completo

Per rendere i conti facili, supponiamo che il contratto valuti **1 TAG come 1 USD**. Usiamo LTV 50% e soglia di liquidazione 70%, come nella configurazione dei test. In questo primo esempio ignoriamo il tempo e gli arrotondamenti.

1. **Alice deposita 1.000 USDT.** Quei token diventano disponibili per i prestiti.
2. **Bob deposita 1.000 TAG.** Il contratto li considera una garanzia da 1.000 USD.
3. **Bob può avere un debito massimo di 500 USD.** È il 50% della garanzia.
4. **Bob chiede 400 USDT.** Il contratto gli invia 400 USDT presi dalla riserva USDT.
5. **Nella riserva USDT restano 600 USDT disponibili.** Alice conserva un credito da 1.000 USDT, ma 400 sono momentaneamente prestati a Bob.
6. **Bob rimborsa 400 USDT.** Senza tempo trascorso, il suo debito torna a zero.
7. **Bob può ritirare i suoi TAG.** Servono comunque abbastanza TAG disponibili nella relativa riserva.

Se passa del tempo, Bob deve rimborsare anche gli interessi. Gli interessi sul suo prestito USDT aumentano il credito dei lenders USDT, quindi quello di Alice nell'esempio. Il deposito TAG di Bob matura interessi se qualcuno prende TAG in prestito.

## 3 Dove si trovano le diverse parti

| File | Cosa contiene | Quando leggerlo |
| --- | --- | --- |
| [LendingPool.sol](../contracts/src/Lending/LendingPool.sol) | Il contratto `LendingPool`: depositi, prestiti, rimborsi, prelievi e liquidazioni. | Per seguire cosa succede quando un utente agisce. |
| [LendingAccounting.sol](../contracts/src/Lending/LendingAccounting.sol) | I calcoli di interessi, saldi, valore della garanzia e debiti. | Per capire come vengono calcolati i numeri. |
| [LendingStorage.sol](../contracts/src/Lending/LendingStorage.sol) | I dati salvati, i parametri e gli eventi. | Per capire cosa il contratto ricorda. |

Sono tre file, ma lavorano insieme attraverso l'ereditarietà: `LendingPool` usa il codice di `LendingAccounting`, che usa i dati di `LendingStorage`. I due contratti di base sono astratti: non si distribuiscono come tre pool separate.

## 4 Come leggere una funzione senza perdersi

In `LendingPool.sol` molte funzioni hanno tre blocchi:

1. **CHECKS:** controlla le condizioni, per esempio che il token sia supportato.
2. **EFFECTS:** aggiorna i conti interni.
3. **INTERACTIONS:** trasferisce i token chiamando il loro contratto.

`require(condizione, "messaggio")` significa: «Continua soltanto se questa condizione è vera». Se fallisce, l'intera operazione viene annullata, anche se alcune righe avevano già cambiato i conti. La commissione della transazione può comunque essere consumata.

`msg.sender` è l'indirizzo che sta chiamando il contratto. `nonReentrant` impedisce di rientrare nelle operazioni protette mentre una di esse è ancora in corso.

## 5 La configurazione iniziale

La funzione `initialize` configura una sola volta:

- gli indirizzi di USDT e TAG;
- il proprietario del contratto;
- i parametri di rischio TAG e USDT, in quest'ordine;
- il feed TAG/USD e la durata massima di validità del prezzo.

Controlla che i token siano contratti diversi e abbiano entrambi 6 decimali. Verifica anche il collegamento fra TAG e pool immobiliare e la corrispondenza esatta della categoria, distinguendo maiuscole e minuscole.

Il contratto è pensato per un **proxy**, cioè un indirizzo che conserva i dati e usa il codice di un'implementazione aggiornabile. L'inizializzazione deve avvenire insieme alla creazione del proxy. Il costruttore blocca l'inizializzazione diretta dell'implementazione.

I parametri di rischio sono fissati all’inizializzazione. Il proprietario della pool può sostituire il feed e impostare la validità dei prezzi. Tuttavia, chi controlla il `ProxyAdmin` può aggiornare il codice: questo potere va distinto dal ruolo di proprietario della pool.

## 6 Depositare con lend

`lend(asset, amount)` significa: «Deposito questa quantità di questo token».

Prima serve un'autorizzazione sul contratto del token, chiamata `approve`, che permetta alla pool di prelevare l'importo dal tuo wallet. L'autorizzazione da sola non esegue il deposito.

La funzione:

1. accetta soltanto TAG o USDT e aggiorna gli interessi di entrambe le riserve;
2. verifica che l'importo sia positivo e che la riserva scelta non abbia deficit;
3. calcola le quote da assegnarti;
4. aumenta deposito registrato e liquidità disponibile;
5. trasferisce i token dal tuo wallet alla pool.

Il deposito diventa automaticamente garanzia. Non c'è un pulsante nel contratto per escluderlo dalle garanzie.

Entrambi i token hanno 6 decimali: **1 token = 1.000.000 unità minime**. Per depositare 100 token, l'importo passato al contratto è 100.000.000.

Inviare token direttamente all'indirizzo della pool non equivale a chiamare `lend`: non assegna quote e non aumenta le riserve contabili.

## 7 Perché il contratto usa le quote

Le quote permettono di distribuire gli interessi senza riscrivere il saldo di ogni utente.

Immagina che Alice abbia tutte le 1.000 quote della riserva USDT e che il credito totale dei lenders sia 1.000 USDT. Ogni quota corrisponde a 1 USDT.

Se maturano 20 USDT di interessi, il credito totale diventa 1.020 USDT. Alice ha ancora 1.000 quote, ma ora corrispondono a 1.020 USDT.

`depositBalance` converte le quote nel saldo attuale. `debtBalance` fa un calcolo simile per sapere quanto devi restituire. Queste quote sono registrazioni interne: non sono token che puoi trasferire liberamente dal wallet.

Per gestire i numeri interi, il contratto arrotonda: per esempio assegna le quote di deposito per difetto e calcola il saldo del debito per eccesso. Operazioni troppo piccole possono fallire.

## 8 Prendere in prestito con borrow

`borrow(asset, amount)` significa: «Voglio ricevere questi token e registrare un debito».

La funzione aggiorna gli interessi, verifica che ci sia liquidità, registra il nuovo debito e controlla che la garanzia copra **tutto il debito risultante**. Solo dopo invia i token.

Il limite è chiamato **LTV**. Con garanzia da 1.000 USD e LTV 50%, il debito totale consentito è 500 USD. Se devi già 400 USD, il margine è circa 100 USD, prima di ulteriori interessi o variazioni di valore.

Garanzie e debiti TAG e USDT vengono sommati in valore USD. Puoi quindi depositare TAG e prendere USDT, oppure depositare USDT e prendere TAG. I parametri delle due riserve possono essere diversi.

Un nuovo prestito è bloccato se esiste un deficit in una qualsiasi delle due riserve.

## 9 Come maturano gli interessi

`borrowRate` calcola il tasso annuo del prestito in base a quanta liquidità è utilizzata:

**utilizzo = debito della riserva / (liquidità disponibile + debito della riserva)**

Il tasso parte da `baseRate`. Sale con una prima pendenza, `slope1`, fino a `optimalUsage`; oltre quel punto si aggiunge la crescita prevista da `slope2`.

Nella configurazione dei test, il tasso base è 2%, l'utilizzo ottimale è 80%, la prima pendenza è 4% e la seconda è 50%. Con utilizzo 40%, il tasso annuo calcolato è 4%: 2% di base più metà della prima pendenza.

Con debito da 400 USDT, tasso 4% e un solo intervallo di 365 giorni, l'interesse è 16 USDT. Il debito diventa 416 USDT e il credito complessivo dei lenders aumenta di 16 USDT.

Il contratto usa interesse semplice per ogni intervallo fra aggiornamenti. All'aggiornamento gli interessi entrano nel capitale, quindi negli intervalli successivi maturano interessi anche su quel nuovo totale. Il tasso può cambiare: l'esempio non promette un rendimento fisso.

`supplyRate` mostra il tasso dei lenders rapportando gli interessi dei prestiti a tutti i crediti della riserva. Il codice non trattiene una commissione di protocollo.

Le letture `getReserve`, `depositBalance`, `debtBalance` e `accountData` includono gli interessi fino al momento della lettura. Non serve una transazione ogni secondo: le operazioni salvano gli aggiornamenti quando vengono eseguite. Le frazioni di interesse inferiori all'unità minima vengono conservate per gli aggiornamenti successivi.

## 10 Restituire il prestito con repay

`repay(asset, amount)` rimborsa il tuo debito nel token indicato. Se devi USDT, restituisci USDT; se devi TAG, restituisci TAG.

La funzione aggiorna gli interessi, riduce le quote di debito e incassa i token dal tuo wallet. Anche qui serve un'allowance sufficiente, cioè un'autorizzazione tramite `approve`.

L'importo è un massimo: il rimborso effettivo può essere inferiore per gli arrotondamenti o perché devi meno di quanto indicato. Il valore speciale `type(uint).max`, il massimo intero rappresentabile, significa «rimborsa tutto». Devi comunque avere saldo e autorizzazione sufficienti per il debito aggiornato.

`repay` agisce sul debito di chi chiama: non ha un parametro per rimborsare normalmente il debito di un altro utente.

## 11 Ritirare il deposito con withdraw

`withdraw(asset, amount)` ritira token dal tuo deposito e cancella le quote corrispondenti. `type(uint).max` richiede il saldo intero.

Servono due cose:

- **Liquidità:** la riserva deve avere abbastanza token disponibili.
- **Garanzia sufficiente:** se resti con un debito, il deposito rimasto deve mantenerti entro il limite LTV. Inoltre non devono esserci deficit nella pool.

Nell'esempio, Bob ha 1.000 TAG valutati 1.000 USD e deve 400 USDT. Con LTV 50%, deve mantenere almeno 800 USD di garanzia. Può ritirare al massimo 200 TAG, ipotizzando valore invariato, nessun interesse e liquidità sufficiente.

Alice, invece, ha un credito da 1.000 USDT ma può ritirarne soltanto 600 finché gli altri 400 sono prestati. Il saldo del deposito e la disponibilità immediata sono due numeri diversi.

## 12 Capire quando una posizione diventa liquidabile

Il codice distingue due limiti:

| Parametro | A cosa serve nell'esempio |
| --- | --- |
| LTV 50% | Con garanzia da 1.000 USD permette un debito fino a 500 USD per nuovi prestiti o prelievi con debito residuo. |
| Soglia di liquidazione 70% | La stessa garanzia sostiene 700 USD nel calcolo che decide se altri possono liquidarti. |

`accountData` restituisce tre numeri: limite totale del prestito (`capacity`), debito totale (`debt`) e **health factor**, cioè il rapporto fra garanzia pesata con le soglie di liquidazione e debito.

Con garanzia da 1.000 USD, soglia 70% e debito da 400 USD, l'health factor è 700 / 400 = **1,75**.

Se il valore della garanzia scende a 500 USD e il debito resta 400 USD, diventa 350 / 400 = **0,875**. La posizione è liquidabile perché il rapporto è inferiore a 1.

Nel codice 1 è scritto `1e18`, cioè 1 seguito da 18 zeri. Esattamente 1 non consente la liquidazione; sotto 1 sì. Senza debito il contratto restituisce il massimo intero come valore convenzionale.

Superare l'LTV non fa scattare subito la liquidazione: può però impedire nuovi prestiti e prelievi finché non riduci il debito o aumenti la garanzia.

## 13 Cosa succede durante una liquidazione

`liquidate(user, debtAsset, collateralAsset, maxRepay, minCollateralShares)` permette a un altro utente di:

1. scegliere la posizione, il token del debito e quello della garanzia;
2. pagare parte del debito con i propri token;
3. ricevere quote della garanzia, includendo il bonus previsto.

Chiunque può chiamarla quando l'health factor è sotto 1, ma non puoi liquidare te stesso. Il pagamento è limitato dal massimo scelto, dal `closeFactor` della riserva del debito e dalla garanzia disponibile.

Con bonus 5%, un rimborso da 100 USD dà diritto indicativamente a 105 USD di garanzia, nei limiti disponibili e con gli arrotondamenti del codice. Il bonus dipende dal token scelto come garanzia.

Il liquidatore riceve **quote interne**, non un invio immediato dei token di garanzia. Per ritirarli dovrà chiamare `withdraw`, rispettando liquidità e limiti della propria posizione.

`minCollateralShares` indica il minimo di quote accettato dal liquidatore. Non indica il minimo di TAG o USDT. Se il rimborso raggiunge il limite coperto dalla garanzia scelta, il contratto trasferisce tutte le relative quote, compresi i piccoli residui di arrotondamento.

## 14 Se la garanzia finisce prima del debito

Dopo una liquidazione, se l'utente non ha più quote di deposito né TAG né USDT, il debito rimasto viene spostato in `deficit`. Da quel momento quella parte non produce più interessi.

Il deficit rappresenta un buco nei conti: i lenders conservano il credito registrato, ma mancano token per coprirlo interamente.

Finché c'è deficit:

- la riserva interessata non accetta nuovi depositi;
- tutta la pool blocca nuovi prestiti e prelievi che lascerebbero un debito;
- chi non ha debiti può ancora ritirare, entro la liquidità disponibile;
- restano possibili rimborsi e versamenti per coprire il deficit.

`coverDeficit(asset, amount)` versa volontariamente token per ridurre quel buco. Chi versa non riceve quote. Anche qui `type(uint).max` chiede di coprire tutto il deficit della riserva scelta.

## 15 Come leggere i conti della riserva

In `Reserve` trovi questa relazione, espressa in quantità del singolo token:

**lent = cash + borrowed + deficit**

| Campo | Significato |
| --- | --- |
| `lent` | Quanto spetta complessivamente ai lenders, inclusi gli interessi. |
| `cash` | Quanto è disponibile adesso. |
| `borrowed` | Debito ancora attivo che produce interessi. |
| `deficit` | Debito senza garanzia, separato da quello attivo. |
| `lendShares` | Totale delle quote di deposito. |
| `debtShares` | Totale delle quote di debito. |
| `updated` | Momento dell'ultimo aggiornamento salvato. |

Subito dopo il prestito dell'esempio: **1.000 = 600 + 400 + 0**, nella riserva USDT.

Gli interessi aumentano `lent` e `borrowed` insieme. Quando il debitore paga, `borrowed` diminuisce e `cash` aumenta. Coprire un deficit riduce `deficit` e aumenta `cash`.

## 16 Da dove arrivano valori e percentuali

USDT viene valutato sempre 1 USD. Per TAG, il lending usa il prezzo TAG/USD pubblicato nell’oracolo. Se il prezzo pubblicato scende, la garanzia in TAG può valere meno e una posizione può diventare liquidabile.

Il prezzo manuale è valido per 48 ore. Alla scadenza, le operazioni che richiedono il prezzo TAG riprendono dopo una nuova pubblicazione. Depositi, rimborsi, copertura dei deficit e prelievi senza debito possono proseguire secondo le regole della pool.

Le percentuali sono in **basis point**: 100 = 1%, 5.000 = 50%, 10.000 = 100%.

| Parametro | Valore nei test | Significato |
| --- | --- | --- |
| `ltv` | 5.000 = 50% | Limite per aumentare il debito o ritirare con debito residuo. |
| `threshold` | 7.000 = 70% | Soglia usata per la liquidazione. |
| `bonus` | 500 = 5% | Premio del liquidatore sulla garanzia scelta. |
| `closeFactor` | 10.000 = 100% | Percentuale massima del debito del token scelto liquidabile in una chiamata, salvo gli altri limiti. |
| `baseRate` | 200 = 2% | Tasso annuo di partenza. |
| `optimalUsage` | 8.000 = 80% | Punto in cui cambia la pendenza del tasso. |
| `slope1` | 400 = 4% | Incremento del tasso fino all'utilizzo ottimale. |
| `slope2` | 5.000 = 50% | Incremento ulteriore fino all'utilizzo completo. |

## 17 Un percorso per rileggere il codice

Ora apri i file in quest'ordine:

1. In `LendingStorage.sol`, rileggi `RiskConfig` e `Reserve`: sono le regole e i conti.
2. In `LendingPool.sol`, segui `lend`, `borrow`, `repay` e `withdraw` con Alice e Bob in mente.
3. In `LendingAccounting.sol`, leggi `depositBalance`, `debtBalance` e `accountData`: traducono i conti nella situazione di ogni utente.
4. Sempre lì, leggi `borrowRate`, `getReserve` e `updateReserve` per gli interessi.
5. Torna a `liquidate`, `transferCollateralShares` e `recordDeficit` per seguire una posizione in difficoltà.
6. Infine leggi `transferIn` e `transferOut`: controllano che i token trasferiti coincidano esattamente con gli importi previsti.

Gli eventi come `Supplied`, `Borrowed` e `Liquidated` sono registrazioni delle operazioni che applicazioni e strumenti possono leggere dalla blockchain.

Per vedere esempi eseguibili, apri [lending.t.sol](../contracts/test/lending.t.sol): `testBorrowBothDirections` prova prestiti nei due versi, `testInterestRepaymentWithdrawal` segue interessi e chiusura, `testCollateralLimits` prova i limiti e `testDeficitAndCover` segue deficit e copertura. Questi sono test locali e non attestano un deployment o un'integrazione wallet operativa.

Per i dettagli più compatti puoi passare alla [documentazione tecnica del lending](lending.md).
