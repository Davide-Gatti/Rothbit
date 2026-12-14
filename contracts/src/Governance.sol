// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {PropertyFees} from "./PropertyFees.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";



/// @notice Funzioni della Property già emessa usate dalla Governance.
interface IGovernanceProperty {

    /// @notice Restituisce il timestamp di deploy della Property da cui decorrono i 90 anni.
    function deployedAt() external view returns(uint);



    /// @notice Legge il numero di decimali della Property.
    function decimals() external view returns(uint8);



    /// @notice Restituisce l’indirizzo della pool ufficiale collegata alla Property.
    function pool() external view returns(address);
    function scheduleExpiry(address wallet, uint48 deadline) external;
    function burnAt() external view returns(uint48);
}



/// @notice Mandati e successioni per una singola Property.
contract Governance is Initializable {

    uint public constant SUCCESSION_PERIOD = 90 days;


    bytes32 public constant AUTHORIZATION_TYPEHASH = keccak256(
        "Authorization(address wallet,uint8 action,uint256 referenceId,bytes32 dataHash,uint256 nonce,uint256 deadline)"
    );

    bytes32 private constant DOMAIN_TYPEHASH = keccak256(
        "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
    );

    // I codici 0, 1 e 8 restano riservati per conservare i numeri delle azioni già firmabili.
    enum Action { Reserved0, Reserved1, Resign, AcceptInitialMandate, Renew, Transfer, AcceptTransfer, SetSuccessor, Reserved8, AcceptSuccession, ClaimMandate, Liquidate, ClaimExpired }
    enum Status { InitialDesignation, Active, GracePeriod, AwaitingSuccession, Expired, Vacant, Terminated, Liquidatable, AwaitingPayment }

    /// @dev La firma e la scadenza servono per le chiamate inoltrate da un altro indirizzo.
    struct Authorization {
        address wallet;
        uint deadline;
        bytes signature;
    }

    struct Mandate {
        address wallet;
        uint startsAt;
        uint endsAt;
    }

    IGovernanceProperty public property;
    PropertyFees public fees;
    address public pool;
    address public designationRegistrar;
    bytes32 public deedHash;
    string public deedReference;

    uint public mandateCount;
    address public initialDesignee;
    uint public designationNumber;

    mapping(uint => Mandate) public mandates;

    uint public destinationEnd;
    address public successor;
    bool public terminated;
    mapping(address => uint) public nonces;
    bool private vacant;
    bool private awaitingPayment;
    uint[44] private __gap;

    event MandateStarted(uint indexed id, address indexed wallet, uint expiration);
    event MandateRenewed(uint indexed id, uint expiration);
    event SuccessorChanged(uint indexed id, address indexed wallet);
    event InitialBeneficiaryDesignated(uint indexed designation, address indexed wallet);
    event InitialBeneficiaryInstalled(uint indexed mandate, uint indexed designation, address indexed wallet, bytes32 deedHash);
    event MandateEnded(uint indexed mandate, uint endsAt);



    /// @dev Impedisce di inizializzare direttamente il contratto di implementazione.
    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {

        _disableInitializers();
    }



    /// @notice Collega la Property alla custodia e registra l'atto e il responsabile della prima designazione.
    function initialize(

        address _property,
        bytes32 _deedHash,
        string calldata _deedReference,
        address _fees,
        address _designationRegistrar

    ) external initializer {

        require(_property.code.length != 0, "Property must be contract");
        require(_fees.code.length != 0, "Fees must be contract");
        require(_deedHash != bytes32(0) && bytes(_deedReference).length != 0, "Missing deed");

        property = IGovernanceProperty(_property);
        destinationEnd = anniversary(property.deployedAt(), 90);
        require(property.decimals() == 6, "Invalid Property decimals");

        address officialPool = property.pool();
        require(officialPool.code.length != 0, "Property must be linked to pool");
        require(_designationRegistrar != address(0) && _designationRegistrar != officialPool, "Invalid designation registrar");

        pool = officialPool;
        designationRegistrar = _designationRegistrar;
        fees = PropertyFees(_fees);
        require(address(fees.property()) == _property, "Fees Property mismatch");
        deedHash = _deedHash;
        deedReference = _deedReference;
    }



    /// @notice Restituisce il dominio EIP-712 delle autorizzazioni per questa Governance e questa rete.
    function domainSeparator() public view returns(bytes32) {

        return keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256("Governance"), keccak256("3"), block.chainid, address(this)));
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



    /// @notice Restituisce la scadenza dell'ultimo mandato o zero se nessun Beneficiario si è ancora insediato.
    function mandateExpiration() public view returns(uint) {

        return mandates[mandateCount].endsAt;
    }



    /// @notice Restituisce l'identificativo del mandato in corso, anche se liquidabile, oppure zero se la carica è vacante.
    function activeMandate() public view returns(uint) {

        return block.timestamp < mandateExpiration() ? mandateCount : 0;
    }



    /// @notice Concede al successore fino a 90 giorni dalla scadenza, entro il termine della destinazione. Restituisce zero se manca il successore.
    function successionDeadline() public view returns(uint) {

        if (successor == address(0)) return 0;
        uint deadline = mandateExpiration() + SUCCESSION_PERIOD;
        return deadline < destinationEnd ? deadline : destinationEnd;
    }



    /// @notice Determina lo stato del mandato e della successione in base alle scadenze e alla copertura del debito.
    function mandateStatus() public view returns(Status) {

        if (block.timestamp >= destinationEnd) return Status.Terminated;
        if (mandateCount == 0) return Status.InitialDesignation;
        if (activeMandate() != 0) {
            address wallet = mandates[mandateCount].wallet;
            uint deadline = fees.position(wallet).liquidatableAt;
            if (deadline == 0) return Status.Active;
            return block.timestamp < deadline ? Status.GracePeriod : Status.Liquidatable;
        }
        if (block.timestamp < successionDeadline()) return Status.AwaitingSuccession;

        if (awaitingPayment) return Status.AwaitingPayment;
        return vacant ? Status.Vacant : Status.Expired;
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



    /// @notice Il portafoglio designato accetta l'atto e assume il primo incarico senza dover richiedere un mandato vacante.
    function acceptInitialMandate(uint designation, bytes32 acceptedDeed, Authorization calldata authorization) external {

        require(mandateCount == 0, "Initial mandate already installed");
        require(designation == designationNumber && initialDesignee != address(0), "Designation unavailable");

        address wallet = authorize(authorization, Action.AcceptInitialMandate, designation, acceptedDeed);
        require(wallet == initialDesignee, "Wallet not designated");

        uint mandate = startMandate(wallet, acceptedDeed);
        emit InitialBeneficiaryInstalled(mandate, designation, wallet, acceptedDeed);
    }



    /// @notice Chiude il mandato scaduto dopo l'eventuale attesa per il successore. Chiunque può chiamarla.
    /// @dev Alla fine della destinazione la custodia chiude il mandato senza bruciare la garanzia.
    function syncGovernance() public {

        if (terminated) return;
        if (block.timestamp >= destinationEnd) {

            terminated = true;
            delete successor;
            if (mandateCount == 0 || vacant) return;
            // La fine dei 90 anni non cancella un burn già dovuto per una scadenza precedente.
            if (property.burnAt() != 0) fees.expire(mandates[mandateCount].wallet);
            fees.endMandate(mandates[mandateCount].wallet);
            if (awaitingPayment) return;

        } else {

            if (mandateCount == 0 || vacant || awaitingPayment || activeMandate() != 0 || block.timestamp < successionDeadline()) return;
            awaitingPayment = true;
            delete successor;
            fees.expire(mandates[mandateCount].wallet);
        }

        emit MandateEnded(mandateCount, mandateExpiration());
    }



    /// @notice Assegna il mandato vacante al primo portafoglio idoneo che accetta l'atto.
    /// @dev Solo le dimissioni lasciano il mandato libero senza pagamento alla tesoreria.
    function claimMandate(bytes32 acceptedDeed, Authorization calldata authorization) external {

        require(block.timestamp < destinationEnd, "Destination ended");
        require(vacant, "Mandate unavailable");

        address wallet = authorize(authorization, Action.ClaimMandate, mandateCount, acceptedDeed);
        startMandate(wallet, acceptedDeed);
    }



    /// @notice Dopo la scadenza senza successione il richiedente acquista tutto il deposito in USDT.
    function claimExpiredMandate(uint mandateId, uint maxUSDT, bytes32 acceptedDeed, Authorization calldata auth) external {

        require(mandateId != 0 && mandateId == mandateCount && block.timestamp < destinationEnd, "Mandate unavailable");
        syncGovernance();
        require(awaitingPayment, "Mandate unavailable");
        acquire(mandateId, maxUSDT, acceptedDeed, auth, Action.ClaimExpired);
    }


    /// @notice Acquisisce il mandato liquidabile pagando alla tesoreria il valore corrente della garanzia.
    function liquidateMandate(uint mandateId, uint maxUSDT, bytes32 acceptedDeed, Authorization calldata auth) external {

        require(mandateId != 0 && activeMandate() == mandateId, "Mandate not active");
        acquire(mandateId, maxUSDT, acceptedDeed, auth, Action.Liquidate);
    }


    /// @dev La firma distingue il subentro alla scadenza dalla liquidazione anticipata.
    function acquire(uint id, uint maxUSDT, bytes32 acceptedDeed, Authorization calldata auth, Action action) private {

        require(acceptedDeed == deedHash, "Deed mismatch");
        bytes32 data = keccak256(abi.encode(acceptedDeed, maxUSDT));
        address wallet = authorize(auth, action, id, data);
        address previous = mandates[id].wallet;
        require(previous != wallet, "Same beneficiary");

        if (action == Action.Liquidate) {

            mandates[id].endsAt = block.timestamp;
            emit MandateEnded(id, block.timestamp);
        }
        install(wallet);
        fees.liquidate(previous, wallet, mandateExpiration(), maxUSDT);
    }



    /// @dev Verifica che il Beneficiario del mandato in corso abbia autorizzato l'operazione richiesta.
    function beneficiary(Authorization calldata auth, Action action, bytes32 data) private returns(address wallet) {

        require(activeMandate() != 0, "Mandate not active");
        wallet = authorize(auth, action, mandateCount, data);
        require(wallet == mandates[mandateCount].wallet, "Only beneficiary");
    }



    /// @notice Fa ripartire i 5 anni dalla data del rinnovo e conserva il successore designato.
    /// @dev maxUSDT limita l'importo autorizzato per saldare le commissioni maturate.
    function renewMandate(uint maxUSDT, Authorization calldata auth) external {

        address wallet = beneficiary(auth, Action.Renew, bytes32(maxUSDT));
        uint expiration = renewalExpiration();
        fees.renew(wallet, expiration, maxUSDT);
        recordRenewal(expiration);
    }


    /// @notice La custodia conferma un pagamento del Beneficiario e riceve la nuova scadenza.
    function renewAfterPayment(address wallet) external returns(uint expiration) {

        require(msg.sender == address(fees), "Only fee custody");
        require(activeMandate() != 0 && wallet == mandates[mandateCount].wallet, "Inactive mandate");
        expiration = renewalExpiration();
        recordRenewal(expiration);
    }


    /// @dev Il 28 e il 29 febbraio possono avere lo stesso anniversario. Un rinnovo non accorcia il mandato.
    function renewalExpiration() private view returns(uint) {

        uint expiration = newExpiration();
        return expiration > mandateExpiration() ? expiration : mandateExpiration();
    }


    function recordRenewal(uint expiration) private {

        mandates[mandateCount].endsAt = expiration;
        scheduleExpiry();
        emit MandateRenewed(mandateCount, expiration);
    }



    /// @notice Il Beneficiario designa o sostituisce il successore. L'indirizzo zero ritira la designazione.
    function setSuccessor(address wallet, Authorization calldata auth) external {

        address previous = beneficiary(auth, Action.SetSuccessor, bytes32(uint(uint160(wallet))));
        require(wallet == address(0) || (eligibleWallet(wallet) && wallet != previous), "Invalid successor");
        successor = wallet;
        scheduleExpiry();
        emit SuccessorChanged(mandateCount, wallet);
    }



    /// @notice Trasferisce il mandato con l'autorizzazione di entrambi i portafogli e l'accettazione dell'atto da parte del destinatario.
    /// @dev Il cedente autorizza il saldo delle commissioni fino a maxUSDT. Il nuovo mandato cancella la designazione del successore.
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



    /// @notice Permette al successore designato di accettare l'atto e subentrare dalla scadenza del mandato e prima di successionDeadline().
    function acceptSuccession(bytes32 acceptedDeed, Authorization calldata auth) external {

        require(block.timestamp >= mandateExpiration() && block.timestamp < successionDeadline(), "Succession unavailable");
        require(acceptedDeed == deedHash, "Deed mismatch");
        address wallet = authorize(auth, Action.AcceptSuccession, mandateCount, acceptedDeed);
        require(wallet == successor, "Only successor");
        changeBeneficiary(mandates[mandateCount].wallet, wallet, true, 0);
    }



    /// @dev Registra la fine del mandato precedente e l'insediamento per trasferimento o successione.
    function changeBeneficiary(address previous, address wallet, bool inherited, uint maxUSDT) private {

        emit MandateEnded(mandateCount, mandateExpiration());
        uint id = install(wallet);
        fees.moveMandate(previous, wallet, mandates[id].endsAt, inherited, maxUSDT);
    }



    /// @notice Permette al Beneficiario di dimettersi, cancellando il successore e lasciando subito libero il mandato senza burn.
    function resign(uint mandateId, Authorization calldata authorization) external {

        require(mandateId != 0 && activeMandate() == mandateId, "Mandate not active");

        address wallet = authorize(authorization, Action.Resign, mandateId, bytes32(0));
        require(mandates[mandateId].wallet == wallet, "Only beneficiary may resign");


        mandates[mandateId].endsAt = block.timestamp;
        delete successor;
        vacant = true;
        property.scheduleExpiry(address(0), 0);
        fees.endMandate(wallet);
        emit MandateEnded(mandateId, block.timestamp);
    }



    /// @dev Calcola la scadenza a 5 anni da oggi senza superare il termine della destinazione.
    function newExpiration() private view returns(uint) {

        uint expiration = anniversary(block.timestamp, 5);
        return expiration < destinationEnd ? expiration : destinationEnd;
    }



    /// @dev Cancella la designazione precedente e registra il nuovo mandato con la sua decorrenza e scadenza.
    function install(address wallet) private returns(uint id) {

        require(block.timestamp < destinationEnd, "Destination ended");
        delete successor;
        vacant = false;
        awaitingPayment = false;
        id = ++mandateCount;
        mandates[id] = Mandate(wallet, block.timestamp, newExpiration());
        scheduleExpiry();
        emit MandateStarted(id, wallet, mandateExpiration());
    }



    /// @dev Nessun burn se la destinazione termina prima della chiusura della successione.
    function scheduleExpiry() private {

        uint deadline = successor == address(0) ? mandateExpiration() : successionDeadline();
        if (deadline >= destinationEnd) property.scheduleExpiry(address(0), 0);
        else property.scheduleExpiry(mandates[mandateCount].wallet, uint48(deadline));
    }



    /// @dev Verifica l'atto e il collegamento. La custodia controlla deposito e debiti all'avvio del mandato.
    function startMandate(address wallet, bytes32 acceptedDeed) private returns(uint id) {

        require(acceptedDeed == deedHash, "Deed mismatch");
        require(fees.governance() == address(this), "Governance not linked");

        id = install(wallet);
        fees.startMandate(wallet, mandateExpiration());
    }



    /// @dev Esclude l'indirizzo zero, la pool e la custodia dai portafogli ammessi.
    function eligibleWallet(address wallet) private view returns(bool) {

        return wallet != address(0) && wallet != pool && wallet != address(fees);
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
