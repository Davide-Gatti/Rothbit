> Il modello Property ora prevede 20 milioni di token iniziali, un budget annuale di 20.000 e una supply massima di 21 milioni, tutti con 6 decimali. Le specifiche eseguibili sono aggiornate; i risultati e i manifesti delle campagne archiviate restano riferiti ai sorgenti originali e non dimostrano queste nuove regole.

> Documento storico: riferimenti a versioni “correnti”, conteggi e risultati valgono per la revisione e gli hash registrati nel testo originale. Il ritorno a Ethereum L1 non rende queste prove valide per un nuovo deployment. Conservare manifesti e log; eseguire nuove verifiche sul build EVM destinato a mainnet/Sepolia.

> Separazione per categoria TAG: le fixture sono state aggiornate a `TAG(owner, tagCode)`, `Property(name, symbol, propertyTAG, owner, recipient, value)` e `initialize(usdt, TAG, owner, poolTAG)`. Tutte le campagne e i riesami archiviati, anche quelli descritti sotto come “correnti”, precedono questa modifica e non ne certificano il bytecode. Occorre una nuova campagna prima di dichiarare prove valide per questa revisione. I manifesti storici restano conservati.

# Campagna Kontrol

> Dopo il porting TRON, le campagne archiviate rimangono riferite al build EVM precedente. Il profilo `formal` conserva Solidity EVM 0.8.37, Prague e optimizer disabilitato; i pragma dei sorgenti condivisi consentono anche 0.8.31. Non riutilizzare i manifesti delle prove precedenti con i sorgenti modificati. Queste prove non certificano il bytecode TVM generato dal profilo `tron`: vedere [TRON.md](../TRON.md).

> La nuova campagna sul bytecode corrente, incluso il proxy, è documentata in [FORMAL-REVIEW-2026-09-27.md](FORMAL-REVIEW-2026-09-27.md) e [properties-current.csv](properties-current.csv). [REPORT.md](REPORT.md) e [properties.csv](properties.csv) descrivono la campagna storica e non certificano la versione corrente. Il profilo formal consente 20.000.000 input scartati per sostenere 10.000 casi validi senza restringere le precondizioni.

Questa directory contiene specifiche eseguibili e risultati riproducibili. **Il successo di `forge test` non è una dimostrazione formale.** Vedere il [riesame corrente](FORMAL-REVIEW-2026-09-27.md) per lo stato effettivo della nuova campagna.

## Installazione

Procedura [ufficiale Kontrol](https://docs.runtimeverification.com/kontrol/overview/readme/installations.md), mediante kup e Nix:

```sh
bash scripts/install-kontrol.sh
```

Il bootstrap Nix può richiedere sudo da un terminale interattivo. Kontrol è fissato a `v1.0.255`, commit `0ac55eda300e64ec30300117fe71c02d6db59ab5`. La copia `kontrol-v1.0.255-flake.lock` registra tutte le revisioni transitive della release. Nessun override delle dipendenze. Lo script mostra anche il profilo Nix installato; conservare quell'output insieme ai risultati.

Foundry deve restare `1.5.1-stable` (`b0a9dd9ceda36f63e2326ce530c10e6916f4b8a2`). Solidity è `0.8.37`; impostazioni effettive: Prague, optimizer disabilitato, optimizer_runs 200, via_ir disabilitato, bytecode hash IPFS. Non abbassare l'EVM o cambiare compilatore per superare una prova. La configurazione Kontrol specifica `PRAGUE` esplicitamente.

## Esecuzione

Dalla directory `contracts`:

```sh
scripts/formal.sh smoke
scripts/formal.sh build
scripts/formal.sh prove PropertyFormal.test_initialState
scripts/formal.sh resume PropertyFormal.test_initialState
FORMAL_PROOF_TIMEOUT=40m scripts/formal.sh resume-pair PoolFormal.test_conversionRedeem TokenFailuresFormal.test_reentrantRollback
scripts/formal.sh list
scripts/formal.sh show 'PropertyFormal.test_initialState()'
scripts/formal.sh all
FORMAL_WORKERS=2 FORMAL_PROOF_TIMEOUT=20m scripts/formal.sh suites --reinit
```

Seguono il flusso ufficiale [build / prove / list](https://docs.runtimeverification.com/kontrol/guides/kontrol-example/property-verification-using-kontrol). `prove` crea una nuova versione con `--reinit`; `resume` continua l'ultima versione senza reinit. `all` esegue coppie di specifiche; `suites` le raggruppa per contratto di test, condividendo il setup della suite. Dopo modifiche a sorgenti/configurazione usare `suites --reinit` o `all --reinit`. Per selezionare una versione storica usare il selettore Kontrol `Contract.testName:VERSION` oppure `show ID --version VERSION`.

Lo script blocca prove/resume/all finché i controlli smoke non sono validati e i loro sorgenti/configurazioni non corrispondono agli hash registrati. Prima delle prove del progetto, controllare i log smoke: `test_valid` deve essere PASSED, `test_invalid` deve avere una violazione terminale dell'assert, senza nodi pending. Lo script verifica stato APR, assenza di nodi pending/stuck/refuted/bounded e motivo assertion-failed del controllo negativo. Un generico codice di uscita non zero, timeout o `PROOF FAILED` da solo **non basta** a validare il controllo negativo. Lo smoke è un progetto distinto; il suo assert falso non entra nei test ordinari.

Ogni invocazione crea `verification/runs/run-*/` con comandi, stdout/stderr, tempi/RSS da `/usr/bin/time -v` e manifesto SHA-256. Il database delle prove rimane in `out-formal/`; conservarlo per riprendere. Le prove non sono cancellate automaticamente. Un lock impedisce scritture concorrenti. Il default è un solo worker e un solo frontier worker. Dopo avere misurato memoria/tempi, `FORMAL_WORKERS=2 scripts/formal.sh all` esegue coppie di prove con due worker, mai più di due. `FORMAL_PROOF_TIMEOUT=20m` è il budget predefinito per singola invocazione `kontrol prove` (prova, coppia o intera suite), modificabile esplicitamente; timeout e interruzioni restano incompleti. Per analizzare una prova difficile usare `show`, suddivisione per percorsi, e lemmi dimostrati separatamente. Le opzioni aggiuntive sono passate alla CLI; un timeout resta incompleto.

Il profilo formal seleziona solo `test/formal/**`, separa `out-formal` e `cache-formal`, aggiunge AST e storage layout/devdoc senza cambiare le impostazioni del bytecode. I profili default e security escludono solo le nuove specifiche formali. I 154 test originali sono conservati.

```sh
forge test --summary
FOUNDRY_PROFILE=security forge test --summary
FOUNDRY_PROFILE=formal forge test --fuzz-runs 10000 --summary
forge coverage --report summary --no-match-contract LiquidityInvariantTest
forge build
FOUNDRY_PROFILE=formal forge build
python3 scripts/formal-manifest.py verification/results/manifest.json
```

## Dominio delle specifiche

Le specifiche funzionali distribuiscono Property, TAG e LiquidityPool reali. Quote è una seconda Property, non USDT di rete. I soli modelli malevoli sono in `test/formal/adversarial/`, che riusa il token di fault injection esistente. Nessuna assunzione di stato globale RGB, nessuna modifica SDK.

Sono prove **dal deploy e di sequenze finite**, non induzioni su tutti gli stati raggiungibili. `TAGFormal` isola i permessi impersonando l'indirizzo del pool reale; `PoolFormal` e `DepletionFormal` eseguono mint/burn tramite conversioni vere. Nessuna scrittura diretta nello storage. I parametri sono `uint256`/address simbolici; `vm.assume` esprime condizioni esplicite dell'operazione (supply disponibile, budget, timestamp rappresentabile), non i limiti dei vecchi fuzz test.

Le prove Pool con riserve simboliche partono dalla supply iniziale di Property/Quote (21.000.000 token): non comprendono tutte le supply ottenibili dopo emissioni annuali. Le conversioni base hanno prezzi iniziali unitari; le due prove AfterValuation coprono rivalutazioni ma non ogni combinazione di prezzi TAG/Property e storia. Il round trip gestisce anche il rifiuto del prelievo arrotondato a zero. Lo swap con output zero e minimo zero è accettato dal contratto ed è descritto da una specifica dedicata.

Il successo dei casi Foundry testimonia la soddisfacibilità degli input eseguiti, non di ogni ramo simbolico. Non assumere che un dominio sia non vuoto solo perché Kontrol riporta PASSED: ispezionare i percorsi `assume` e conservare witness concreti. Nessuna precondizione afferma direttamente la postcondizione.

Per dichiarare invarianti generali servono ulteriori prove di inizializzazione e conservazione su **ogni** transizione: emissioni, rivalutazioni, ownership, donazioni, liquidità, swap e conversioni. Non sono automaticamente derivate da questa campagna.

Valutazioni amministrative, copertura dei TAG iniziali, USDT distribuito su rete e costo del gas rimangono fuori dalle garanzie. Non è una certificazione assoluta di sicurezza.

Il prover RPC deve poter leggere `/proc` dei propri processi. Se un sandbox nega questa lettura, eseguire i comandi da un terminale host con i permessi dell’utente, senza modificare la semantica delle prove.

Gli artefatti del profilo formal mantengono `ast = true`: Kontrol richiede l’AST. Lo script raccoglie l’inventario Foundry prima del build Kontrol, evitando di sovrascrivere gli artefatti necessari alle prove.

PoolFormal, TAGFormal e il witness Depletion inizializzano il timestamp a 1. Questo concretizza l’immutable deployedAt nel bytecode Property, senza limitare gli importi. Le garanzie di questi scenari sono riferite a tale stato iniziale; non si assume una prova generale di indipendenza dal timestamp. Le proprietà temporali PropertyFormal mantengono elapsed/period simbolici.

Per aggiornare il catalogo corrente dopo una campagna, conservare `kontrol list` in un file e usare `python3 scripts/formal-results.py verification/runs/RUN_ID/list.log verification/properties-current.csv`. Il parser non trasforma un FAILED in un controesempio: i limiti specifici già analizzati sono registrati separatamente in `limitations.json`.

Il rapporto esplicita anche le assunzioni Keccak predefinite di Kontrol e la disabilitazione del gas. Non equiparare una prova sotto questo modello a una dimostrazione crittografica dell'hash o a una garanzia sul costo di esecuzione.

Il manifesto `out-formal/proof-inputs.json` viene scritto dopo il build. Le modalità prove/resume confrontano i sorgenti e le configurazioni attuali con quel manifesto e si fermano se differiscono. Non modificare il manifesto per aggirare il controllo: conservare gli artefatti storici, ricompilare e iniziare nuove prove. Un confronto del bytecode senza metadati può aiutare la diagnosi, ma non viene usato per eludere il controllo degli hash.

Il runner rigenera il manifesto dopo `kontrol build`: nuovi import rilevati negli artefatti AST devono entrare nel manifesto dello stesso build. Il confronto delle prove rimane bloccante se cambiano sorgenti o configurazioni.

I selettori Kontrol possono corrispondere a più nomi: per selezionare esattamente `test_swap` senza `test_swapMinimumRollback`, usare `'PoolFormal.test_swap('`. I worker rimangono comunque limitati a uno o due.
