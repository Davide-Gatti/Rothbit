> Documento storico: riferimenti a versioni “correnti”, conteggi e risultati valgono per la revisione e gli hash registrati nel testo originale. Il ritorno a Ethereum L1 non rende queste prove valide per un nuovo deployment. Conservare manifesti e log; eseguire nuove verifiche sul build EVM destinato a mainnet/Sepolia.

# Correzione della contabilità del collaterale — 23 settembre 2026

La correzione riguarda R2 della revisione di sicurezza. Mantiene firme pubbliche, commissioni e storage, seguendo commenti, nomi e separatori già presenti in `src/liquidityPool.sol`. Non introduce cicli sulle proprietà, nuove dipendenze o una contabilità duplicata in storage. Gli altri rilievi della revisione restano fuori da questa modifica.

## Regola contabile

Per una proprietà con quantità registrata `D`, valore totale `V` e supply `S`, il contributo al valore TAG è `C = floor(D * V / S)`. Ogni transizione aggiunge o sottrae la differenza fra `C` prima e dopo l'operazione. Con token affidabili e collegati correttamente:

```text
TAG.getValue() = somma dei contributi C delle proprietà registrate
```

Depositi e riscatti ora rispettano la stessa regola già usata da rivalutazioni e callback dei mint. Le donazioni non modificano `D`.

L'emissione di nuovi TAG resta calcolata per difetto sul solo importo depositato. La differenza fra valore aggregato e valore del singolo deposito non genera emissioni aggiuntive: resta nella copertura dei TAG. Nei riscatti parziali la quantità restituita resta calcolata per difetto; il valore che non viene rilasciato rimane nella copertura.

Questo non richiede una limitazione aggiuntiva dell'output parziale: se il budget USD intero è `b`, l'output `a = floor(b * S / V)` soddisfa `a * V / S <= b`. Quindi `floor(D * V / S) - floor((D-a) * V / S) <= ceil(a * V / S) <= b`. I detentori rimasti non perdono più valore contabilizzato di quello attribuito ai TAG bruciati.

## Precisione e chiusura

- Supply TAG nulla e valore TAG nullo devono coincidere. Se una rivalutazione o un mint violerebbe questa condizione, l'intera transazione viene annullata con `Insufficient collateral precision`, preservando anche data della valutazione o budget del mint.
- Se un riscatto brucia l'intera supply, la proprietà scelta deve rappresentare tutto il valore TAG registrato. Il chiamante riceve l'intera quantità registrata di quella proprietà, compreso il residuo che la doppia divisione avrebbe lasciato nel pool. Le donazioni restano escluse. Supply e valore terminano entrambi a zero.
- Se altre proprietà conservano valore registrato positivo, la chiusura viene rifiutata. Il vecchio scenario che azzerava supply e valore pur lasciando copertura positiva altrove è ora un test di rollback esplicito. La fixture che verifica un riscatto completo e il successivo riavvio usa un'unica proprietà di copertura.
- Possono restare proprietà con contributo arrotondato a zero. Senza TAG, non è consentito rivalutarle a contributo positivo; prima è necessario riavviare le emissioni mediante un deposito valido. Un test verifica anche questo caso.

Il limite di precisione è esplicito: non si attribuisce artificialmente valore minimo a un collaterale che arrotonda a zero. La modifica non è una migrazione della contabilità di un pool già distribuito e non rende recuperabile automaticamente uno stato storico incoerente.

## Esempio originale corretto

Due depositi separati di una unità minima Property a prezzo `1,5` producono due unità TAG e un valore TAG totale di **3**, non 2. La successiva rivalutazione del 50% sottrae 2 e lascia valore TAG **1**, non zero. Il riscatto delle due unità TAG restituisce le due unità Property registrate, azzera supply e valore e consente un nuovo deposito.

## Test

`test/securityReview.t.sol` contiene regressioni su depositi frazionati, riduzioni annuali successive, riscatti parziali, chiusura e riavvio, donazioni, rollback dei limiti di precisione, proprietà residue e round trip senza profitto. Due test fuzz coprono prezzi non unitari, depositi ripetuti, mint, rivalutazione e riscatto, confrontando il valore TAG con il collaterale effettivamente registrato.

L'invariante di `test/liquidityInvariant.t.sol` ora calcola anche direttamente la somma dei valori delle due proprietà di copertura. Il controllo non dipende soltanto dai contatori degli importi aggiunti e sottratti. Le aspettative dei test sui riscatti sono aggiornate al valore del collaterale rimasto; nessun test è stato eliminato. È aggiornata anche la specifica Foundry del riscatto dopo rivalutazione.

I risultati di questa modifica sono conservati in `verification/results/rounding-fix-2026-09-23/`. Le prove Kontrol storiche non certificano il nuovo bytecode; l'esecuzione Foundry del profilo `formal` è una verifica concreta, non una nuova dimostrazione Kontrol.

| Comando | Risultato |
| --- | --- |
| `FOUNDRY_PROFILE=security forge test --summary` | 207 superati, 0 falliti, 0 saltati; 10.000 casi fuzz per test parametrico, invariante 1.000 sequenze / 100.000 chiamate / 0 revert |
| `FOUNDRY_PROFILE=formal forge test --summary` | 40 superati, 0 falliti, 0 saltati |
| `forge build --sizes` | Build riuscita; runtime LiquidityPool 21.126 byte, sotto il limite di 24.576 byte |

SHA-256 finale di `src/liquidityPool.sol`: `2623d11312249871a2443cef83a10eae7b90ae29b814b54fe77a345e102ac77c`. TAG e Property non sono stati modificati. Dopo l'avvio delle suite sono stati aggiunti soltanto due commenti NatSpec al pool, inclusi nel build finale; la logica eseguibile verificata è la stessa.
