# Storico dei token e del lending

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

Le due suite in [History.t.sol](../test/formal/History.t.sol) eseguono il codice Solidity di produzione.

| Suite | Prove | Cosa si controlla |
| --- | ---: | --- |
| BalanceHistoryFormal | 6 | Creazione, aggiornamento e ricerca dei checkpoint, saldo e prossima variazione, limiti numerici e temporali |
| TokenFeeHistoryFormal | 15 | Trasferimenti, deleghe, rollback, emissioni, distruzioni, rivalutazione, ricerche recenti e lontane e confini temporali |

Il saldo registrato a un istante vale da quell'istante incluso. `balanceAt(t)` restituisce il saldo e il timestamp del checkpoint successivo, oppure `type(uint).max` se manca. Più movimenti nello stesso secondo lasciano valido solo l'ultimo saldo. `feeTermsAt(t)` legge le condizioni valide al secondo `t` e il primo istante successivo in cui cambia il saldo, il valore o la supply. Una nuova emissione al confine di un periodo non deve alterare il periodo chiuso.

Le prove di integrazione usano Property e TAG con la ConversionPool dietro proxy. Due prove impersonano esplicitamente la pool per esercitare gli hook di TAG su otto checkpoint e sul saldo massimo senza richiedere un collaterale irrealistico. La suite ordinaria PropertyFees verifica lo sconto e la custodia effettivamente contabilizzata.

## Modello matematico

I lemmi sulle aree, sui totali cumulativi e sulle medie sono conservati per il modello precedente. La versione attuale usa solo i checkpoint di saldo e le relative date.

[history.smt2](lemmas/history.smt2) contiene undici verifiche indipendenti. Ciascuna richiede un dominio soddisfacibile e l'assenza di un controesempio, nell'ordine `sat`, `unsat`. Risultati mancanti, errori o `unknown` fanno fallire lo script. Kontrol non assume questi risultati come assiomi.

- Le prime quattro verifiche riguardano il prodotto ricostruito con due moduli, il riporto, il prestito e il limite superiore dell'accumulatore. Il passo induttivo assume un prefisso valido, un saldo a 256 bit e tempi non decrescenti entro 48 bit.
- La quinta, la sesta e la settima conservano i risultati del modello precedente basato sul saldo medio. Verificano la divisione a due parole e la conservazione della media quando i token passano dal wallet alla custodia.
- L'ottava dimostra il progresso della ricerca su una traccia ordinata usando il numero di checkpoint con timestamp minore o uguale all'istante richiesto. L'undicesima confronta il calcolo del punto medio con una somma a 257 bit.
- La nona verifica la stabilità del passato per scritture nello stesso secondo. La decima dimostra l'additività delle differenze su tre letture cumulative ordinate.

## Induzione sullo storico

[history-induction.smt2](lemmas/history-induction.smt2) contiene 14 controlli con coppie `sat`, `unsat`. Gli indici e le lunghezze sono interi simbolici. La dimostrazione per induzione si compone dei seguenti passi.

- Nello stato vuoto qualsiasi lettura restituisce zero. A ogni scrittura, per un indice arbitrario, il prefisso resta uguale all'area dei segmenti precedenti e gli istanti restano strettamente ordinati.
- Per un istante arbitrario `q`, il taglio `k` separa i checkpoint con tempo fino a `q` dagli altri. Il modello aggiorna gli array come in `record` e confronta la lettura con una regola indipendente. Un evento a `s` conserva il passato e da `s` in poi aggiunge il nuovo saldo per i secondi trascorsi. I cinque casi coprono la prima scrittura nulla o positiva, la sostituzione, l'aggiunta e il saldo invariato.
- La ricerca parte dall'intero array, restringe l'intervallo a ogni iterazione e all'uscita trova l'unico taglio valido. Per saldo, valore e supply si applica la regola di scrittura di Trace256. Il modello include anche il pivot di `upperLookupRecent` per la precedente lettura esclusiva.
- L'area tra due istanti resta compresa fra zero e il massimo saldo per la durata. Il controllo copre anche un evento interno all'intervallo.

L'induzione riguarda sequenze finite di lunghezza arbitraria nel modello, con tempi non decrescenti a 48 bit e saldi a 256 bit. Le ipotesi universali si applicano agli indici necessari a ciascun passo. La composizione dei passi è manuale. Restano esterni al modello l'esecuzione delle transazioni, il layout dello storage e la corrispondenza tra ogni evento ERC20 e le scritture effettuate.

## Passi di scrittura e lettura nel bytecode

[check-history-steps.py](../scripts/check-history-steps.py) ricompila TAG, Property e LendingPool, ne controlla gli slot rilevanti e verifica percorsi di funzioni interne con Z3 a 256 bit.

| Percorsi | Per contratto | Contratti |
| --- | ---: | --- |
| Checkpoint a 256 bit, registrazione del valore e aggiornamenti ERC20 | 12 | TAG, Property |
| Scrittura iniziale, sostituzione, saldo invariato e append | 5 | LendingPool |

Gli aggiornamenti ERC20 coprono emissione, distruzione, trasferimento e trasferimento a sé stessi, con importo nullo o positivo. L’interprete controlla le chiavi usate per gli hash, le letture e le scritture, i valori scritti e gli argomenti delle chiamate interne.

Le condizioni di ogni salto sono proprietà da verificare. Ogni dominio deve essere soddisfacibile. Una formula con controesempio, un timeout, un salto inatteso o un opcode non supportato interrompe il controllo. Si assumono accessi allo storage senza collisioni, memoria libera iniziale a 128, stack e gas sufficienti e una normale convenzione di chiamata interna. La composizione dei risultati e la traduzione degli opcode restano da validare indipendentemente. Questi controlli non sono prove Kontrol.

## Custodia e sequenze lunghe

[history-custody.smt2](lemmas/history-custody.smt2) contiene sette controlli. Il saldo del contratto è ripartito fra depositi del beneficiario, depositi degli altri e trasferimenti senza accredito. Per ogni passaggio il modello confronta la somma delle aree di wallet e deposito con il totale spettante al beneficiario. Questi controlli modellano la custodia con il precedente calcolo del saldo medio. Si assume che il trasferimento effettivo corrisponda al movimento contabilizzato.

[historySequences.t.sol](../test/historySequences.t.sol) esegue per impostazione predefinita due test da 32 sequenze di 512 operazioni. Verifica le condizioni storiche di TAG e Property e l’attribuzione dei depositi ai rispettivi utenti.

## Controllo indipendente e limiti

[historyDifferential.t.sol](../test/historyDifferential.t.sol) confronta il saldo e il prossimo checkpoint di sequenze di 24 movimenti con una scansione lineare e ricostruisce separatamente valore e supply storici. Questi sono controlli a campione.

Le prove Kontrol coprono i domini e le sequenze specificati, comprese sequenze concrete ai limiti numerici. Rimane aperta una prova unica che componga automaticamente i passi interni con tutti i chiamanti esterni, inclusi i trasferimenti fra contratti e i percorsi di errore. Le prove non certificano la politica delle commissioni, le autorizzazioni della DAO o il comportamento di futuri upgrade.
