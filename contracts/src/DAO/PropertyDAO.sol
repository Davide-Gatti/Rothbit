// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";

import {PropertySnapshot} from "./PropertySnapshot.sol";



/// @notice Funzioni della Property già emessa usate dalla DAO.
interface IDAOProperty {

    /// @notice Legge il saldo corrente di Property del portafoglio.
    function balanceOf(address wallet) external view returns(uint);

    /// @notice Legge il numero di decimali della Property.
    function decimals() external view returns(uint8);
    
    /// @notice Restituisce l’indirizzo della pool ufficiale collegata alla Property.
    function pool() external view returns(address);
}



/// @notice Fonte storica della sospensione efficace del godimento per immobile e portafoglio.
interface IPropertySuspension {

    enum Status { Unknown, NotSuspended, Suspended }

    /// @notice Restituisce lo stato verificato all'istante indicato, o Unknown se mancano dati.
    function statusAt(address property, address wallet, uint timestamp) external view returns(Status);
}



/// @notice Gestisce elezione, conferma e revoca del Beneficiario di un singolo immobile.
contract PropertyDAO is Initializable {

    error SuspensionStatusPending(uint consultationId);

    uint public constant PROPOSAL_MINIMUM = 1_000_000 * 10**6;
    uint public constant CANDIDATE_MINIMUM = 5_250_000 * 10**6;
    uint public constant VOTING_PERIOD = 10 days;
    uint public constant PROPOSAL_INTERVAL = 30 days;
    uint private constant SUSPENSION_READ_GAS = 4_000_000;

    bytes32 public constant AUTHORIZATION_TYPEHASH = keccak256(
        "Authorization(address wallet,uint8 action,uint256 referenceId,bytes32 dataHash,uint256 deadline)"
    );

    bytes32 private constant DOMAIN_TYPEHASH = keccak256(
        "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
    );

    enum Action { Propose, Nominate, Vote, Resign, AcceptInitialMandate }
    /// @dev Pending comprende la votazione aperta e quella chiusa in attesa di registrazione dell’esito.
    enum Outcome { Pending, NoQuorum, CandidateBelowMinimum, Elected, Confirmed, Revoked, MandateAlreadyEnded, TechnicallyInvalid }

    /// @dev La firma e la scadenza servono per le chiamate inoltrate da un altro indirizzo.
    struct Authorization {
        address wallet;
        uint deadline;
        bytes signature;
    }

    /// @dev latestLeader conserva l’opzione che ha ricevuto il voto più recente fra quelle al primo posto.
    struct Consultation {
        bytes32 subject;
        bytes32 snapshotHash;
        bytes32 snapshotStorageRoot;
        uint snapshotBlock;
        uint opensAt;
        uint closesAt;
        uint nextProposalAt;
        uint openingMandate;
        uint eligibleWeight;
        uint participation;
        uint leadingWeight;
        address latestLeader;
        bool tied;
        bool snapshotReady;
        Outcome outcome;
        address winningChoice;
    }

    /// @dev Un peso pari a zero indica che l’indirizzo non ha ancora espresso un voto valido.
    struct Ballot {
        address choice;
        uint weight;
    }

    struct Mandate {
        address wallet;
        uint startsAt;
        uint endsAt;
    }

    IDAOProperty public property;
    IPropertySuspension public suspension;
    address public pool;
    address public designationRegistrar;
    bytes32 public propertyCodeHash;
    bytes32 public deedHash;
    string public deedReference;

    uint public consultationCount;
    uint public mandateCount;
    address public initialDesignee;
    uint public designationNumber;

    mapping(uint => Consultation) private consultations;
    mapping(uint => Mandate) public mandates;
    mapping(uint => mapping(address => bool)) public candidates;
    mapping(uint => mapping(address => Ballot)) public ballots;
    mapping(uint => mapping(address => uint)) public choiceWeight;

    // Riserva slot per la DAO base prima dello storage di PropertyFeesDAO.
    uint[50] private __gap;

    event ConsultationProposed(uint indexed id, address indexed wallet, bytes32 indexed subject, string referenceURI);
    event SnapshotRecorded(uint indexed id, uint blockNumber, bytes32 blockHash, uint eligibleWeight);
    event CandidateRegistered(uint indexed id, address indexed wallet, bytes32 deedHash);
    event VoteRecorded(uint indexed id, address indexed wallet, address indexed choice, uint weight);
    event OutcomeRecorded(uint indexed id, Outcome outcome, address indexed winningChoice, uint indexed mandate);
    event InitialBeneficiaryDesignated(uint indexed designation, address indexed wallet);
    event InitialBeneficiaryInstalled(uint indexed mandate, uint indexed designation, address indexed wallet, bytes32 deedHash);
    event MandateEnded(uint indexed mandate, uint endsAt);



    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {

        _disableInitializers();
    }



    /// @notice Collega il proxy alla Property e abilita l'indirizzo di servizio Rothbit per il primo insediamento.
    function initialize(
        address _property,
        bytes32 _deedHash,
        string calldata _deedReference,
        address _suspension,
        address _designationRegistrar
    ) external virtual initializer {

        __PropertyDAO_init(_property, _deedHash, _deedReference, _suspension, _designationRegistrar);
    }



    function __PropertyDAO_init(
        address _property,
        bytes32 _deedHash,
        string calldata _deedReference,
        address _suspension,
        address _designationRegistrar
    ) internal onlyInitializing {

        require(_property.code.length != 0, "Property must be contract");
        require(_suspension.code.length != 0, "Suspension source must be contract");
        require(_deedHash != bytes32(0) && bytes(_deedReference).length != 0, "Missing deed");

        property = IDAOProperty(_property);
        require(property.decimals() == 6, "Invalid Property decimals");

        address officialPool = property.pool();
        require(officialPool.code.length != 0, "Property must be linked to pool");
        require(_designationRegistrar != address(0) && _designationRegistrar != officialPool, "Invalid designation registrar");

        pool = officialPool;
        designationRegistrar = _designationRegistrar;
        suspension = IPropertySuspension(_suspension);
        propertyCodeHash = _property.codehash;
        deedHash = _deedHash;
        deedReference = _deedReference;
    }



    /// @notice Restituisce scadenze, rilevazione di riferimento, conteggio ed esito della consultazione.
    function getConsultation(uint id) external view returns(Consultation memory) {
        return consultations[id];
    }


    /// @notice Restituisce il dominio EIP-712 delle autorizzazioni per questa DAO e questa rete.
    function domainSeparator() public view returns(bytes32) {

        return keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256("PropertyDAO"), keccak256("1"), block.chainid, address(this)));
    }


    /// @notice Restituisce l’identificativo dell’incarico in corso, oppure zero quando l’incarico è vacante.
    function activeMandate() public view returns(uint) {

        uint id = mandateCount;
        uint endsAt = mandates[id].endsAt;
        return endsAt == 0 || endsAt > block.timestamp ? id : 0;
    }



    /// @notice Rothbit registra la designazione del Proprietario. L'indirizzo zero registra il ritiro.
    function registerInitialDesignation(address wallet) external {

        require(msg.sender == designationRegistrar, "Only registrar may record designation");
        require(mandateCount == 0, "Initial mandate already installed");
        require(wallet == address(0) || eligibleWallet(wallet), "Wallet not eligible");

        initialDesignee = wallet;
        emit InitialBeneficiaryDesignated(++designationNumber, wallet);
    }


    /// @notice Il portafoglio designato accetta l'atto e assume il primo incarico senza votazione.
    function acceptInitialMandate(uint designation, bytes32 acceptedDeed, Authorization calldata authorization) external {

        require(mandateCount == 0, "Initial mandate already installed");
        require(designation == designationNumber && initialDesignee != address(0), "Designation unavailable");

        address wallet = authorize(authorization, Action.AcceptInitialMandate, designation, acceptedDeed);
        require(wallet == initialDesignee, "Wallet not designated");

        checkBeneficiaryRequirements(wallet, acceptedDeed);
        require(canStartMandate(wallet), "Mandate funding unavailable");
        uint mandate = startMandate(wallet);

        emit InitialBeneficiaryInstalled(mandate, designation, wallet, acceptedDeed);
    }


    /// @notice Apre una consultazione e, su richiesta, registra anche la candidatura del proponente.
    /// @dev Fissa il blocco precedente come riferimento per il peso dei voti.
    function propose(

        bytes32 subject,
        string calldata referenceURI,
        bool nominateProposer,
        Authorization calldata authorization

    ) external returns(uint id) {

        require(mandateCount != 0, "Initial mandate pending");

        Consultation storage previous = consultations[consultationCount];
        require(consultationCount == 0 || previous.outcome != Outcome.Pending, "Previous outcome pending");
        require(block.timestamp >= previous.nextProposalAt, "Proposal interval not elapsed");
        require(subject != bytes32(0) && bytes(referenceURI).length != 0, "Missing subject");

        id = consultationCount + 1;
        address wallet = authorize(
            authorization, Action.Propose, id,
            keccak256(abi.encode(subject, keccak256(bytes(referenceURI)), nominateProposer, deedHash))
        );

        require(heldBalance(wallet) >= PROPOSAL_MINIMUM, "Proposal balance below minimum");

        uint snapshotBlock = block.number - 1;
        bytes32 snapshotHash = blockhash(snapshotBlock);
        require(snapshotHash != bytes32(0), "Missing snapshot block");

        consultationCount = id;

        Consultation storage consultation = consultations[id];
        consultation.subject = subject;
        consultation.snapshotHash = snapshotHash;
        consultation.snapshotBlock = snapshotBlock;
        consultation.opensAt = block.timestamp;
        consultation.closesAt = block.timestamp + VOTING_PERIOD;
        consultation.nextProposalAt = consultation.closesAt + PROPOSAL_INTERVAL;
        consultation.openingMandate = activeMandate();

        emit ConsultationProposed(id, wallet, subject, referenceURI);

        if (nominateProposer) registerCandidate(id, wallet, deedHash);
    }








    /// @notice Verifica i dati del blocco di riferimento e registra il peso complessivo avente diritto.
    /// @dev Il totale emesso include le riserve Property della pool e determina il denominatore del quorum.
    function recordSnapshot(

        uint id,
        bytes calldata header,
        bytes[] calldata accountProof,
        bytes[] calldata supplyProof

    ) external {

        Consultation storage consultation = consultations[id];
        require(
            consultation.snapshotHash != bytes32(0) && !consultation.snapshotReady && consultation.outcome == Outcome.Pending,
            "Snapshot unavailable"
        );

        bytes32 root = PropertySnapshot.storageRoot(
            consultation.snapshotHash, consultation.snapshotBlock, address(property), propertyCodeHash, header, accountProof
        );

        uint supply = PropertySnapshot.supply(root, supplyProof);
        consultation.snapshotStorageRoot = root;
        consultation.eligibleWeight = supply;
        consultation.snapshotReady = true;

        emit SnapshotRecorded(id, consultation.snapshotBlock, consultation.snapshotHash, consultation.eligibleWeight);
    }








    /// @notice Registra la candidatura del portafoglio che accetta l’atto e soddisfa il minimo di Property.
    function nominate(uint id, bytes32 acceptedDeed, Authorization calldata authorization) external {

        requireOpen(consultations[id]);
        address wallet = authorize(authorization, Action.Nominate, id, acceptedDeed);
        registerCandidate(id, wallet, acceptedDeed);
    }








    /// @notice Registra il voto definitivo del portafoglio con il suo peso al blocco di riferimento.
    /// @param choice Indirizzo del candidato, oppure address(0) per revocare l’incarico in corso all’apertura.
    function vote(

        uint id,
        address choice,
        bytes[] calldata balanceProof,
        Authorization calldata authorization

    ) external {

        Consultation storage consultation = consultations[id];

        requireOpen(consultation);
        require(consultation.snapshotReady, "Snapshot pending");
        require(
            choice == address(0) ? consultation.openingMandate != 0 : candidates[id][choice],
            "Choice unavailable"
        );

        address wallet = authorize(authorization, Action.Vote, id, bytes32(uint(uint160(choice))));
        require(ballots[id][wallet].weight == 0, "Vote already recorded");

        uint weight = votingWeight(consultation, wallet, balanceProof);
        require(weight > 0, "No voting weight");

        ballots[id][wallet] = Ballot(choice, weight);
        consultation.participation += weight;

        uint total = choiceWeight[id][choice] + weight;
        choiceWeight[id][choice] = total;

        // A parità di peso l'opzione appena aggiornata ha il voto più recente.
        if (total >= consultation.leadingWeight) {
            consultation.tied = total == consultation.leadingWeight;
            consultation.leadingWeight = total;
            consultation.latestLeader = choice;
        }

        emit VoteRecorded(id, wallet, choice, weight);
    }



    /// @notice Registra l’esito da un timestamp successivo alla chiusura e aggiorna l’incarico se previsto.
    /// @dev Per un candidato vincente ricontrolla il saldo minimo al momento della registrazione.
    /// @dev Da nextProposalAt può chiudere per invalidità tecnica se mancano ancora dati decisivi.
    function recordOutcome(uint id) external returns(Outcome outcome) {

        Consultation storage consultation = consultations[id];
        bool canFinalizeInvalid = block.timestamp >= consultation.nextProposalAt;
        require(consultation.snapshotHash != bytes32(0) && (consultation.snapshotReady || canFinalizeInvalid), "Snapshot pending");
        require(consultation.outcome == Outcome.Pending, "Outcome already recorded");
        require(block.timestamp > consultation.closesAt, "Voting still open");

        uint winnerMandate = activeMandate();
        address choice;

        uint eligible = consultation.eligibleWeight;
        if (!consultation.snapshotReady) {
            outcome = Outcome.TechnicallyInvalid;
        } else if (eligible == 0 || consultation.participation < eligible / 2 + eligible % 2) {
            outcome = Outcome.NoQuorum;
        } else {
            bool resolved;
            (choice, resolved) = winningChoice(id, consultation, canFinalizeInvalid);

            if (!resolved) {
                if (!canFinalizeInvalid) revert SuspensionStatusPending(id);
                outcome = Outcome.TechnicallyInvalid;
            } else if (choice == address(0)) {
                if (winnerMandate != consultation.openingMandate) {
                    outcome = Outcome.MandateAlreadyEnded;
                } else {
                    endMandate(winnerMandate);
                    winnerMandate = 0;
                    outcome = Outcome.Revoked;
                }
            } else if (heldBalance(choice) < CANDIDATE_MINIMUM) {
                outcome = Outcome.CandidateBelowMinimum;
            } else if (mandates[winnerMandate].wallet == choice) {
                outcome = Outcome.Confirmed;
            } else if (!canStartMandate(choice)) {
                outcome = Outcome.CandidateBelowMinimum;
            } else {
                if (winnerMandate != 0) endMandate(winnerMandate);

                winnerMandate = startMandate(choice);
                outcome = Outcome.Elected;
            }
        }

        consultation.winningChoice = choice;
        consultation.outcome = outcome;

        emit OutcomeRecorded(id, outcome, choice, winnerMandate);
    }








    /// @notice Conclude il mandato del Beneficiario al timestamp della transazione.
    function resign(uint mandateId, Authorization calldata authorization) external {

        require(mandateId != 0 && activeMandate() == mandateId, "Mandate not active");

        address wallet = authorize(authorization, Action.Resign, mandateId, bytes32(0));
        require(mandates[mandateId].wallet == wallet, "Only beneficiary may resign");

        endMandate(mandateId);
    }








    /// @notice Verifica l’atto accettato e il saldo minimo e inserisce il portafoglio tra i candidati.
    function registerCandidate(uint id, address wallet, bytes32 acceptedDeed) private {

        checkBeneficiaryRequirements(wallet, acceptedDeed);
        require(!candidates[id][wallet], "Candidate already registered");

        candidates[id][wallet] = true;
        emit CandidateRegistered(id, wallet, acceptedDeed);
    }








    /// @notice Verifica la versione dell'atto accettata e il minimo di Property del portafoglio.
    function checkBeneficiaryRequirements(address wallet, bytes32 acceptedDeed) private view {

        require(acceptedDeed == deedHash, "Deed mismatch");
        require(heldBalance(wallet) >= CANDIDATE_MINIMUM, "Candidate balance below minimum");
    }


    /// @notice Registra un nuovo incarico di Beneficiario.
    function startMandate(address wallet) private returns(uint id) {

        id = ++mandateCount;
        mandates[id] = Mandate({ wallet: wallet, startsAt: block.timestamp, endsAt: 0 });
        onMandateStarted(wallet);
    }


    /// @notice Individua l’opzione vincente dopo l’eventuale spareggio.
    /// @dev La priorità richiede un voto per una scelta in parità e lo stesso incarico non sospeso
    /// sia all'apertura sia alla chiusura. Si consulta la fonte solo se la priorità cambia l'esito.
    function winningChoice(uint id, Consultation storage consultation, bool canFinalizeInvalid) private view returns(address, bool) {

        if (consultation.tied && consultation.openingMandate != 0) {
            Mandate storage incumbent = mandates[consultation.openingMandate];
            Ballot storage ballot = ballots[id][incumbent.wallet];

            if (
                (incumbent.endsAt == 0 || incumbent.endsAt > consultation.closesAt)
                && ballot.weight != 0
                && ballot.choice != consultation.latestLeader
                && choiceWeight[id][ballot.choice] == consultation.leadingWeight
            ) {
                IPropertySuspension.Status status = incumbentStatus(consultation, incumbent.wallet, canFinalizeInvalid);
                if (status == IPropertySuspension.Status.Unknown) return (address(0), false);
                if (status == IPropertySuspension.Status.NotSuspended) return (ballot.choice, true);
            }
        }

        return (consultation.latestLeader, true);
    }








    /// @notice Verifica la priorità ai due estremi della votazione.
    /// @dev Una sospensione verificata a uno dei due istanti basta a escludere la priorità.
    function incumbentStatus(
        Consultation storage consultation, address wallet, bool canFinalizeInvalid
    ) private view returns(IPropertySuspension.Status) {

        IPropertySuspension.Status opening = suspensionAt(wallet, consultation.opensAt, canFinalizeInvalid);
        if (opening == IPropertySuspension.Status.Suspended) return opening;

        IPropertySuspension.Status closing = suspensionAt(wallet, consultation.closesAt, canFinalizeInvalid);
        if (closing == IPropertySuspension.Status.Suspended) return closing;

        return opening == IPropertySuspension.Status.NotSuspended ? closing : opening;
    }


    /// @notice Legge lo stato storico e tratta una fonte indisponibile come dato mancante.
    function suspensionAt(address wallet, uint timestamp, bool canFinalizeInvalid) private view returns(IPropertySuspension.Status) {

        address source = address(suspension);
        bytes memory data = abi.encodeCall(IPropertySuspension.statusAt, (address(property), wallet, timestamp));
        uint readGas = gasleft();
        if (canFinalizeInvalid) {
            // Riserva anche il margine EIP-150 per garantire l'intero budget alla fonte.
            require(readGas >= SUSPENSION_READ_GAS + SUSPENSION_READ_GAS / 63 + 20_000, "Insufficient suspension read gas");
            readGas = SUSPENSION_READ_GAS;
        }

        bool success;
        uint status;
        assembly ("memory-safe") {
            success := staticcall(readGas, source, add(data, 0x20), mload(data), 0x00, 0x20)
            success := and(success, iszero(lt(returndatasize(), 0x20)))
            status := mload(0x00)
        }

        if (!success || status > uint(IPropertySuspension.Status.Suspended)) return IPropertySuspension.Status.Unknown;
        return IPropertySuspension.Status(status);
    }


    /// @notice Registra il momento in cui termina l’incarico indicato.
    function endMandate(uint id) private {

        uint endsAt = block.timestamp;
        mandates[id].endsAt = endsAt;
        onMandateEnded(mandates[id].wallet);
        emit MandateEnded(id, endsAt);
    }


    function eligibleWallet(address wallet) internal view virtual returns(bool) {
        return wallet != address(0) && wallet != pool;
    }


    function heldBalance(address wallet) internal view virtual returns(uint) {
        return property.balanceOf(wallet);
    }


    function votingWeight(
        Consultation storage consultation, address wallet, bytes[] calldata balanceProof
    ) internal view virtual returns(uint) {

        return PropertySnapshot.balance(consultation.snapshotStorageRoot, wallet, balanceProof);
    }


    function canStartMandate(address) internal view virtual returns(bool) {
        return true;
    }


    function onMandateStarted(address wallet) internal virtual {}


    function onMandateEnded(address wallet) internal virtual {}




    /// @notice Verifica che la consultazione esista e che il termine per votare sia ancora aperto.
    function requireOpen(Consultation storage consultation) private view {

        require(consultation.snapshotHash != bytes32(0) && block.timestamp < consultation.closesAt, "Voting closed");
    }








    /// @notice Verifica chi è autorizzato ad agire per il portafoglio.
    /// @dev Per un inoltro verifica la firma EIP-712 legata ad azione, riferimento, dati e scadenza. I portafogli a contratto usano ERC-1271.
    function authorize(

        Authorization calldata authorization,
        Action action,
        uint referenceId,
        bytes32 dataHash

    ) private view returns(address wallet) {


        wallet = authorization.wallet;
        require(eligibleWallet(wallet), "Wallet not eligible");

        if (msg.sender != wallet) {
            require(block.timestamp <= authorization.deadline, "Authorization expired");

            bytes32 authorizationHash = keccak256(abi.encode(
                AUTHORIZATION_TYPEHASH, wallet, action, referenceId, dataHash, authorization.deadline
            ));
            bytes32 digest = keccak256(abi.encodePacked(hex"1901", domainSeparator(), authorizationHash));

            if (wallet.code.length == 0) {
                (address signer, ECDSA.RecoverError error,) = ECDSA.tryRecoverCalldata(digest, authorization.signature);
                require(error == ECDSA.RecoverError.NoError && signer == wallet, "Invalid authorization");
            } else {
                (bool success, bytes memory result) = wallet.staticcall(
                    abi.encodeCall(IERC1271.isValidSignature, (digest, authorization.signature))
                );
                require(
                    success && result.length >= 32 && bytes32(result) == bytes32(IERC1271.isValidSignature.selector),
                    "Invalid authorization"
                );
            }
        }
    }
}
