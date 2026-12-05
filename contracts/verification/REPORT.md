> Documento storico: riferimenti a versioni “correnti”, conteggi e risultati valgono per la revisione e gli hash registrati nel testo originale. Il ritorno a Ethereum L1 non rende queste prove valide per un nuovo deployment. Conservare manifesti e log; eseguire nuove verifiche sul build EVM destinato a mainnet/Sepolia.

# Rapporto della campagna

> Documento storico: questi risultati non dimostrano il nuovo bytecode di LiquidityPool, TransparentUpgradeableProxy o ProxyAdmin. La nuova campagna sul bytecode corrente è documentata nel [riesame del 27 settembre 2026](FORMAL-REVIEW-2026-09-27.md). Il profilo formal consente 20.000.000 input scartati per sostenere 10.000 casi validi senza restringere le precondizioni.

## Stato

Campagna estesa e riprese concluse: **34 specifiche dimostrate, 4 incomplete per limite di tempo, 2 non supportate nella forma corrente da Kontrol v1.0.255** (40 totali). La prima campagna ha richiesto 3h33m34s; la ripresa che ha chiuso conversionRedeem e reentrantRollback ha richiesto altri 20m38s (RSS massimo rilevato 2.650.680 KiB), esclusi installazione, build, smoke e diagnostica. Le dimostrazioni si riferiscono agli hash storici registrati; vedere sotto la verifica della modifica successiva a Property.sol.

La matrice [properties.csv](properties.csv) identifica precondizioni, input, stato iniziale, postcondizioni, esito e proof ID. [campaign-1](results/campaign-1/) conserva manifesti, comandi, risorse e output delle 20 coppie; [kontrol-list.log](results/kontrol-list.log) conserva gli stati APR. Il database completo per riprendere è `out-formal/proofs/` (non cancellarlo).

| Suite | Dimostrate | Incomplete | Non supportate |
| --- | ---: | ---: | ---: |
| PropertyFormal | 10 | 0 | 0 |
| TAGFormal | 6 | 0 | 0 |
| TAGDeployFormal | 0 | 0 | 2 |
| PoolFormal | 14 | 4 | 0 |
| DepletionFormal | 1 | 0 | 0 |
| TokenFailuresFormal | 3 | 0 | 0 |

Nessuna proprietà è dichiarata dimostrata sulla base dei soli test Foundry. Le prove PASSED non hanno nodi pending/failing/stuck/refuted/bounded, non sono admitted e hanno esecuzioni terminali. I rami vacuous dovuti agli assume non sono conteggiati come controesempi.

## Verifiche concrete

- 154/154 test originali passati, nessuna rimozione o modifica delle loro verifiche.
- Profilo security: 154/154 passati, 10.000 casi fuzz e 1.000 sequenze di profondità 100, fail_on_revert attivo.
- 40/40 nuove specifiche passate con Foundry anche con 10.000 input accettati per test parametrico.
- Coverage della suite originale, esclusi i test invarianti dall'esecuzione: Property e TAG 100% righe, statement, branch e funzioni; Pool 100% righe/statement/funzioni, 94/97 branch (96,91%). La percentuale totale include helper/invariant handler non eseguiti e non rappresenta la sola produzione.
- Bytecode di creazione e runtime dei tre contratti identico fra profilo default e formal, prima della sostituzione degli immutable al deploy.

Log e [manifesto](results/manifest.json) associano gli esiti a SHA-256 dei sorgenti/import, revisioni dipendenze e configurazioni complete. Nessun contratto di produzione modificato.

## Comportamenti confermati

1. **Fee prima della prima liquidità.** Un deposito Property di 500 unità minime a prezzo unitario crea una fee TAG di 1; totalLiquidity rimane zero e il primo addLiquidity reverte con `Unexpected initial reserves`. Witness `PoolFormal.test_feeBeforeLiquidity`; già presente nella suite originale. È un controesempio alla disponibilità incondizionata della prima liquidità dopo conversioni.
2. **Riscatto completo.** TAG iniziale supply=1/value=1; deposito Property=100; rivalutazione Property a doppio valore; riscatto di 101 TAG senza fee perché inferiore a 500. Supply e valore TAG diventano zero, mentre 50 Property restano depositati. Un deposito successivo fallisce per divisione per zero. Witness `DepletionFormal.test_fullRedemptionLeavesUnusableCollateral`, e regressioni originali `test_TAGtoPropertyDepletesGlobalSupply`, `test_propertyToTAGTAGValueZero`, `test_TAGtoPropertyTAGValueZero`. È un controesempio alla ripartenza incondizionata delle conversioni.
3. **Output swap zero.** Con riserve 2000/2000, input 1 e minimo 0 lo swap riesce con output zero; non esiste un controllo `amountOut > 0`. Witness `PoolFormal.test_zeroOutputSwap`. È una descrizione dell'attuale politica sui minimi, non una modifica proposta.
4. **Quote positive, prelievo nullo.** Witness trovato durante validazione della nuova specifica: riserve 3.287.763.600/2000 e massimali 2001/4631; il deposito può produrre quote il cui riscatto arrotonda uno dei token a zero e viene rifiutato. La specifica roundTrip è stata corretta per verificare esplicitamente questo percorso di rollback, non per escluderlo.

Durante la validazione estesa è stata corretta anche una precondizione della specifica di riscatto: 1002 TAG meno 2 di fee riscattano esattamente 1000 Property; il dominio oltre deposito inizia da 1003. Il log `specification-boundary-failure.log` documenta un errore della specifica, non del contratto. Il limite di rifiuti fuzz è stato aumentato a 1.000.000 per esercitare 10.000 input accettati senza rimappare i parametri.

I primi due casi erano già riprodotti dai test preesistenti: non sono nuovi difetti scoperti dal prover. Nessun controesempio Kontrol è stato confermato come difetto di produzione. Le proprietà che descrivono i due comportamenti preesistenti sono ora PASSED; ciò dimostra la riproducibilità del comportamento nello scenario dichiarato, non che quel comportamento sia economicamente desiderabile. Correggere disponibilità pre-liquidità o riavvio dopo supply zero implica scegliere la gestione economica di fee, supply iniziale e collaterale residuo; nessuna scelta è stata introdotta implicitamente.

## Limiti delle proprietà

Tutte le specifiche sono dal deploy o sequenze finite. Non è dimostrata un'invariante induttiva su stati simbolici arbitrari coerenti e tutte le transizioni. I test di callback coprono gli ingressi alle cinque operazioni durante addLiquidity, non tutte le coppie di sorgenti e destinazioni simboliche. Le altre coppie, token inesatti, mint/burn malevoli e deficit artificiali restano coperte dai test avversariali ordinari, ma non sono automaticamente dimostrate formalmente.

Le prove AfterValuation ampliano i prezzi immobiliari, ma le conversioni base partono da prezzi unitari. Le prove di liquidità/swap partono dalla supply iniziale; gli stati dopo emissioni annuali e storie arbitrarie restano fuori da quelle affermazioni. Non è consentito generalizzare il loro risultato a tutti i depositi/configurazioni possibili.

Fuori dalle garanzie: correttezza delle valutazioni amministrative, copertura economica iniziale dei TAG, USDT di rete, gas, ambiente Android/WDK e protocollo RGB. Le prove EVM non certificano l'intero wallet.

## Diagnostica del prover

Il primo avvio RPC nel sandbox è stato impedito dalla lettura di `/proc/<pid>/fd` (`psutil.AccessDenied`); esecuzione successiva fuori dal sandbox, senza modifiche al compilatore.

Lo smoke originario `x XOR x == 0` ha ricevuto un falso candidato di controesempio (`x=0`) con condizione `not(x xorInt x == 0)`. Quel candidato non viola l'asserzione nell'EVM concreta. La prova resta **incompleta**, non è un difetto Solidity confermato. Sorgente conservato in `diagnostics/SmokeXor.sol`, output in `results/smoke-xor.log`. Il controllo minimo è stato sostituito con `x+0 == x` (positivo) e `x+0 != x` (negativo), entrambi sull'intero uint256. Nessuna modifica alle impostazioni o al bytecode di produzione. Questa limitazione richiede particolare cautela nell'analizzare futuri fallimenti con operazioni bitwise.

La prima esecuzione del witness Depletion con timestamp iniziale simbolico è stata interrotta durante avanzamento (oltre 40 nodi, nessun esito conclusivo). Non è dichiarata dimostrata. La variante corrente fissa il timestamp di deploy a 1, come l’esecuzione concreta Foundry, per evitare bytecode Property contenente deployedAt simbolico. Questa specializzazione dello stato iniziale è esplicita e non dimostra indipendenza generale dal timestamp. Anche PoolFormal/TAGFormal fissano il timestamp a 1; gli importi rimangono simbolici. Dopo misura del primo prover (~1 GB RSS) la campagna usa due worker per coppia, con budget 20m e step-timeout 300s.

## Analisi delle prove non concluse

- `initialLiquidity`, `roundTrip`, `swap`: rispettivamente 128, 64, 64 nodi pendenti al primo timeout; i percorsi ispezionati contengono i rami bitwise della radice quadrata usata per inizializzare la liquidità. Nessun nodo failing o stuck. La specifica initialLiquidity calcola anche una radice nel proprio filtro iniziale, aumentando il lavoro; nessuna semplificazione della produzione è stata applicata.
- `conversionRedeem`: **dimostrata nella ripresa**, continuando il grafo senza reinit o riduzione degli importi.
- `depositAfterValuation`: 2 nodi pendenti, con moltiplicazioni/moduli nella aritmetica mulDiv a precisione estesa. Nessun lemma aritmetico non dimostrato è stato assunto per chiudere la prova.
- `reentrantRollback`: **dimostrata nella ripresa**, senza eliminare le direzioni di callback. Evidenze della ripresa in [campaign-2](results/campaign-2/).
- I due `TAGDeployFormal`: 7 nodi failing ciascuno, oltre a nodi pending. I percorsi falliti dipendono da `computeValidJumpDestsAux` applicato a initcode con supply simbolica; terminano con revert vuoto prima di fornire un controesempio al comportamento ERC20. La stessa release contiene un [test di integrazione con costruttore e argomenti simbolici che si aspetta il fallimento](https://github.com/runtimeverification/kontrol/blob/0ac55eda300e64ec30300117fe71c02d6db59ab5/src/tests/integration/test_foundry_prove.py#L198). Questi due harness sono classificati non supportati nella forma corrente, non come difetti di TAG. [limitations.json](limitations.json) registra la motivazione. La proprietà di mint/burn TAG sull'intero importo rappresentabile è invece dimostrata tramite il pool autorizzato dopo deploy concreto.

Le etichette non supportata sono specifiche a questa release e a questi harness; non implicano che ogni uso di parametri simbolici nei costruttori sia impossibile in ogni configurazione.

## Modello e base di fiducia

Solc effettivo: `0.8.37+commit.f401782d`. EVM selezionata: Prague. Il wrapper Nix installato aggiunge K/which al PATH ma non sostituisce Foundry: viene usato `forge 1.5.1-stable` dal PATH fissato dallo script.

Le prove usano i default della release per gas disabilitato e lemmi Keccak abilitati; i lemmi ausiliari opzionali Kontrol non sono stati abilitati. I [lemmi Keccak della versione fissata](https://github.com/runtimeverification/kontrol/blob/0ac55eda300e64ec30300117fe71c02d6db59ab5/src/kontrol/kdist/keccak.md) includono ipotesi di assenza di collisioni e separazione degli slot hash da slot concreti e dai bordi del range. Sono assunzioni del modello, non teoremi crittografici ottenuti da questa campagna. Solver, semantica KEVM e compilatore fanno parte della base di fiducia. Nessun lemma locale non dimostrato è stato aggiunto.

## Verifica finale della versione corrente

Il controllo degli hash ha rilevato una modifica successiva a `src/Tokens/Property.sol` (mtime 20 settembre 2026, 15:56 CEST), lasciata intatta. Il file della campagna aveva SHA-256 `81f4ab061b4ba7983718fd7e896462d15c11fdb1f714c64c805dbfa5c22afb9f`. Gli altri sorgenti, specifiche, dipendenze e configurazioni della campagna corrispondono agli hash registrati.

La ricompilazione separata con lo stesso compilatore/configurazione conferma che creazione e runtime di Property sono identici dopo la rimozione del solo metadato CBOR finale; TAG e LiquidityPool coincidono anche includendo il metadato. Non è una nuova esecuzione delle 34 prove sul nuovo hash: l'equivalenza riguarda il codice eseguibile comparato e non tutti gli effetti possibili dell'identità del bytecode (per esempio codehash). [current-bytecode-comparison.json](results/current-bytecode-comparison.json) riporta i confronti e gli hash; [proven-bytecode.json](results/proven-bytecode.json) conserva bytecode e metadati della campagna. [current-manifest.json](results/current-manifest.json) registra i sorgenti correnti separatamente dal manifesto storico.

Gli script verificano ora che gli hash dei sorgenti/configurazioni corrispondano al manifesto del build prima di avviare prove o riprese. In caso di modifica richiedono un nuovo build e nuove prove, evitando di attribuire silenziosamente risultati storici a nuovi sorgenti. Nessuna modifica alla logica dei contratti è stata introdotta da questa campagna.

La ripresa campaign-2 ha concluso entrambe le prove con codice 0 del prover. L'invocazione esterna ha successivamente segnalato un errore di parsing shell mentre lo script veniva aggiornato: non è classificato come fallimento delle prove. Il file definitivo supera `bash -n`; gli stati sono ricavati dal database APR, non dal codice di uscita del wrapper.

Anche sulla versione corrente sono stati rieseguiti default (154/154), security (154/154), formal con 10.000 input fuzz (40/40) e coverage. Le percentuali di produzione sono rimaste identiche. [current-test-summary.json](results/current-test-summary.json) collega i conteggi ai log completi. Questi esiti concreti non sostituiscono le dimostrazioni formali mancanti.

Le ultime riprese limitate hanno assegnato altri 5 minuti a initialLiquidity/roundTrip e 3 minuti a swap/depositAfterValuation, con step-timeout 60s; non hanno chiuso ulteriori proprietà. [campaign-3-liquidity](results/campaign-3-liquidity/) e [campaign-3-conversion](results/campaign-3-conversion/) conservano log, risorse e la nota sulla distinzione fra sorgenti correnti e artefatti storici usati. Il selettore swap comprendeva anche swapMinimumRollback, già dimostrata. Le interruzioni/timeout non sono controesempi.

Restano da dimostrare initialLiquidity, roundTrip, swap e depositAfterValuation; i due harness TAGDeploy richiedono una diversa gestione del deploy simbolico o una versione del motore che lo supporti. Ulteriore lavoro può suddividere i percorsi sqrt/mulDiv e introdurre soltanto lemmi verificati separatamente. Non sono stati ristretti gli importi né assunti lemmi per ottenere artificialmente PASSED. La campagna è conclusa con questi limiti espliciti, non con una dichiarazione di correttezza universale.

La lettura finale APR conferma 34/4/2. I quattro grafi incompleti hanno rispettivamente 128 nodi pending (initialLiquidity), 68 (roundTrip), 68 (swap), 2 (depositAfterValuation), tutti senza nodi failing o stuck. Il controllo degli hash è stato verificato sia sul caso invariato (accettato) sia sulla modifica reale di Property (rifiutata), con output in [source-guard.log](results/source-guard.log).
