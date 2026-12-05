> Documento storico: riferimenti a versioni “correnti”, conteggi e risultati valgono per la revisione e gli hash registrati nel testo originale. Il ritorno a Ethereum L1 non rende queste prove valide per un nuovo deployment. Conservare manifesti e log; eseguire nuove verifiche sul build EVM destinato a mainnet/Sepolia.

# Migrazione dei test

Aggiornamento proxy: tutti i setup distribuiscono il pool tramite `helpers/PoolProxy.sol`, con inizializzazione atomica e owner esplicito. `test_constructorChecks` è ora `test_initializerChecks`; restano gli stessi casi invalidi. Le suite `liquidityProxy.t.sol` e `liquidityDeployment.t.sol` aggiungono verifiche su upgrade e script di deploy. Le prove Kontrol storiche non si estendono automaticamente al proxy.

I 148 test precedenti sono tracciati qui sotto. Le suite attuali contengono 154 test: 115 con i contratti del progetto (incluse le invarianti) e 39 avversariali con fault injection. Il conteggio delle funzioni non sostituisce la verifica delle asserzioni e della copertura.

## Criteri

- Token reali per flussi ordinari, autorizzazioni, arrotondamenti, overflow riproducibili tramite costruttori/API, integrazione e invarianti.
- Token simulati esclusivamente nelle suite avversariali per callback, ritorni anomali, errori artificiali di mint/burn, saldi/supply/valori corrotti e codice rimosso.
- Quote resta un’istanza Property: l’integrazione con USDT di rete richiede una suite su fork separata.

## Adattamenti rilevanti

- `test_propertyToTAGAddressZero`: il percorso reale fallisce prima sulla whitelist; non viene autorizzato artificialmente address(0).
- `test_propertyFeeBeforeInitializationUnavailableForSwap`: ora verifica il percorso realmente raggiungibile (fee TAG prima della liquidità, swap non disponibile e inizializzazione bloccata), invece di creare una riserva USDT nello storage.
- Gli intermedi aritmetici oltre uint256 vengono generati con supply/valori TAG iniziali estremi e Property reale, senza mint libero.
- `test_TAGtoPropertyEntireSupply` verifica che spendere tutto il saldo lasci le commissioni nel pool; `test_TAGtoPropertyDepletesGlobalSupply` copre separatamente supply e valore globali azzerati dopo una rivalutazione.
- `test_operationEventsNotEmittedOnRevert` usa errori ERC20 reali. I deficit artificiali e i rollback tardivi restano nelle suite avversariali.

## Corrispondenza completa

| Suite precedente | Test | Destinazione |
|---|---|---|
| `liquidityInvariant.t.sol` | `invariant_accountingAndCollateral` | [liquidityInvariant.t.sol](liquidityInvariant.t.sol) |
| `liquidityOperations.t.sol` | `test_initialDepositAndEvents` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_initialThreshold` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_initialProductOverflow` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_depositLimitsAndRounding` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_depositOtherLimitingToken` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_repeatPartialAndFinalWithdrawal` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_invalidInputs` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_zeroRoundedDepositAndWithdrawal` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_slippageAfterSwap` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_donationsCannotDiluteDepositors` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_transferFailuresRollback` | [adversarial/liquidityOperations.t.sol](adversarial/liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_emptyReturn` | [adversarial/liquidityOperations.t.sol](adversarial/liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_insufficientAllowanceOrBalance` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_missingBacking` | [adversarial/liquidityOperations.t.sol](adversarial/liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_initializerChecks` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_reentrancyAllDirections` | [adversarial/liquidityOperations.t.sol](adversarial/liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_inexactMintAndBurn` | [adversarial/liquidityOperations.t.sol](adversarial/liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_swapRejectsInexactTransfers` | [adversarial/liquidityOperations.t.sol](adversarial/liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_conversionRejectsInexactFee` | [adversarial/liquidityOperations.t.sol](adversarial/liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_roundTripFuzz` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_existingPoolLargeIntermediate` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityOperations.t.sol` | `test_finiteAllowanceConsumedExactly` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_depositMinimumAfterPropertyFee` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_feesAfterAllUsersExitStayWithPool` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_initialMinimumCannotCaptureDonation` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_liquidityCalculationOverflowReverts` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_feeMintFailureRollsBack` | [adversarial/liquidityOperations.t.sol](adversarial/liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_operationsRejectMissingBacking` | [adversarial/liquidityOperations.t.sol](adversarial/liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_finalCheckRejectsCallbackDeficit` | [adversarial/liquidityOperations.t.sol](adversarial/liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_swapEvent` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_propertyToTAGEvent` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_TAGtoPropertyEvent` | [liquidityOperations.t.sol](liquidityOperations.t.sol) |
| `liquidityOperations.t.sol` | `test_operationEventsNotEmittedOnRevert` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_setFakeData` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapUSDTtoTAG` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_swapTAGtoUSDT` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_swapReservesZero` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapAmountZero` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapInsufficientOutput` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapInsufficientAllowance` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapInsufficientBalance` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapInsufficientPoolBalance` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAG` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGRepeated` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGFuzz` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGRounding` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGNotAllowed` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGAddressZero` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGAmountZero` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGPropertyValueZero` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGTAGSupplyZero` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGCollateralRoundsToZero` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGTAGRoundsToZero` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGTAGValueZero` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGPropertySupplyZero` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGInsufficientAllowance` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGInsufficientBalance` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGTransferReverts` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGUpdateReverts` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGMintReverts` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyBurnReverts` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyUpdateReverts` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyTransferReverts` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoProperty` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyFuzz` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyRounding` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyAddressZero` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyNotAllowed` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyAmountZero` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyPropertyValueZero` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyTAGValueZero` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyPropertySupplyZero` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyTAGSupplyZero` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyAmountExceedsSupply` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyCollateralRoundsToZero` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyPropertyRoundsToZero` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyInsufficientOutput` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyInsufficientDeposit` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyInsufficientPoolBalance` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyInsufficientBalance` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyEntireSupply` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGReentrancy` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGTransferReturnsFalse` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGReadReverts` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyReentrancy` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyTransferReturnsFalse` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyReadReverts` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGDifferentUsers` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyDifferentUsers` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_propertyConversionsDifferentProperties` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyRepeated` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGValueOverflow` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGLargeIntermediate` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyLargeIntermediate` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_swapFuzz` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapZeroOutputAllowed` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapZeroOutputRejected` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapMinimumOutputFuzz` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapLargeAmount` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_swapRepeated` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_swapRoundTrip` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapDifferentUsers` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_swapInfiniteAllowance` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapAllowanceOneBelow` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapTransferReverts` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapTransferReturnsFalse` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapReentrancy` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapEmptyReturn` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapAmountOverflow` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapNumeratorOverflow` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_swapReserveOverflow` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapDenominatorOverflow` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_swapPropertyDataUnchanged` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapSequenceFuzz` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapTokenWithoutCode` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapMaximumMinimum` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_swapDirectDonation` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_addAllowedProperty` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_addAllowedPropertyUnauthorized` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_addAllowedPropertyAddressZero` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_addAllowedPropertyNewOwner` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_addAllowedPropertyDeposit` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_transferOwnership` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_transferOwnershipUnauthorized` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_transferOwnershipAddressZero` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_transferOwnershipSameOwner` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_transferOwnershipRepeated` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_transferOwnershipPoolDataUnchanged` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGFee` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyFee` | [liquidityRegression.t.sol](liquidityRegression.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyFeeMinimum` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyFeeAllowance` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGFeeMintReverts` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyFeeRollback` | [adversarial/liquidityPool.t.sol](adversarial/liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyToTAGFeeRounding` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_TAGtoPropertyFeeRounding` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `liquidityPool.t.sol` | `test_propertyFeeBeforeInitializationUnavailableForSwap` | [liquidityPool.t.sol](liquidityPool.t.sol) |
| `tokens.t.sol` | `test_initialStateAndERC20` | [tokens.t.sol](tokens.t.sol) |
| `tokens.t.sol` | `test_annualBoundariesAndNoCarry` | [tokens.t.sol](tokens.t.sol) |
| `tokens.t.sol` | `testFuzz_annualBudget` | [tokens.t.sol](tokens.t.sol) |
| `tokens.t.sol` | `test_propertyPermissionsAndOwnership` | [tokens.t.sol](tokens.t.sol) |
| `tokens.t.sol` | `test_invalidPropertyInputs` | [tokens.t.sol](tokens.t.sol) |
| `tokens.t.sol` | `test_invalidTAGInputsAndPool` | [tokens.t.sol](tokens.t.sol) |
| `tokens.t.sol` | `test_TAGPermissionsAndOwnership` | [tokens.t.sol](tokens.t.sol) |
| `tokens.t.sol` | `test_realTokenConversions` | [tokens.t.sol](tokens.t.sol) |
| `tokens.t.sol` | `test_conversionRollbackAndRounding` | [tokens.t.sol](tokens.t.sol) |
| `tokens.t.sol` | `test_failedBurnRollsBackFeeAndAccounting` | [tokens.t.sol](tokens.t.sol) |

## Casi aggiuntivi

- `test_TAGtoPropertyBurnFailureRollsBackFee` — `test/liquidityPool.t.sol`.
- `test_TAGtoPropertyDepletesGlobalSupply` — `test/liquidityRegression.t.sol`.
- `test_annualMintAndRevaluationAffectConversions` — `test/liquidityPool.t.sol`.
- `test_realLifecycle` — `test/liquidityInvariant.t.sol`.
- `test_swapFiniteAllowance` — `test/liquidityPool.t.sol`.
- `test_unlinkedPoolRollsBackDeposit` — `test/liquidityPool.t.sol`.

## Copertura misurata

`forge coverage --report summary --no-match-contract LiquidityInvariantTest` esegue 152 test (le due verifiche della suite di invarianti vengono eseguite separatamente da `forge test --summary`).

| Contratto | Linee | Rami | Funzioni |
|---|---:|---:|---:|
| Property | 100% (33/33) | 100% (15/15) | 100% (7/7) |
| TAG | 100% (27/27) | 100% (16/16) | 100% (8/8) |
| LiquidityPool | 100% (155/155) | 96,91% (94/97) | 100% (12/12) |

Prima del ripristino, il pool aveva 79/97 rami coperti (81,44%) nella stessa verifica. Il recupero comprende quindi 15 rami in più, oltre alle regressioni su aritmetica, sequenze di operazioni e isolamento dei saldi. La copertura strumentata non costituisce una prova di correttezza o sicurezza assoluta.
