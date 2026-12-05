> Archivio storico TRON/Nile: procedure e risultati conservati nella loro forma originale. L’applicazione usa ancora questa implementazione legacy. Il requisito attivo è Ethereum L1 mainnet, con prove su Sepolia; questi indirizzi, transazioni e verifiche non attestano un deployment Ethereum.

# Deployment Nile ITA03A — Property da 300.000 USD

Stato: **distribuito e verificato**, con sette transazioni di deployment e un trasferimento, tutti confermati e risultato TVM SUCCESS. Verifica indipendente: `2026-10-09T19:31:20.312Z`. Rete TRON Nile, chain ID `3448148188`; compilatore nativo TRON `0.8.31`, target Paris e optimizer 200.

- TAG: [TP3W2FX4kyAXcmsRqdehzZ3seDP214uEqV](https://nile.tronscan.org/#/contract/TP3W2FX4kyAXcmsRqdehzZ3seDP214uEqV/code).
- LiquidityPool: [TQFA3yKMwAMhL4P79PEzmZvPFgeQ2P73RQ](https://nile.tronscan.org/#/contract/TQFA3yKMwAMhL4P79PEzmZvPFgeQ2P73RQ/code).
- TransparentUpgradeableProxy: [TKj5aPwVmPFLpVp2c3kKvmWwjorDqgSGtf](https://nile.tronscan.org/#/contract/TKj5aPwVmPFLpVp2c3kKvmWwjorDqgSGtf/code).
- ProxyAdmin: [TAPc5L54HU9G2vtP8KHRnHFa1JY7Y5YBvR](https://nile.tronscan.org/#/contract/TAPc5L54HU9G2vtP8KHRnHFa1JY7Y5YBvR/code).
- Property: [TSTR86GV9aKUyTw5GSNQoZYqeYkRfdUcd1](https://nile.tronscan.org/#/contract/TSTR86GV9aKUyTw5GSNQoZYqeYkRfdUcd1/code).

La pool usata dall’app è il **TransparentUpgradeableProxy**, non l’implementazione. TAG, pool e Property restituiscono la categoria esatta `ITA03A`. Il TAG ha nome `TAG`, simbolo `ITA03A` e sei decimali. La Property ha nome `Rothbit Demo Property`, simbolo `RDEMO`, sei decimali e valore totale 300.000 USD (`300000000000` unità minime USD).

Owner dei contratti e del ProxyAdmin: `TYb2sanu4gBP1dfFzSc4Ap5WDSecfxjws1`. Tutti i 21.000.000 RDEMO iniziali (`21000000000000` unità minime) sono stati trasferiti a `TXyANctgR92QW4RAGpHSYkPJ39GPcyo63U`; il wallet di deployment ha saldo zero di questa Property. L’ownership amministrativa del contratto resta al deployer. L’app mostra le sole Property della nuova pool possedute dal wallet attivo; la Property precedente non appartiene a questa pool.

I collegamenti TAG → pool e Property → pool sono definitivi; la Property è autorizzata dalla whitelist. Supply e valore TAG, riserve, liquidità e Property depositate restano zero: non è stata avviata liquidità né depositato collaterale.

| Operazione | Transazione | Blocco | TRX di test |
| --- | --- | ---: | ---: |
| TAG | [099518fd058185550af9fe6f00f27c7329d66783545a5d70091afaf3102211a2](https://nile.tronscan.org/#/transaction/099518fd058185550af9fe6f00f27c7329d66783545a5d70091afaf3102211a2) | 71680881 | 93.8445 |
| LiquidityPool | [12876d8b9cf0db9e403ab5289295fe7b53a0983de3710a4ddc83e2fb7d281eff](https://nile.tronscan.org/#/transaction/12876d8b9cf0db9e403ab5289295fe7b53a0983de3710a4ddc83e2fb7d281eff) | 71680901 | 368.1583 |
| TransparentUpgradeableProxy | [9d604b428ff3b334f356125bf23b4196c07a5e58ad5de440c897e5a1e438f6ed](https://nile.tronscan.org/#/transaction/9d604b428ff3b334f356125bf23b4196c07a5e58ad5de440c897e5a1e438f6ed) | 71680921 | 72.7821 |
| TAG.setPool | [3e65ee6fe56b0febdc9a8876fa3e4f8780e090b5467aa923ae1e328d0d76356b](https://nile.tronscan.org/#/transaction/3e65ee6fe56b0febdc9a8876fa3e4f8780e090b5467aa923ae1e328d0d76356b) | 71680942 | 2.5957 |
| Property | [4c6db87c2d01e0af065770bd59a35677263cba87ee38bb941d796260c873dc14](https://nile.tronscan.org/#/transaction/4c6db87c2d01e0af065770bd59a35677263cba87ee38bb941d796260c873dc14) | 71680973 | 138.1507 |
| Pool.addAllowedProperty | [a6b78739406b4781ed28ed45a0231684a3f6436d4d08ebb5e2c52bfe7873e6ef](https://nile.tronscan.org/#/transaction/a6b78739406b4781ed28ed45a0231684a3f6436d4d08ebb5e2c52bfe7873e6ef) | 71680994 | 2.7522 |
| Property.setPool | [f8eefdfc64a4fc14591194b52f6b869ab80e0ceacf8c1f98d5d88cc31c00102a](https://nile.tronscan.org/#/transaction/f8eefdfc64a4fc14591194b52f6b869ab80e0ceacf8c1f98d5d88cc31c00102a) | 71681014 | 2.8920 |
| Property.transfer | [7e2fcbd59a81da4a968bf3785889e090db1b59e93aafd1472305b00e564bcb7f](https://nile.tronscan.org/#/transaction/7e2fcbd59a81da4a968bf3785889e090db1b59e93aafd1472305b00e564bcb7f) | 71681386 | 3.1494 |

Costo complessivo: **684.3249 TRX di test**. Saldo wallet dopo le operazioni: **1711.9387 TRX di test**. Il rifornimento Telegram è stato di 2.000 TRX. Nessuna operazione mainnet.

Gli artefatti e le ABI sono in `artifacts/`, i journal riprendibili in `deployment.json` e `property.json`, il report indipendente in `verification.json`. La verifica controlla receipt, bytecode runtime, slot ERC-1967, owner, categorie, valore/supply Property, whitelist, collegamenti e rifiuto di reinizializzazione/mint TAG amministrativo. Le simulazioni del preflight in `preflight.json` restano come evidenza antecedente al rifornimento.

Ripetere la verifica in sola lettura dalla cartella `contracts`:

```sh
NILE_DEPLOYMENT_DIR=deployments/nile/ita03a-v2 npm run verify:nile
```

L’app usa il proxy di questa revisione in `runtime/propertyPortfolio.ts`. Le cache del portafoglio e del totale includono l’indirizzo della pool. Gli artefatti storici nella cartella superiore sono conservati: questa esecuzione distribuisce nuove istanze e non modifica i contratti precedenti.


Verifica delle letture effettive dell’app: `app-verification.json` registra la scoperta della nuova Property dal codice di `runtime/propertyPortfolio.ts`, saldo e supply di 21.000.000 RDEMO, valore totale di 300.000 USD e assenza della Property storica. Typecheck e 32 test del portafoglio/riepilogo passati dopo il cambio della pool. I 16 file dei deployment storici sono rimasti byte per byte invariati.


Il trasferimento di tutti i 21.000.000 RDEMO al destinatario richiesto è registrato in `property-transfer.json`, con receipt TVM SUCCESS e saldi sullo stato solidificato: mittente `0`, destinatario `21000000000000`. Costo del trasferimento: 3,1494 TRX di test. La verifica indipendente include anche questa transazione.
