# Verifiche di ConversionPool

## Riproduzione

Dalla cartella contracts usare le versioni di Foundry e Kontrol verificate da `scripts/formal.sh`. Prima di avviare Kontrol occorre uno smoke test valido per gli input correnti. Per limitare l'uso di CPU e memoria si può impostare `FORMAL_WORKERS` a un valore inferiore a 6. Il limite predefinito della campagna è 90 minuti e si configura con `FORMAL_PROOF_TIMEOUT`.

```sh
scripts/formal.sh smoke
scripts/check-conversion-math.sh
scripts/formal-conversion.sh
```

La nuova cartella `verification/runs/conversion-safety-XXXXXXXX` contiene una copia dei sorgenti e la build. Conservare il percorso stampato dal comando. Se l'esecuzione si interrompe dopo la compilazione, sostituire il percorso nel comando seguente con quello effettivo.

```sh
scripts/formal-conversion.sh resume verification/runs/conversion-safety-XXXXXXXX
```

La ripresa usa la copia originale. Dopo modifiche alle specifiche o ai contratti iniziare una nuova campagna. Consultare `properties.txt` per l'elenco, `list.log` per gli stati e `results.csv` per il riepilogo. Un timeout lascia aperta la prova. Il riepilogo richiede PASSED, nessuna ammissione, almeno un terminale e nessun nodo pending, failing, stuck, refuted o bounded.

Per eseguire anche i test concreti e il fuzzing con artefatti separati dal database Kontrol, usare due percorsi temporanei dedicati.

```sh
work=$(mktemp -d)
FOUNDRY_PROFILE=formal forge test --out "$work/out" --cache-path "$work/cache" \
    --match-contract '^(ConversionSafetyFormal|PoolFormal|DepletionFormal|ProxyFormal|TokenFailuresFormal)$' \
    --fuzz-runs 4096 --summary
```

## Ambito delle 31 prove aggiuntive

La fixture usa il proxy trasparente, TAG e due Property reali con codice ITA03A. Gli importi sono in unità minime. Il primo utente deposita 1000 unità al rapporto 1 a 1. Il secondo possiede l'intera supply dell'altro immobile, inizialmente valutato 3/2 per unità. Le prove impiegano sia valori simbolici con dominio esplicito sia sequenze determinate.

| Casi | Obiettivo |
| --- | --- |
| 4 | Controllare le quote dei due titolari, il prezzo TAG sopra e sotto la parità e il riscatto parziale |
| 6 | Confrontare cicli pari e dispari, conversioni incrociate, frazionamenti e trasferimento dei TAG prima del riscatto |
| 3 | Separare i trasferimenti diretti di Property e TAG dalla contabilità dei depositi |
| 6 | Verificare minimi di uscita, importi nulli, arrotondamenti a zero e rollback per saldo o allowance insufficienti |
| 4 | Controllare rivalutazioni successive, scadenze, limiti annuali e protezione dell'ultima unità di valore |
| 6 | Verificare autorizzazioni, callback, codici sensibili alle maiuscole e collegamenti permanenti |
| 2 | Controllare il rollback per overflow e il riscatto dopo la sostituzione dell'implementazione con una nuova istanza dello stesso codice |

La funzione `covered()` ricalcola il valore delle due Property registrate, confronta saldi e depositi e riconcilia la supply dei TAG con i saldi di tutti i partecipanti della fixture. Il caso di overflow controlla separatamente anche il terzo immobile. Il callback simulato con il mittente Property verifica solo il rifiuto di una supply precedente invalida. La Property attuale ha supply fissa.

## Modello aritmetico indipendente

Il file SMT-LIB usa interi matematici. Per ogni quoziente intero arrotondato per difetto verifica le disuguaglianze `z*y <= x < (z+1)*y` con `y > 0`. Ogni coppia di risposte deve essere `sat` per le precondizioni e `unsat` per la ricerca di un controesempio. Il runner fallisce anche in caso di `unknown`.

Il contributo di un immobile è `floor(deposito * valutazione / supply)`. La variabile `other` rappresenta la somma non negativa di tutti i contributi invariati. Per le transizioni riuscite il modello controlla il mantenimento della somma dopo deposito, riscatto e rivalutazione. Una donazione incrementa il saldo disponibile senza incrementare il deposito registrato.

A valutazioni fisse e con supply positiva, la protezione dei titolari si esprime con `valoreDopo * supplyPrima >= valorePrima * supplyDopo`. Il modello verifica questa relazione per deposito e riscatto parziale, la sua composizione e il limite al valore registrato rimosso da una serie di riscatti. Controlla inoltre il primo deposito, l'ultimo riscatto, il ciclo immediato in cui si bruciano esattamente i TAG appena emessi e la divisione di un deposito in due. L'ultima dimostrazione usa un passaggio intermedio verificato separatamente.

## Limiti

Le formule sono indipendenti dall'esecuzione K e non vengono importate come assiomi da Kontrol. Generalizzano le operazioni aritmetiche sotto le ipotesi indicate. Il collegamento tra ogni stato raggiungibile del bytecode e il modello resta da dimostrare. Le prove sul bytecode coprono le sequenze e gli input indicati in ciascun test.

Una valorizzazione arrotondata a zero può coesistere con unità Property residue. Il riscatto finale richiede che gli altri contributi valgano zero e può lasciare questi residui su altri immobili. Il modello non garantisce il recupero di ogni frazione in qualsiasi ordine, né la correttezza economica delle valutazioni. Il comportamento di contratti futuri, di Property arbitrarie autorizzate dall'owner e di implementazioni di upgrade diverse rimane fuori dalle ipotesi della fixture.
