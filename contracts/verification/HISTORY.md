# Storico dei token e saldo medio

## Esecuzione

Da `contracts`, con il compilatore e le versioni di Foundry e Kontrol usate dal progetto, eseguire i controlli in cartelle separate per conservare i database già presenti.

```sh
work=$(mktemp -d)
FOUNDRY_PROFILE=formal forge test --offline --out "$work/formal" --cache-path "$work/formal-cache" \
    --match-path test/formal/History.t.sol --fuzz-runs 4096 --summary
forge test --offline --out "$work/out" --cache-path "$work/cache" \
    --match-path test/historyDifferential.t.sol --fuzz-runs 4096 --summary
forge test --offline --out "$work/out" --cache-path "$work/cache" \
    --match-path test/propertyFees.t.sol --summary
forge test --offline --out "$work/out" --cache-path "$work/cache" \
    --match-path test/historySequences.t.sol --summary
scripts/check-history-math.sh
scripts/formal.sh smoke
scripts/formal-history.sh
```

Per Z3 si può impostare `Z3` al percorso del binario. Il runner Kontrol usa 6 worker e un limite di 90 minuti per la chiamata al prover. Sono configurabili con `FORMAL_WORKERS` e `FORMAL_PROOF_TIMEOUT`. Lo smoke test è riutilizzabile finché gli hash dei suoi input coincidono.

La campagna conserva i sorgenti e gli artefatti nella cartella stampata sotto `verification/runs/`. Per riprendere la stessa copia dopo la compilazione, sostituire il percorso di esempio con quello reale.

```sh
scripts/formal-history.sh resume verification/runs/history-XXXXXXXX
```

Dopo modifiche ai contratti o alle specifiche iniziare una nuova campagna. Controllare `properties.txt`, `list.log` e `results.csv`. Il runner richiede che ogni proprietà selezionata risulti dimostrata. I timeout lasciano prove incomplete. Le funzioni ausiliarie e i setup non rientrano nel conteggio.

## Proprietà sul bytecode

Le tre suite in [History.t.sol](../test/formal/History.t.sol) eseguono il codice Solidity di produzione.

| Suite | Prove | Cosa si controlla |
| --- | ---: | --- |
| BalanceHistoryFormal | 14 | Creazione, aggiornamento e ricerca dei checkpoint, intervalli vuoti, additività, letture storiche, riporto, prestito e limite temporale |
| HistoryAverageFormal | 11 | Durata, arrotondamento dopo la somma, parole alte e basse, spostamenti tra wallet e custodia e periodo di 30 giorni |
| TokenFeeHistoryFormal | 15 | Trasferimenti, deleghe, rollback, emissioni, distruzioni, rivalutazione, ricerche recenti e lontane e confini temporali |

Il saldo registrato a un istante vale da quell'istante incluso. L'integrale usa l'intervallo `[from, to)` e conta unità minime per secondo. Più movimenti nello stesso secondo lasciano valido solo l'ultimo saldo. Il valore cumulativo è continuo al cambio di saldo. Al contrario, `feeTermsBefore(t)` cerca separatamente l'ultimo valore e l'ultima supply strettamente precedenti a `t`. Una nuova emissione al confine di un periodo non deve alterare il periodo chiuso.

Le prove di integrazione usano Property e TAG con la ConversionPool dietro proxy. Due prove impersonano esplicitamente la pool per esercitare gli hook di TAG su otto checkpoint e sul saldo massimo senza richiedere un collaterale irrealistico. La custodia viene modellata come seconda traccia. La suite ordinaria PropertyFees esercita anche l'integrazione con la custodia reale.

## Modello matematico

[history.smt2](lemmas/history.smt2) contiene undici verifiche indipendenti. Ciascuna richiede un dominio soddisfacibile e l'assenza di un controesempio, nell'ordine `sat`, `unsat`. Risultati mancanti, errori o `unknown` fanno fallire lo script. Kontrol non assume questi risultati come assiomi.

- Le prime quattro verifiche riguardano il prodotto ricostruito con due moduli, il riporto, il prestito e il limite superiore dell'accumulatore. Il passo induttivo assume un prefisso valido, un saldo a 256 bit e tempi non decrescenti entro 48 bit.
- La quinta e la sesta verificano la divisione di `high * 2^256 + low` e la capacità degli intermedi con durata positiva a 48 bit e risultato rappresentabile. La settima verifica la conservazione del saldo medio in un trasferimento simultaneo fra wallet e custodia.
- L'ottava dimostra il progresso della ricerca su una traccia ordinata usando il numero di checkpoint con timestamp minore o uguale all'istante richiesto. L'undicesima confronta il calcolo del punto medio con una somma a 257 bit.
- La nona verifica la stabilità del passato per scritture nello stesso secondo. La decima dimostra l'additività delle differenze su tre letture cumulative ordinate.

## Induzione sullo storico

[history-induction.smt2](lemmas/history-induction.smt2) contiene 14 controlli con coppie `sat`, `unsat`. Gli indici e le lunghezze sono interi simbolici. La dimostrazione per induzione si compone dei seguenti passi.

- Nello stato vuoto qualsiasi lettura restituisce zero. A ogni scrittura, per un indice arbitrario, il prefisso resta uguale all'area dei segmenti precedenti e gli istanti restano strettamente ordinati.
- Per un istante arbitrario `q`, il taglio `k` separa i checkpoint con tempo fino a `q` dagli altri. Il modello aggiorna gli array come in `record` e confronta la lettura con una regola indipendente. Un evento a `s` conserva il passato e da `s` in poi aggiunge il nuovo saldo per i secondi trascorsi. I cinque casi coprono la prima scrittura nulla o positiva, la sostituzione, l'aggiunta e il saldo invariato.
- La ricerca parte dall'intero array, restringe l'intervallo a ogni iterazione e all'uscita trova l'unico taglio valido. Per `upperLookupRecent` il primo pivot può essere qualsiasi indice valido, assumendo che la radice calcolata per lunghezze maggiori di cinque sia tra uno e la lunghezza. Per valore e supply si applica separatamente la regola di scrittura di Trace256. Cercare fino a `q` equivale a leggere prima di `q+1`. Il caso zero è gestito direttamente da Solidity.
- L'area tra due istanti resta compresa fra zero e il massimo saldo per la durata. Il controllo copre anche un evento interno all'intervallo.

L'induzione riguarda sequenze finite di lunghezza arbitraria nel modello, con tempi non decrescenti a 48 bit e saldi a 256 bit. Le ipotesi universali si applicano agli indici necessari a ciascun passo. La composizione dei passi è manuale. Restano esterni al modello l'esecuzione delle transazioni, il layout dello storage e la corrispondenza tra ogni evento ERC20 e le scritture effettuate.

## Media nel bytecode compilato

`scripts/check-history-math.sh` esegue anche [check-history-bytecode.py](../scripts/check-history-bytecode.py). Servono Python 3, Forge, Cast, il compilatore locale e Z3. Lo script ricompila offline in una cartella temporanea, stampa gli hash SHA-256 dei runtime e usa la mappa sorgente e l'AST per trovare la funzione interna in `PropertyFees`. Verifica anche il percorso ABI completo del [wrapper](harness/HistoryAverage.sol) con calldata canonica e senza ETH.

Per `B = 2^256`, con `S` somma esatta dei due integrali, il dominio è `1 <= d < 2^48` e `S < B*d`. Il risultato `r` deve soddisfare `r*d <= S < (r+1)*d`. Si assume gas sufficiente. Per la funzione interna si assumono il normale frame del chiamante, due puntatori validi alle coppie di parole e la durata corretta.

L'interprete simbolico specializzato segue gli opcode disassemblati da Cast. A ogni salto condizionato simbolico richiede a Z3 di dimostrare la condizione che evita il revert. Tratta la somma delle parole basse modulo B e richiede che gli altri prodotti e somme entrino in una parola. Verifica prima la ricostruzione della somma e poi generalizza le due parole risultanti. Usa quozienti e resti euclidei per le divisioni e una verifica separata della cancellazione del prodotto nei controlli di overflow. Un opcode non supportato sul percorso, una struttura inattesa o un risultato inconcludente fanno fallire il controllo.

La validità del risultato dipende dalla traduzione dell'interprete, dalla mappa sorgente e dal solver. Questa verifica è separata da Kontrol. Non copre la preparazione degli argomenti da parte di `PropertyFees` né identifica il codice pubblicato su una rete.

## Passi di scrittura e lettura nel bytecode

[check-history-steps.py](../scripts/check-history-steps.py) è eseguito da `scripts/check-history-math.sh`. Ricompila i tre contratti e ne controlla anche gli slot rilevanti. I casi sono percorsi di funzioni interne verificati con un interprete specializzato e Z3 a 256 bit. Lo stesso obbligo SMT può ricorrere in più contratti e viene risolto una sola volta nella stessa esecuzione.

| Percorsi | Per contratto | Contratti |
| --- | ---: | --- |
| Scrittura iniziale, sostituzione, saldo invariato e append | 5 | TAG, Property, PropertyFees |
| Estensione e differenza con e senza prestito | 3 | TAG, Property, PropertyFees |
| Ricerca del prefisso, due rami e due uscite | 4 | TAG, Property, PropertyFees |
| Ricerca binaria di Trace256 | 4 | TAG, Property |
| Scrittura Trace256, primo pivot, lettura esclusiva e registrazione del valore | 11 | TAG, Property |
| Collegamento del wallet a balanceIntegral e aggiornamenti ERC20 | 9 | TAG, Property |

Gli 84 percorsi includono due varianti di ciascuna operazione ERC20 fra emissione, distruzione, trasferimento e trasferimento a sé stessi, con importo nullo o positivo. L'interprete controlla le chiavi usate per gli hash, gli indirizzi delle letture e delle scritture, i valori scritti e gli argomenti delle chiamate interne. Per gli aggiornamenti ERC20 segue anche gli effetti delle scritture sui saldi e sulla supply prima della loro lettura. I saldi iniziali e la supply devono essere coerenti e l'operazione autorizzata e valida.

La verifica è modulare. Per esempio, nella prova di `record` si sostituisce `extend` con il risultato di due parole e si verifica separatamente il corpo di `extend`. I residui del prodotto usano il lemma aritmetico 1. La differenza delle due parole usa il lemma 3. La ricerca controlla l'inizializzazione, un passo per indici arbitrari e l'uscita. Il punto medio usa il lemma 11 e la terminazione deriva dal modello induttivo. La lunghezza è al massimo 2^48 per tracce ordinate con un solo punto per secondo. Il primo pivot di Trace256 usa il limite sulla radice descritto sopra.

Le condizioni di ogni salto sono proprietà da verificare. Ogni dominio deve essere soddisfacibile. Una formula con controesempio, un timeout, un salto inatteso o un opcode non supportato interrompe il controllo. Si assumono accessi allo storage senza collisioni, memoria libera iniziale a 128, stack e gas sufficienti e una normale convenzione di chiamata interna. La composizione dei risultati e la traduzione degli opcode restano da validare indipendentemente. Questi controlli non sono prove Kontrol.

## Custodia e sequenze lunghe

[history-custody.smt2](lemmas/history-custody.smt2) contiene sette controlli. Il saldo del contratto è ripartito fra depositi del beneficiario, depositi degli altri e trasferimenti senza accredito. Per ogni passaggio il modello confronta la somma delle aree di wallet e deposito con il totale spettante al beneficiario. Il calcolo della media usa una sola divisione sulla somma delle differenze. Si assume che il trasferimento effettivo corrisponda al movimento contabilizzato.

[historySequences.t.sol](../test/historySequences.t.sol) esegue per impostazione predefinita due test da 32 sequenze di 512 operazioni. Usa il proxy di PropertyFees, un pool di test e un collegamento DAO simulato senza mandato attivo. Controlla dopo ogni passo i saldi e le aree rispetto a un conteggio indipendente. Legge direttamente i checkpoint privati del proxy negli slot 17 e 18. Il primo test combina operazioni TAG, deleghe, revert e scritture nello stesso secondo. Il secondo mescola depositi e prelievi Property di due utenti con trasferimenti diretti senza accredito. Le quantità sono limitate per mantenere il conteggio indipendente entro 256 bit.

## Controllo indipendente e limiti

[historyDifferential.t.sol](../test/historyDifferential.t.sol) ricostruisce le aree in base 2^128 e divide per cifre. Confronta anche sequenze di 24 movimenti con una scansione lineare e ricostruisce separatamente valore e supply storici. Questi sono controlli a campione.

Le prove Kontrol coprono i domini e le sequenze specificati, comprese sequenze concrete ai limiti numerici. Rimane aperta una prova unica che componga automaticamente i passi interni con tutti i chiamanti esterni, inclusi i trasferimenti fra contratti e i percorsi di errore. Le prove non certificano la politica delle commissioni, le autorizzazioni della DAO o il comportamento di futuri upgrade.
