# Specifiche integrative del lending

## Ambito

- [LendingRatesFormal](formal/LendingRates.t.sol) esercita il codice ereditato di LendingAccounting con riserve esplicite. Controlla il rendimento netto, la proiezione degli interessi e il riporto delle frazioni, la ripetizione nello stesso blocco, il trattamento delle ultime quote e il rimborso con due debitori. Questi stati isolati non costituiscono una prova della loro raggiungibilità.
- [LendingLimitsFormal e LendingCategoryFormal](formal/LendingLimits.t.sol) usano il proxy della fixture, token di test e un prezzo locale. Verificano importi minimi, debiti simultanei, liquidazioni al confine e nella stessa riserva, perdita totale, rollback, copertura, scadenza del prezzo, categoria e sostituzione con una nuova istanza della stessa implementazione. La prova di upgrade riguarda questa sola coppia di implementazioni.
- [LendingInvariantTest](lendingInvariant.t.sol) parte da tre utenti, due prestiti in direzioni opposte e conteggia anche le quote della pool. Dopo ogni passo controlla i saldi, le donazioni, le quote, i debiti, i crediti netti, i limiti degli arrotondamenti e i tassi. Il gestore accetta i rifiuti previsti per operazione e propaga gli errori inattesi. Le chiamate conteggiate includono tentativi respinti, variazioni del tempo e aggiornamenti del prezzo.

## Riproduzione

Dalla cartella contracts usare percorsi temporanei per preservare il database Kontrol.

```sh
work=$(mktemp -d)
FOUNDRY_PROFILE=formal forge test --offline --out "$work/formal" --cache-path "$work/formal-cache" \
    --match-contract 'Lending.*Formal' --fuzz-runs 4096
FOUNDRY_PROFILE=security forge test --offline --out "$work/out" --cache-path "$work/cache" \
    --match-contract LendingInvariantTest
FOUNDRY_PROFILE=formal FOUNDRY_TEST=test FOUNDRY_MATCH_PATH='test/**' \
    FOUNDRY_INVARIANT_RUNS=64 FOUNDRY_INVARIANT_DEPTH=64 FOUNDRY_INVARIANT_FAIL_ON_REVERT=true \
    forge coverage --offline --exclude-tests --out "$work/coverage" --cache-path "$work/coverage-cache" --report summary
z3 verification/lemmas/lending-liquidation.smt2
```

Foundry esegue esempi e fuzzing. Per dimostrazioni simboliche seguire la procedura Kontrol nel [README](../README.md) con una nuova build isolata e il selettore `Lending(Limits|Rates|Category)Formal.test`. Registrare separatamente gli esiti delle singole prove.

## Limite delle quote in liquidazione

Il [modello Z3](../verification/lemmas/lending-liquidation.smt2) richiede nell'ordine `sat` per un esempio intero e `unsat` per la ricerca di un sequestro superiore alle quote disponibili. Il caso con pagamento uguale al limite assegna direttamente tutte le quote. Il modello tratta il caso positivo inferiore al limite, con prezzi e scale coerenti fra le letture, denominatori positivi e operazioni completate senza overflow.

Ogni conversione per difetto nel calcolo del limite viene percorsa al contrario con arrotondamento per eccesso. Se un intero supera un altro, lo supera almeno di un'unità. Il modello conserva questo vincolo per ogni coppia confrontata e permette valori reali per le altre relazioni. L'assenza di controesempi nel dominio ampliato include i quozienti interi validi.

La conclusione riguarda il solo ramo difensivo `collateralShares > availableShares` sotto queste ipotesi. Restano esterni al modello la stabilità del feed, il calcolo del pagamento effettivo, l'esecuzione EVM e la liquidabilità economica della garanzia.
