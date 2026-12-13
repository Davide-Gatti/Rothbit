// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";

import {PropertySnapshot} from "./Snapshot.sol";



/// @notice Funzioni della Property già emessa usate dalla DAO.
interface IDAOProperty {

    /// @notice Legge il saldo corrente di Property del portafoglio.
    function deployedAt() external view returns(uint);
    function totalSupply() external view returns(uint);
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



/// @notice Mandati ed elezioni per una singola Property.
abstract contract AbstractDAO is Initializable {

    uint public constant VOTING_PERIOD = 10 days;
    uint public constant ELECTION_INTERVAL = 30 days;
    uint public constant SUCCESSION_PERIOD = 90 days;


    bytes32 public constant AUTHORIZATION_TYPEHASH = keccak256(
        "Authorization(address wallet,uint8 action,uint256 referenceId,bytes32 dataHash,uint256 nonce,uint256 deadline)"
    );

    bytes32 private constant DOMAIN_TYPEHASH = keccak256(
        "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
    );

    enum Action { Nominate, Vote, Resign, AcceptInitialMandate, Renew, Transfer, AcceptTransfer, SetSuccessor, RemoveSuccessor, AcceptSuccession }
    enum Outcome { Pending, NoQuorum, CandidateBelowMinimum, Elected, TechnicallyInvalid }
    enum Status {
        InitialDesignation, Active, Suspended, AwaitingSuccession, Expired,
        ElectionPending, Voting, AwaitingOutcome, ElectionCooldown, Terminated
    }

    /// @dev La firma e la scadenza servono per le chiamate inoltrate da un altro indirizzo.
    struct Authorization {
        address wallet;
        uint deadline;
        bytes signature;
    }

    /// @dev latestLeader conserva l’opzione che ha ricevuto il voto più recente fra quelle al primo posto.
    struct Consultation {
        bytes32 reserved;
        bytes32 snapshotHash;
        bytes32 snapshotStorageRoot;
        uint snapshotBlock;
        uint opensAt;
        uint closesAt;
        uint[2] reservedDates;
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

    uint public destinationEnd;
    address public successor;
    bool public terminated;
    uint public nextElectionAt;
    uint public burnBlock;
    mapping(address => uint) public nonces;
    uint[45] private __gap;

    event ElectionOpened(uint indexed id, uint snapshotBlock, uint closesAt);
    event MandateStarted(uint indexed id, address indexed wallet, uint expiration);
    event MandateRenewed(uint indexed id, uint expiration);
    event SuccessorChanged(uint indexed id, address indexed wallet);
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

        __AbstractDAO_init(_property, _deedHash, _deedReference, _suspension, _designationRegistrar);
    }



    function __AbstractDAO_init(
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
        destinationEnd = anniversary(property.deployedAt(), 90);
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

        return keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256("PropertyDAO"), keccak256("2"), block.chainid, address(this)));
    }



    /// @dev Giorni dal 1970 al primo gennaio, secondo il calendario gregoriano.
    function january(uint year) private pure returns(uint) {

        uint y = year - 1;
        return 365 * y + y / 4 - y / 100 + y / 400 - 719162;
    }


    /// @dev Conserva l'ora UTC. Il 29 febbraio diventa il 28 negli anni comuni.
    function anniversary(uint timestamp, uint yearsLater) private pure returns(uint) {

        uint day = timestamp / 1 days;
        uint year = 1970 + day * 400 / 146097;
        if (january(year) > day) year--;
        else if (january(year + 1) <= day) year++;

        uint target = year + yearsLater;
        uint offset = day - january(year);
        bool leap = january(year + 1) - january(year) == 366;
        bool targetLeap = january(target + 1) - january(target) == 366;
        if (leap && !targetLeap && offset >= 59) offset--;
        if (!leap && targetLeap && offset >= 59) offset++;

        return (january(target) + offset) * 1 days + timestamp % 1 days;
    }


    function candidateMinimum() public view returns(uint) {
        return (property.totalSupply() + 3) / 4;
    }


    function mandateExpiration() public view returns(uint) {
        return mandates[mandateCount].endsAt;
    }


    function activeMandate() public view returns(uint) {
        return block.timestamp < mandateExpiration() ? mandateCount : 0;
    }


    function successionDeadline() public view returns(uint) {

        if (successor == address(0)) return 0;
        uint deadline = mandateExpiration() + SUCCESSION_PERIOD;
        return deadline < destinationEnd ? deadline : destinationEnd;
    }


    function mandateStatus() public view returns(Status) {

        if (block.timestamp >= destinationEnd) return Status.Terminated;
        if (mandateCount == 0) return Status.InitialDesignation;
        if (activeMandate() != 0) {
            address wallet = mandates[mandateCount].wallet;
            return suspension.statusAt(address(property), wallet, block.timestamp) == IPropertySuspension.Status.Suspended
                ? Status.Suspended : Status.Active;
        }
        if (block.timestamp < successionDeadline()) return Status.AwaitingSuccession;

        Consultation storage current = consultations[consultationCount];
        if (consultationCount != 0 && current.outcome == Outcome.Pending) {
            return block.timestamp < current.closesAt ? Status.Voting : Status.AwaitingOutcome;
        }
        if (nextElectionAt == 0) return Status.Expired;
        return block.timestamp < nextElectionAt ? Status.ElectionCooldown : Status.ElectionPending;
    }


    /// @notice Rothbit registra la designazione del Proprietario. L'indirizzo zero registra il ritiro.
    function registerInitialDesignation(address wallet) external {

        require(block.timestamp < destinationEnd, "Destination ended");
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



    /// @notice Aggiornamento pubblico. Non occorre possedere Property.
    function syncDAO() external {

        if (block.timestamp >= destinationEnd) {
            if (terminated) return;
            terminated = true;
            if (mandateCount != 0 && nextElectionAt == 0 && !pendingVote()) {
                onMandateEnded(mandates[mandateCount].wallet);
                emit MandateEnded(mandateCount, mandateExpiration());
            }
            delete nextElectionAt;
            delete successor;
            return;
        }
        if (mandateCount == 0 || activeMandate() != 0 || block.timestamp < successionDeadline()) return;
        if (pendingVote()) {
            if (block.timestamp < consultations[consultationCount].closesAt) return;
            recordOutcome(consultationCount);
            if (activeMandate() != 0) return;
        }
        if (nextElectionAt == 0) {
            onExpired(mandates[mandateCount].wallet);
            emit MandateEnded(mandateCount, mandateExpiration());
            nextElectionAt = successor == address(0) ? mandateExpiration() : successionDeadline();
            delete successor;
            burnBlock = block.number;
            return;
        }
        if (block.timestamp < nextElectionAt || block.number <= burnBlock) return;

        uint id = ++consultationCount;
        Consultation storage current = consultations[id];
        current.snapshotBlock = block.number - 1;
        current.snapshotHash = blockhash(current.snapshotBlock);
        require(current.snapshotHash != bytes32(0), "Missing snapshot block");
        current.opensAt = block.timestamp;
        current.closesAt = block.timestamp + VOTING_PERIOD;
        delete nextElectionAt;
        emit ElectionOpened(id, current.snapshotBlock, current.closesAt);
    }


    function pendingVote() private view returns(bool) {
        return consultationCount != 0 && consultations[consultationCount].outcome == Outcome.Pending;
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
            block.timestamp < destinationEnd && consultation.snapshotHash != bytes32(0) && block.timestamp < consultation.closesAt && !consultation.snapshotReady && consultation.outcome == Outcome.Pending,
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
            candidates[id][choice],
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




    function recordOutcome(uint id) public returns(Outcome outcome) {

        Consultation storage current = consultations[id];
        require(id == consultationCount && pendingVote(), "Outcome unavailable");
        require(block.timestamp >= current.closesAt && block.timestamp < destinationEnd, "Outside outcome period");

        address choice = current.latestLeader;
        if (!current.snapshotReady) outcome = Outcome.TechnicallyInvalid;
        else if (choice == address(0) || current.participation < (current.eligibleWeight + 1) / 2) outcome = Outcome.NoQuorum;
        else if (heldBalance(choice) < candidateMinimum() || !canStartMandate(choice)) outcome = Outcome.CandidateBelowMinimum;
        else outcome = Outcome.Elected;

        current.winningChoice = choice;
        current.outcome = outcome;
        if (outcome == Outcome.Elected) startMandate(choice);
        else nextElectionAt = current.closesAt + ELECTION_INTERVAL;
        emit OutcomeRecorded(id, outcome, choice, activeMandate());
    }


    function beneficiary(Authorization calldata auth, Action action, bytes32 data) private returns(address wallet) {

        require(activeMandate() != 0, "Mandate not active");
        wallet = authorize(auth, action, mandateCount, data);
        require(wallet == mandates[mandateCount].wallet, "Only beneficiary");
    }


    function renewMandate(uint maxUSDT, Authorization calldata auth) external {

        address wallet = beneficiary(auth, Action.Renew, bytes32(maxUSDT));
        uint expiration = newExpiration();
        onRenewal(wallet, expiration, maxUSDT);
        mandates[mandateCount].endsAt = expiration;
        emit MandateRenewed(mandateCount, expiration);
    }


    function setSuccessor(address wallet, Authorization calldata auth) external {

        address previous = beneficiary(auth, Action.SetSuccessor, bytes32(uint(uint160(wallet))));
        require(eligibleWallet(wallet) && wallet != previous, "Invalid successor");
        successor = wallet;
        emit SuccessorChanged(mandateCount, wallet);
    }


    function removeSuccessor(Authorization calldata auth) external {

        beneficiary(auth, Action.RemoveSuccessor, bytes32(0));
        delete successor;
        emit SuccessorChanged(mandateCount, address(0));
    }


    function transferMandate(
        uint maxUSDT, bytes32 acceptedDeed, Authorization calldata from, Authorization calldata to
    ) external {

        require(acceptedDeed == deedHash && from.wallet != to.wallet, "Invalid transfer");
        bytes32 data = keccak256(abi.encode(from.wallet, to.wallet, acceptedDeed, maxUSDT));
        address previous = beneficiary(from, Action.Transfer, data);
        address wallet = authorize(to, Action.AcceptTransfer, mandateCount, data);
        mandates[mandateCount].endsAt = block.timestamp;
        changeBeneficiary(previous, wallet, false, maxUSDT);
    }


    function acceptSuccession(bytes32 acceptedDeed, Authorization calldata auth) external {

        require(block.timestamp >= mandateExpiration() && block.timestamp < successionDeadline(), "Succession unavailable");
        require(acceptedDeed == deedHash, "Deed mismatch");
        address wallet = authorize(auth, Action.AcceptSuccession, mandateCount, acceptedDeed);
        require(wallet == successor, "Only successor");
        changeBeneficiary(mandates[mandateCount].wallet, wallet, true, 0);
    }


    function changeBeneficiary(address previous, address wallet, bool inherited, uint maxUSDT) private {

        emit MandateEnded(mandateCount, mandateExpiration());
        uint id = install(wallet);
        onTransfer(previous, wallet, mandates[id].endsAt, inherited, maxUSDT);
    }


    /// @notice Conclude il mandato del Beneficiario al timestamp della transazione.
    function resign(uint mandateId, Authorization calldata authorization) external {

        require(mandateId != 0 && activeMandate() == mandateId, "Mandate not active");

        address wallet = authorize(authorization, Action.Resign, mandateId, bytes32(0));
        require(mandates[mandateId].wallet == wallet, "Only beneficiary may resign");


        mandates[mandateId].endsAt = block.timestamp;
        delete successor;
        nextElectionAt = block.timestamp;
        onMandateEnded(wallet);
        emit MandateEnded(mandateId, block.timestamp);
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
        require(heldBalance(wallet) >= candidateMinimum(), "Candidate balance below minimum");
    }



    function newExpiration() private view returns(uint) {

        uint expiration = anniversary(block.timestamp, 15);
        return expiration < destinationEnd ? expiration : destinationEnd;
    }


    function install(address wallet) private returns(uint id) {

        require(block.timestamp < destinationEnd, "Destination ended");
        delete successor;
        id = ++mandateCount;
        mandates[id] = Mandate(wallet, block.timestamp, newExpiration());
        emit MandateStarted(id, wallet, mandateExpiration());
    }


    function startMandate(address wallet) private returns(uint id) {

        id = install(wallet);
        onMandateStarted(wallet);
    }


    function onExpired(address wallet) internal virtual {}
    function onRenewal(address wallet, uint expiration, uint maxUSDT) internal virtual {}
    function onTransfer(address from, address to, uint expiration, bool inherited, uint maxUSDT) internal virtual {}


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

        require(block.timestamp < destinationEnd && consultation.snapshotHash != bytes32(0) && block.timestamp < consultation.closesAt, "Voting closed");
    }








    /// @notice Verifica chi è autorizzato ad agire per il portafoglio.
    /// @dev Per un inoltro verifica la firma EIP-712 legata ad azione, riferimento, dati e scadenza. I portafogli a contratto usano ERC-1271.
    function authorize(

        Authorization calldata authorization,
        Action action,
        uint referenceId,
        bytes32 dataHash

    ) private returns(address wallet) {


        wallet = authorization.wallet;
        require(eligibleWallet(wallet), "Wallet not eligible");

        uint nonce = nonces[wallet]++;
        if (msg.sender != wallet) {
            require(block.timestamp <= authorization.deadline, "Authorization expired");

            bytes32 authorizationHash = keccak256(abi.encode(
                AUTHORIZATION_TYPEHASH, wallet, action, referenceId, dataHash, nonce, authorization.deadline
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
