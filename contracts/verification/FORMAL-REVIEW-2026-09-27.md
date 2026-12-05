> Documento storico: riferimenti a versioni “correnti”, conteggi e risultati valgono per la revisione e gli hash registrati nel testo originale. Il ritorno a Ethereum L1 non rende queste prove valide per un nuovo deployment. Conservare manifesti e log; eseguire nuove verifiche sul build EVM destinato a mainnet/Sepolia.

# Riesame formale del bytecode corrente — 27 settembre 2026

## Perimetro e criterio

Questo riesame riguarda `Property`, `TAG`, `LiquidityPool`, il proxy trasparente e `ProxyAdmin` nello stato di questo repository. Si assume un amministratore del pool e degli upgrade fidato. Il token Quote dei test è una seconda `Property`, non USDT distribuito su rete. Wallet Android, RGB/Lightning, custodia delle chiavi, token e rete di destinazione non sono coperti.

Una prova Kontrol dimostra soltanto l'assert dello specifico harness, dal suo stato iniziale e sotto le sue precondizioni e il modello KEVM. I test Foundry, anche con 10.000 casi fuzz, non dimostrano proprietà su tutti gli input. Nessuno dei due fornisce una certezza assoluta di sicurezza o un'autorizzazione all'uso con fondi reali.

## Modifiche alle specifiche e al runner

- `test/formal/Pool.t.sol`: proprietà sulla contabilità aggregata di microdepositi, sulla diluizione dopo mint annuale, sulla somma del collaterale di due immobili e sul rifiuto del riscatto dell'intera supply contro un solo immobile. Il test di whitelist verifica il rollback anche quando il chiamante è `ProxyAdmin`, che viene respinto dal proxy prima di raggiungere `Ownable`.
- `test/formal/Proxy.t.sol`: nuovi harness per inizializzazione atomica, blocco della reinizializzazione del proxy e dell'implementazione, isolamento di due proxy e rifiuto dell'upgrade da parte di un chiamante simbolico non proprietario.
- `test/liquidityPool.t.sol`: il fuzz sull'ownership riconosce l'errore specifico del proxy per `ProxyAdmin`, con un caso deterministico aggiuntivo. Il precedente assert assumeva erroneamente che ogni chiamante non owner raggiungesse `Ownable`.
- `scripts/formal.sh`: il manifesto viene generato dopo `kontrol build`, includendo anche gli import comparsi nei nuovi artefatti. Il comando `suites --reinit` raggruppa le proprietà per contratto di test e riusa il setup nel gruppo; il vecchio comando `all` resta disponibile.

## Verifiche già concluse

| Verifica | Esito |
| --- | --- |
| Smoke Kontrol positivo e negativo | Positivo `PASSED`; negativo con violazione terminale dell'assert, senza nodi pendenti |
| `FOUNDRY_PROFILE=security forge test --summary` | 225 passati, 0 falliti; 10.000 casi fuzz; invariante 1.000 sequenze da 100 chiamate |
| `FOUNDRY_PROFILE=formal forge test --fuzz-runs 10000 --summary` | 50 passati, 0 falliti |
| `npm run validate:upgrades` | V1 e V2 di test valide; layout incompatibile respinto |

SHA-256 dei sorgenti di produzione esaminati:

```text
4fd50728f46b516f7e71710861d2b128d83ade10a695596037795d8db33bb149  src/liquidityPool.sol
3d4299cafd6f13aa44ba13829b8a38cb67122d0d0477850e10756b15d55099fb  src/Tokens/Property.sol
54e7f79c4183bdf71601afc218a757ebce6191ba23a76cd50f21f7b52662da87  src/Tokens/TAG.sol
```

I corpi del runtime bytecode, privati dei metadati CBOR finali, coincidono tra i profili Foundry ordinario e formale per i cinque contratti principali. Gli hash degli artefatti completi differiscono per i metadati; anche il codice di creazione del proxy incorpora metadati di una dipendenza. Il manifesto di prova registra gli hash completi e le impostazioni del build formale: non si afferma che il bytecode completo del profilo ordinario sia identico.

## Esito Kontrol della nuova campagna

La campagna da zero con `suites --reinit`, 2 worker e 20 minuti massimi per suite è in [run-DN6IFd20](runs/run-DN6IFd20/). Le prime riprese senza `--reinit` sono registrate in [run-RRTmQRjR](runs/run-RRTmQRjR/), [run-Umt9kRlZ](runs/run-Umt9kRlZ/), [run-KjKfeUEA](runs/run-KjKfeUEA/) e [run-j81GsR2h](runs/run-j81GsR2h/). Dopo cinque riprese individuali con limite di 40 minuti ciascuna, la [lista APR aggiornata](runs/run-HIJXKIgO/list.log) registra **43 proprietà `PASSED`**, 3 `PENDING` e 4 `FAILED` su 50, considerando l'esito più recente di ogni proprietà. Nessuna prova è stata ammessa manualmente. La [matrice delle 50 proprietà](properties-current.csv) collega sorgente, precondizioni, postcondizioni, proof ID ed esito; il [manifesto](runs/run-DN6IFd20/manifest.json) registra gli hash del build.

| Suite | Dimostrate | Pendenti | Fallite nel prover |
| --- | ---: | ---: | ---: |
| PropertyFormal | 9 | 1 | 0 |
| TAGFormal | 6 | 0 | 0 |
| TAGDeployFormal | 0 | 0 | 2 |
| TokenFailuresFormal | 3 | 0 | 0 |
| PoolFormal | 19 | 2 | 2 |
| DepletionFormal | 1 | 0 | 0 |
| ProxyFormal | 5 | 0 | 0 |

I due fallimenti `TAGDeployFormal` terminano con `EVMC_REVERT` senza motivo per il modello simbolico `supply = 1, amount = 0` durante il deploy; hanno anche nodi pendenti. Nei rispettivi nodi APR falliti (`55` e `56`) è presente `computeValidJumpDestsAux` sull'initcode con supply simbolica. Lo stesso scenario concreto eseguito con il contratto reale in [TAGDeployConcreteWitness.s.sol](diagnostics/TAGDeployConcreteWitness.s.sol) completa con successo (`forge script verification/diagnostics/TAGDeployConcreteWitness.s.sol --target-contract RothbitTAGDeployWitness --sig 'run()' -vv`). Questa è una diagnosi di limite del percorso di costruzione simbolica nella versione fissata di Kontrol, non un controesempio confermato di TAG. Non si convertono i due `FAILED` in prove superate.

Le tre prove ancora `PENDING` sono `PropertyFormal.test_twoStepOwnership` (1 nodo pendente), `PoolFormal.test_swap` (167) e `PoolFormal.test_depositAfterValuation` (4). Nessuna ha nodi `failing` o `stuck`. Sono incomplete, non controesempi. Le altre due proprietà del pool inizialmente pendenti sono ora `FAILED` nel prover, ma i rispettivi percorsi falliti sono discussi sotto e non costituiscono vulnerabilità Solidity confermate. Il timeout della ripresa di `TokenFailuresFormal` è avvenuto dopo la conclusione dei due test: entrambi sono `PASSED` nella lista APR aggiornata con zero nodi pendenti. Nessun esito della vecchia campagna viene attribuito al bytecode corrente.

## Riprese individuali del 28 settembre 2026

Ogni prova è stata ripresa senza reinizializzarla, con un solo worker e limite massimo di 40 minuti. I numeri di nodi si riferiscono al grafo APR registrato dopo il tentativo.

| Prova | Esito | Evidenza |
| --- | --- | --- |
| `PoolFormal.test_depositAfterValuation` | `PENDING` dopo 40 minuti; 30 nodi, 4 pendenti, 0 falliti | [log](runs/run-d3v89mNC/proof.log) |
| `PropertyFormal.test_twoStepOwnership` | `PENDING` dopo 40 minuti; 926 nodi, 1 pendente, 0 falliti | [log](runs/run-M6yL3P1K/proof.log) |
| `PoolFormal.test_initialLiquidity` | `FAILED` dopo circa 15 minuti; 531 nodi, 128 pendenti, 1 fallito | [log](runs/run-TjUANYvY/proof.log) |
| `PoolFormal.test_roundTrip` | `FAILED`; 412 nodi, 119 pendenti, 1 fallito. L'estrazione del modello dopo il fallimento è stata interrotta perché non terminava; il grafo APR è rimasto salvato. | [log](runs/run-0unSs60w/proof.log) |
| `PoolFormal.test_swap` | `PENDING` dopo 40 minuti; 630 nodi, 167 pendenti, 0 falliti | [log](runs/run-Om1OE7wp/proof.log) |

I due nuovi nodi falliti del pool terminano con `Panic(0x12)` (divisione per zero) nel percorso simbolico di `Math.sqrt`. Per `test_initialLiquidity`, il modello riporta `a = 2`, `b = 1` e richiede che `(a * b + 1) >> 1` sia zero, mentre con quei valori è 1. Per `test_roundTrip`, il percorso combina `a, b > 1000` con la condizione che `((a * b) / 384 + 384) >> 1` sia zero; il termine è almeno 192. Il [witness aritmetico concreto](diagnostics/SqrtConcreteWitness.s.sol), eseguito con `forge script`, conferma il risultato di `Math.sqrt(2)` e il passo di Newton per `1001 * 1001`. Queste condizioni incompatibili indicano controesempi simbolici spuri per i due percorsi; non dimostrano però gli assert dei test, che rimangono aperti. Occorre riformulare o suddividere queste specifiche, oppure fornire al prover i lemmi aritmetici necessari. Aumentare ancora il timeout, da solo, non risolve i percorsi falliti.

## Rischi da comunicare

- **Potere amministrativo sul collaterale e sugli upgrade:** l'owner può autorizzare immobili con valutazioni iniziali arbitrarie e l'owner di `ProxyAdmin` può sostituire la logica. Il [witness storico](SECURITY-REVIEW-2026-09-23.md) mostra che un amministratore malevolo può drenare la riserva Quote. Questo rischio è fuori dall'ipotesi di amministratore fidato; i test non verificano la governance reale.
- **Output senza minimo in `propertyToTAG`:** la firma non accetta un minimo netto di TAG. Il witness storico mostra che una rivalutazione lecita tra preventivo e inclusione cambia il numero di TAG ricevuti. È un rischio di slippage, non una prova di furto da parte di un utente ordinario.
- **Swap con output zero:** se il chiamante imposta `minAmountOut = 0`, uno swap piccolo può consumare l'input senza dare token in uscita. La suite ne documenta il comportamento; l'interfaccia che prepara la transazione deve applicare un minimo adatto all'utente.
- **Limiti della precisione:** emissioni e rivalutazioni che lascerebbero supply TAG positiva e valore zero vengono annullate. Questo preserva la relazione contabile ma può rendere impossibile quella specifica operazione finché le condizioni economiche non cambiano.

Questi rilievi non sostituiscono una revisione indipendente della versione finale e della configurazione distribuita. Nessun sorgente di produzione è stato modificato in questo riesame.

## Giudizio operativo

Nel perimetro di amministratore fidato non è emerso un exploit grave confermato a disposizione di un utente ordinario. Le prove incomplete, il token Quote simulato, l'assenza di invarianti induttive globali e i rischi di output sopra indicati impediscono di concludere che i contratti siano sicuri al 100% o pronti per custodire fondi reali sulla sola base di questa campagna. Prima della distribuzione occorrono una revisione indipendente del bytecode/configurazione finale e test di integrazione con i token effettivi.
