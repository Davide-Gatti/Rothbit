# DAO Property

Distribuire l'implementazione `PropertyDAO` e un `TransparentUpgradeableProxy` OpenZeppelin per immobile. Passare al costruttore del proxy l'indirizzo dell'implementazione, il proprietario del `ProxyAdmin` e la chiamata codificata a `initialize(property, deedHash, deedReference, suspension, designationRegistrar)`. Il proxy viene inizializzato nella stessa transazione. Usare l'indirizzo del proxy per le chiamate, il dominio delle firme e le integrazioni.

La Property deve essere già collegata alla propria pool. Passare l'hash Keccak-256 dell'atto completo accettato, un riferimento che consenta di leggerlo, l'indirizzo della fonte storica della sospensione e l'indirizzo di servizio Rothbit per la designazione iniziale. Prima di configurare un'emissione, verificare il bytecode e gli slot ERC-20 nei suoi artefatti. La DAO usa Property dirette con sei decimali, saldi nello slot di mapping 0 e totale emesso nello slot 2. Il test locale copre anche il bytecode storico archiviato del deployment Sepolia.

## Aggiornamenti

Per aggiornare la DAO, verificare la compatibilità dello storage e provare su Sepolia prima di chiamare `ProxyAdmin.upgradeAndCall`. Il proprietario del `ProxyAdmin` autorizza l'upgrade. Il registrar gestisce la prima designazione. Un upgrade compatibile conserva indirizzo, voti, mandati e collegamento alla custodia.

Quando la versione definitiva sarà verificata, il proprietario può chiamare `renounceOwnership()` sul `ProxyAdmin` della DAO. Con l'implementazione attuale, la rinuncia impedisce definitivamente altri upgrade e la DAO continua a funzionare allo stesso indirizzo. Prima della rinuncia, verificare che la versione definitiva esponga solo il percorso di aggiornamento del proxy. Una DAO già distribuita direttamente richiede una nuova istanza per usare il proxy.

## Primo Beneficiario

Dopo il deploy, il Proprietario comunica la designazione a Rothbit fuori dalla blockchain. Rothbit registra l'indirizzo designato con `registerInitialDesignation(wallet)` e, su istruzione del Proprietario, può aggiornarlo o registrarne il ritiro indicando l'indirizzo zero fino al primo insediamento. La DAO registra il portafoglio designato senza indicare se appartiene al Proprietario. Il designato assume il primo incarico con `acceptInitialMandate(designationNumber, acceptedDeed, authorization)`. Rothbit può inoltrare l'accettazione firmata dal designato. La DAO richiede l'hash dell'atto e almeno 5.250.000 Property dirette sul portafoglio designato.

L'operazione registra l'incarico nella DAO. Il riconoscimento giuridico segue la finalizzazione Ethereum. Dopo il primo incarico, le consultazioni gestiscono conferma, revoca, sostituzione ed elezione in caso di vacanza. Il Proprietario esaurisce il proprio potere di designazione con il primo insediamento.

## Votazioni
- `propose` registra l'hash del contenuto e il riferimento alla proposta. Può includere la candidatura del proponente.
- `recordSnapshot` riceve l'intestazione RLP del blocco precedente alla proposta, la prova dell'account Property e la prova di storage del totale emesso. Usare un nodo Ethereum che serva l'intestazione grezza e `eth_getProof` al blocco indicato da `getConsultation`. La chiave del totale è `bytes32(uint256(2))`. La chiave di un saldo è `keccak256(abi.encode(wallet, uint256(0)))`. Passare gli array `accountProof` e `storageProof[].proof` restituiti dal nodo.
- `nominate` registra una candidatura e l'accettazione dell'atto. `vote` riceve la prova di storage del saldo del votante allo stesso blocco. L'indirizzo zero indica la revoca dell'incarico.
- `recordOutcome` registra il risultato a votazione chiusa. `resign(mandateId, authorization)` conclude l'incarico al timestamp del blocco che include la transazione. Tutti gli orari sono timestamp Unix.

Per una chiamata diretta, impostare `Authorization.wallet` all'indirizzo chiamante e lasciare la firma vuota. Per un inoltro, il dominio EIP-712 usa nome `PropertyDAO`, versione `1`, chain ID e indirizzo della DAO. Firmare il tipo `Authorization(address wallet,uint8 action,uint256 referenceId,bytes32 dataHash,uint256 deadline)`. Le azioni e i dati firmati sono:

| Azione | Valore | Riferimento | `dataHash` |
| --- | --- | --- | --- |
| Proposta | 0 | Prossimo ID consultazione | `keccak256(abi.encode(subject, keccak256(bytes(referenceURI)), nominateProposer, deedHash))` |
| Candidatura | 1 | ID consultazione | Hash dell'atto accettato |
| Voto | 2 | ID consultazione | `bytes32(uint256(uint160(choice)))` |
| Dimissioni | 3 | ID incarico | `bytes32(0)` |
| Accettazione primo incarico | 4 | Numero della designazione in corso | Hash dell’atto accettato |

La DAO applica il calendario dal timestamp di registrazione della proposta. Il riconoscimento giuridico segue la finalizzazione di Ethereum. Il contratto verifica il minimo all'accettazione del primo incarico, alla candidatura e alla registrazione dell'esito elettorale. Le Property già emesse consentono trasferimenti successivi anche sotto il minimo dell'incarico. L'atto, i riferimenti pubblicati e la documentazione della votazione devono rimanere consultabili.

## Verifica delle prove Ethereum

Il denominatore del quorum è il totale emesso al blocco di riferimento, comprese le Property detenute dalla pool. L'indirizzo della pool è escluso dal voto, dalla candidatura e dalle proposte.

`PropertySnapshot` collega le prove al blocco scelto dalla DAO, controlla il codice della Property e legge gli slot del token. Le prove di inclusione e la decodifica RLP usano `TrieProof` e `RLP` dalla dipendenza OpenZeppelin esistente. Una prova incompleta o incompatibile con la radice blocca la registrazione. Un portafoglio senza saldo non può fornire una prova di inclusione di un saldo positivo.

La DAO richiede Solidity 0.8.31 e target EVM Cancun o successivo. Impostare `evm_version = "cancun"` nel profilo Foundry usato per compilarla ed eseguirne i test. Per il build storico TRON mantenere `evm_version = "paris"` ed escludere la DAO con `skip = ["**/DAO/**", "**/propertyDAO.t.sol"]`.

## Sospensione e spareggio

La fonte deve implementare `IPropertySuspension.statusAt(property, wallet, timestamp)`. Deve fornire lo stato efficace verificabile all'istante richiesto secondo l'articolo 13 dell'atto e restituire `Unknown` se mancano dati o finalizzazioni. L'indirizzo della fonte è fissato al deploy. Per l'uso operativo serve un'implementazione collegata alle prove effettive della sospensione e della ripresa. Il repository contiene un simulatore per i test.

La DAO consulta la fonte solo se la priorità del Beneficiario può cambiare il vincitore. Basta che il Beneficiario risulti sospeso all'apertura o alla chiusura perché prevalga l'ultimo voto tra le opzioni a pari merito. Se la priorità è decisiva e i dati disponibili non bastano a determinarla, `recordOutcome` restituisce `SuspensionStatusPending` prima di `nextProposalAt`. La funzione può essere richiamata quando la fonte dispone dei dati.

Da `nextProposalAt`, 30 giorni dopo la chiusura del voto, chiunque può usare `recordOutcome` per chiudere una consultazione ancora priva di snapshot o con uno spareggio decisivo ancora irrisolvibile. L'esito `TechnicallyInvalid` lascia intatto l'incarico e permette una nuova proposta. Se a quel punto i dati sono disponibili, `recordOutcome` applica le regole ordinarie. Da quel termine, una lettura della sospensione che fallisce, restituisce un dato non valido o supera il limite di 4 milioni di gas è trattata come indisponibile. Per la fonte `PropertyFees`, contabilizzare gli eventuali arretrati con `refreshTerms` entro il termine per mantenere la lettura eseguibile.

La votazione termina a `closesAt`. L'esito si può registrare da un timestamp successivo. La DAO legge comunque lo stato di sospensione a `closesAt`, includendo i cambi di stato avvenuti a quell'istante.

## Test Foundry

Eseguire `forge test --match-contract PropertyDAOTest`. Per includere il test del bytecode storico, copiare il relativo artefatto nella cartella di build leggibile da Foundry e passare il percorso alla suite.

```bash
mkdir -p out/dao-fixtures
cp deployments/ethereum/sepolia/ITA03A/properties/property-500000-f692ff3297bc7f9a9d6b20df10ee7de97af5f492/artifacts/Property.json out/dao-fixtures/LegacyProperty.json
DAO_LEGACY_PROPERTY_ARTIFACT=out/dao-fixtures/LegacyProperty.json forge test --match-contract PropertyDAOTest
```
