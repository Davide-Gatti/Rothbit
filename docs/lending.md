# Lending TAG / USDT

`contracts/src/Lending/LendingPool.sol` contiene una lending pool indipendente dalla pool
immobiliare. I sorgenti nella cartella `contracts/src/Lending` sono divisi così:

- `LendingStorage.sol`: strutture, costanti, storage ed eventi.
- `LendingAccounting.sol`: letture, interessi e contabilità condivisa.
- `LendingPool.sol`: inizializzazione, operazioni utente e liquidazioni.

L’ereditarietà è `LendingStorage → LendingAccounting → LendingPool`. I primi due
contratti sono astratti: si distribuisce una sola implementazione `LendingPool`.
La separazione conserva ordine e tipi dello storage e l’interfaccia pubblica;
soltanto i membri necessari ai contratti derivati passano da `private` a `internal`.
Nei sorgenti Solidity i tipi condivisi si riferiscono a `LendingStorage.RiskConfig`
e `LendingStorage.Reserve`; la codifica ABI resta la stessa.

Il proxy trasparente deve chiamare `initialize` atomicamente con
indirizzi verificati e due `RiskConfig`, nell'ordine TAG e USDT. Entrambi i token
hanno 6 decimali. Il collegamento definitivo TAG → pool immobiliare non cambia.
Non sono inclusi un deployment o parametri economici di produzione.

Ogni configurazione specifica `ltv`, `threshold`, `bonus`, `closeFactor`,
`baseRate`, `optimalUsage`, `slope1`, `slope2`, tutti in basis point. I tassi sono
annuali. Le configurazioni non hanno setter; il proprietario del ProxyAdmin può
comunque cambiare il codice tramite upgrade. I valori usati nei test sono esempi.

`lend(asset, amount)` accredita quote interne non trasferibili, automaticamente
utilizzate come garanzia. `borrow` eroga il token scelto, `repay` riduce il debito e
`withdraw` restituisce depositi entro la liquidità disponibile. Gli importi sono
unità minime; `type(uint).max` chiude il rimborso o preleva l'intero deposito.
Non esistono deleghe. Entrambi i token producono interessi soltanto se prestati.

`getReserve`, `depositBalance`, `debtBalance` e `accountData` includono gli
interessi maturati al timestamp corrente. Il tasso è una curva a due pendenze
sull'utilizzo della riserva. Ogni aggiornamento applica interesse semplice per
l'intervallo trascorso, che diventa capitale nell'intervallo successivo. Le
frazioni inferiori all'unità minima sono conservate. Non viene trattenuta alcuna
commissione di protocollo. Le donazioni dirette non aumentano quote o riserve.
La relazione contabile per riserva è `lent = cash + borrowed + deficit`.

USDT vale sempre 1 USD; TAG è valutato tramite il rapporto fra valore totale
contabile e supply. Non sono prezzi di mercato né protezioni dal depeg USDT.
Il valore delle garanzie e dei debiti è aggregato fra entrambe le riserve.
`accountData` restituisce limite LTV, debito e health factor con scala 1e18;
senza debito quest'ultimo vale `type(uint).max`. I prelievi con debito residuo
devono rispettare LTV, anche se la posizione è ancora sopra la soglia di
liquidazione. Un prezzo TAG invalido impedisce valutazioni con esposizione TAG,
ma non impedisce depositi, rimborsi o coperture.

`liquidate(user, debtAsset, collateralAsset, maxRepay, minCollateralShares)` è
permissionless sotto health factor 1, esclude autoliquidazioni e rispetta il
close factor della riserva debitoria. Il bonus dipende dalla garanzia scelta.
Il liquidatore paga il token debitorio e riceve quote interne della garanzia:
il loro prelievo successivo richiede liquidità e solvibilità del liquidatore.
Il minimo è espresso in quote, non in token. Quando il rimborso raggiunge il
limite sostenibile dalla garanzia, ne trasferisce tutte le quote, incluso il
residuo di arrotondamento; rimborsi inferiori alla precisione del debito falliscono.

Quando tutte le quote di garanzia sono esaurite, il debito residuo diventa
deficit aggregato della relativa riserva e smette di produrre interessi.
Il deficit non cancella le pretese dei lenders. Blocca nuovi depositi nella
riserva interessata e prestiti/prelievi con debito in tutta la pool. I prelievi
senza debito restano possibili entro la liquidità disponibile: i lenders non
hanno garanzia di rimborso immediato o integrale durante un deficit.
`coverDeficit(asset, amount)` versa volontariamente fondi senza ricevere quote;
anche qui il massimo uint copre tutto il deficit. Non esiste un recupero
amministrativo dei token depositati.

Verifica locale: dalla cartella `contracts`, `forge test --match-contract
LendingTest -vv`, quindi `forge test --summary`. I mock locali non certificano
il comportamento di un deployment USDT reale. Per l'utilizzo nell'app occorre
un'integrazione WDK separata, non presente in questa modifica.
