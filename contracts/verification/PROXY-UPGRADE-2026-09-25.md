> Documento storico: riferimenti a versioni “correnti”, conteggi e risultati valgono per la revisione e gli hash registrati nel testo originale. Il ritorno a Ethereum L1 non rende queste prove valide per un nuovo deployment. Conservare manifesti e log; eseguire nuove verifiche sul build EVM destinato a mainnet/Sepolia.

# Transparent proxy — 25 settembre 2026

LiquidityPool usa ora un initializer e lo storage del proxy. La distribuzione inizializza il proxy atomicamente; l'implementazione ha gli initializer disabilitati. Pool e ProxyAdmin hanno inizialmente lo stesso owner e ownership indipendenti. La logica economica e i contratti TAG/Property non sono stati modificati.

OpenZeppelin Contracts e Contracts Upgradeable sono bloccati alla versione 5.7.0; il validatore Upgrades Core alla 1.46.0. I sorgenti e i parametri verificati sono identificati dal [manifesto](results/proxy-upgrade-2026-09-25/inputs.json).

## Risultati

| Verifica | Risultato |
| --- | --- |
| Regressione default, prima degli ultimi due test aggiunti | 222 passati, 0 falliti |
| Suite proxy e script di deploy finali | 16 passati, 0 falliti |
| Profilo security, suite finale completa | 224 passati, 0 falliti; 10.000 casi per test fuzz |
| Invarianti security | 1.000 sequenze, 100.000 chiamate, 0 revert; upgrade incluso |
| Profilo formal con Foundry | 41 passati, 0 falliti; 10.000 casi per test fuzz |
| Copertura LiquidityPool | Righe 203/203, istruzioni 231/231, funzioni 15/15, rami 121/127 |
| Dimensione runtime LiquidityPool | 23.369 byte; margine EIP-170 di 1.207 byte |
| OpenZeppelin V1 / V2 di test | Validazione riuscita |
| Layout incompatibile (`USDT`: address → uint256) | Respinto, anche usando build-info storici separati |
| Upgrade senza riferimento storico completo | Respinto dal wrapper prima del build |

I [log](results/proxy-upgrade-2026-09-25/) conservano gli output completi, inclusa la fixture negativa che deve riportare `FAILED`. Il comando complessivo `npm run validate:upgrades` termina con successo soltanto se V1/V2 sono valide e il layout errato è respinto.

Comandi principali eseguiti:

```sh
forge test --summary
forge test --match-contract 'Liquidity(Proxy|Deployment)Test' -vv
FOUNDRY_PROFILE=security forge test --summary
FOUNDRY_PROFILE=formal forge test --fuzz-runs 10000 --summary
FOUNDRY_OUT=out-coverage FOUNDRY_CACHE_PATH=cache-coverage forge coverage --report summary --no-match-contract LiquidityInvariantTest
FOUNDRY_PROFILE=upgrades forge build --sizes --skip test --skip script
npm run validate:upgrades
```

La prima esecuzione formal con 10.000 casi ha esaurito il precedente limite di 1.000.000 input scartati per tre test con precondizioni strette. Il limite è stato aumentato a 20.000.000: la ripetizione completa passa, senza cambiare le precondizioni né ridurre i casi richiesti.

## Garanzie e limiti

I test verificano inizializzazione, autorizzazioni, ownership indipendenti, isolamento tra proxy, conservazione dello stato attraverso un upgrade, rollback di una migrazione fallita, blocco dei reinitializer e reentrancy dalla prima chiamata e dopo l'upgrade. Le suite precedenti, inclusa la fault injection, operano ora attraverso il proxy.

Il validatore non salta il controllo del layout. Prima di consentire l'eccezione `constructor`, il wrapper verifica che l'unico errore riguardi il costruttore del `ReentrancyGuard` OpenZeppelin. Questo scrive soltanto nel proprio namespace sull'implementazione; lo stato zero del proxy è già non-entered. Il costruttore locale che disabilita gli initializer ha un'annotazione specifica. La V2 di test estende V1 senza un nuovo initializer V1 ed esercita un reinitializer V2 nei test.

Gli upgrade sono autorizzati da ProxyAdmin, ma correttezza del codice e compatibilità dello storage sono controlli di sviluppo: il proxy non li impone on-chain. Un amministratore malevolo può cambiare la gestione dei fondi. Non sono presenti timelock o multisig obbligatori; trasferimenti e rinunce delle due ownership restano indipendenti.

Nessun contratto è stato distribuito su rete. Nessuna istanza precedente è migrata. Questi risultati non sono un audit, una verifica di USDT su una rete specifica o nuove dimostrazioni Kontrol. I risultati formali simbolici e le revisioni precedenti restano limitati agli hash storici; la suite `formal` qui è stata eseguita con Foundry. I test fuzz e gli invarianti non dimostrano tutte le possibili sequenze.
