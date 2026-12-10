# Conversione Property ↔ TAG

Il contratto `ConversionPool` custodisce le quote Property depositate ed emette o brucia TAG della stessa categoria. Gli scambi TAG ↔ USDT avvengono su un mercato esterno. USDT rimane il token per il pagamento del gas nel wallet tramite paymaster.

## Conversione

- Registrare la Property con `addAllowedProperty` e collegarla al proxy tramite `setPool`. I codici categoria sono confrontati esattamente.
- Approvare le quote Property da versare e chiamare `propertyToTAG(property, amount, minTAGAmount)`. Il primo deposito emette un TAG per USD di collaterale, in unità a sei decimali. I depositi successivi usano il rapporto corrente tra valore e supply TAG.
- Chiamare `TAGtoProperty(property, amount, minPropertyAmount)` per bruciare i TAG dal saldo del chiamante e ricevere quote della Property selezionata. Il riscatto verifica il collaterale registrato, e l’ultimo riscatto può rilasciare il residuo se il valore è interamente coperto dalla Property selezionata.
- Il valore TAG segue il collaterale registrato e le rivalutazioni. Entrambi i versi arrotondano per difetto e applicano il minimo di output della chiamata.

## Deploy Sepolia

Eseguire `forge build`, poi `node scripts/simulate-sepolia-category.mjs`. Dopo una simulazione riuscita, `node scripts/deploy-sepolia-category.mjs --broadcast` usa il signer Sepolia configurato e registra proxy, ricevute, hash e collegamenti in `deployments/ethereum/sepolia/ITA03A-conversion-v1`. Il percorso Property usa `node scripts/deploy-property-sepolia.mjs` per il preflight e `--broadcast` per la pubblicazione. Conservare il manifest del deploy originale ITA03A come storico.

## Verifiche

`forge test --summary` include il convertitore, il deploy, le suite immobiliari e le prove storiche. Il software AMM e il deploy EVM precedente sono in `verification/legacy` per riproducibilità. I report di verifica e gli artefatti archiviati descrivono le versioni originali.

## Archivio legacy TRON/Nile

La [procedura TRON](TRON.md), i [rapporti Nile](deployments/nile/README.md) e la
[revisione ITA03A](deployments/nile/ita03a-v2/README.md) conservano indirizzi,
transazioni, costi e risultati originali. Il codice applicativo non usa questi indirizzi; richiede deployment Ethereum
verificati configurati esplicitamente.
Le vecchie prove EVM/TVM restano legate ai rispettivi hash e non diventano
valide per la nuova rete con questo aggiornamento.

