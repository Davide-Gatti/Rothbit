// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {OwnableUpgradeable} from "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {Checkpoints} from "@openzeppelin/contracts/utils/structs/Checkpoints.sol";

import {IPropertySuspension} from "../DAO/PropertyDAO.sol";
import {IPROP} from "../Interfaces/IPROP.sol";
import {BalanceHistory} from "../Tokens/BalanceHistory.sol";
import {ITokenFeeHistory} from "../Tokens/TokenFeeHistory.sol";



interface IFeesProperty is IERC20Metadata, IPROP {}
interface IFeesTAG is IFeesProperty {}


interface IFeesPool {

    function TAG() external view returns(address);
}


interface IFeesDAO {

    /// @notice Restituisce l'indirizzo del token Property associato alla DAO.
    function property() external view returns(address);

    /// @notice Restituisce la fonte che la DAO usa per verificare lo stato di sospensione.
    function suspension() external view returns(address);

    /// @notice Restituisce il contratto di custodia e riscossione associato alla DAO.
    function fees() external view returns(address);
}








/// @notice Custodisce Property e incassa in USDT le commissioni del Beneficiario di un immobile.
contract PropertyFees is IPropertySuspension, ReentrancyGuard, OwnableUpgradeable {

    using SafeERC20 for IERC20;
    using Checkpoints for Checkpoints.Trace208;
    using BalanceHistory for BalanceHistory.Trace;


    uint public constant BASE_COLLATERAL = 5_250_000 * 10**6;
    uint public constant ANNUAL_FEE_BPS = 600;
    uint private constant YEAR_BPS = 365 days * 10_000;
    uint private constant FEE_PRECISION = 10**18;
    uint48 public constant TERMS_PERIOD = 30 days;
    uint private constant MAX_PERIODS_PER_UPDATE = 24;

    // Storage del proxy: non riordinare o cambiare tipo nelle implementazioni successive.
    IFeesProperty public property;
    IFeesTAG public tag;
    IERC20 public USDT;
    address public treasury;
    uint public minimumExtra;

    address public dao;
    address private observer; // Slot riservato per la compatibilità dello storage del proxy.



    struct Account {

        uint deposited;
        uint lockedExtra;
        uint lockedBase;
        uint debt;          // Il debito in unità minime USDT è debt / (YEAR_BPS * FEE_PRECISION).
        bool suspended;
        uint depositedTAG;
        uint lockedTAG;
    }



    Mandate private mandate;
    struct Mandate {

        address wallet;
        uint48 updatedAt;
        uint endsAt;        // Valorizzato solo durante la transazione che chiude il mandato.
        uint value;
        uint supply;
        uint rate;
        uint tagUnitValue;
    }



    struct Position {

        uint deposited;
        uint debtUSDT;
        uint availableExtra;
        uint availableBase;
        uint lockedExtra;
        uint lockedBase;
        uint withdrawable;
        bool active;
        bool suspended;
        uint depositedTAG;
        uint lockedTAG;
        uint withdrawableTAG;
    }



    
    mapping(address => Account) private accounts;
    mapping(address => Checkpoints.Trace208) private deposits;
    mapping(address => Checkpoints.Trace208) private suspensionHistory;

    bool private usesAverageBalances; // Slot riservato per la compatibilità dello storage del proxy.
    uint48 public nextTermsAt;
    mapping(address => BalanceHistory.Trace) private propertyCustody;
    mapping(address => BalanceHistory.Trace) private tagCustody;


    event Deposited(address indexed wallet, uint amount);
    event Paid(address indexed wallet, uint amount, uint remainingDebtUSDT);
    event Withdrawn(address indexed wallet, uint amount);
    event TAGDeposited(address indexed wallet, uint amount);
    event TAGWithdrawn(address indexed wallet, uint amount);
    event Suspended(address indexed wallet, uint effectiveAt);
    event Resumed(address indexed wallet, uint effectiveAt);
    event DAOLinked(address indexed dao);
    event TermsObserved(address indexed wallet, uint value, uint supply, uint held);





    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {

        _disableInitializers();
    }



    /// @notice Configura una sola volta nel proxy il proprietario, i token, la tesoreria e il collaterale aggiuntivo minimo.
    /// @param _minimumExtra Quota minima aggiuntiva espressa in unità minime di Property.
    function initialize(address _property, address _usdt, address _treasury, uint _minimumExtra, address _owner) external initializer {

        require(_property.code.length > 0 && _usdt.code.length > 0 && _property != _usdt, "Invalid fee tokens");
        require(_treasury != address(0) && _treasury != address(this), "Invalid treasury");

        property = IFeesProperty(_property);
        USDT = IERC20(_usdt);
        require(property.decimals() == 6 && IERC20Metadata(_usdt).decimals() == 6, "Invalid decimals");

        address pool = property.pool();
        require(pool.code.length > 0, "Invalid Property pool");

        IFeesTAG poolTAG = IFeesTAG(IFeesPool(pool).TAG());
        require(
            address(poolTAG).code.length > 0 && address(poolTAG) != _property && address(poolTAG) != _usdt,
            "Invalid pool TAG"
        );
        require(poolTAG.pool() == pool && poolTAG.decimals() == 6, "Invalid pool TAG");
        require(keccak256(bytes(poolTAG.getTAG())) == keccak256(bytes(property.getTAG())), "TAG category mismatch");
        tag = poolTAG;

        uint total = property.totalSupply();
        require(total > BASE_COLLATERAL && total <= type(uint64).max, "Invalid Property supply");
        require(_minimumExtra > 0 && _minimumExtra <= total - BASE_COLLATERAL, "Invalid extra collateral");

        requireFeeHistory(_property);
        requireFeeHistory(address(poolTAG));

        __Ownable_init(_owner);
        treasury = _treasury;
        minimumExtra = _minimumExtra;
    }



    function requireFeeHistory(address token) private view {

        try ITokenFeeHistory(token).balanceIntegral(address(this), block.timestamp, block.timestamp) returns(BalanceHistory.Integral memory) {}
        catch { revert("Missing token fee history"); }

        try ITokenFeeHistory(token).feeTermsBefore(block.timestamp + 1) returns(uint value, uint supply) {
            require(value == IFeesProperty(token).getValue() && supply == IERC20(token).totalSupply(), "Invalid token fee history");
        } catch { revert("Missing token fee history"); }
    }





    /// @notice Riserva la funzione alla DAO collegata.
    modifier onlyDAO() {
        require(msg.sender == dao, "Only fee DAO");
        _;
    }










    //%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

        // 𝙈𝙖𝙣𝙙𝙖𝙩𝙤 𝙚 𝙧𝙞𝙡𝙚𝙫𝙖𝙯𝙞𝙤𝙣𝙞

    //%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%



    /// @notice Il proprietario collega una sola volta una DAO che usa questa custodia.
    function setDAO(address _dao) external onlyOwner {

        require(dao == address(0) && _dao.code.length > 0, "Invalid fee DAO");

        IFeesDAO candidate = IFeesDAO(_dao);
        require(candidate.property() == address(property), "Fees Property mismatch");
        require(candidate.suspension() == address(this) && candidate.fees() == address(this), "Invalid fee DAO");

        dao = _dao;
        emit DAOLinked(_dao);
    }



    /// @notice Verifica che il portafoglio abbia il deposito minimo e abbia saldato il debito pregresso.
    /// @dev Un portafoglio con un mandato già attivo non può avviarne un altro.
    function canStartMandate(address wallet) public view returns(bool) {

        (Account memory account, bool active) = projectedAccount(wallet);
        return !active && account.debt == 0 && account.deposited >= BASE_COLLATERAL + minimumExtra;
    }



    /// @notice Avvia il mandato del nuovo Beneficiario e registra la prima rilevazione delle commissioni.
    function startMandate(address wallet) external onlyDAO {

        checkpoint();
        require(mandate.wallet == address(0) && wallet != address(0) && canStartMandate(wallet), "Mandate funding unavailable");

        Mandate memory current;
        current.wallet = wallet;
        current.updatedAt = SafeCast.toUint48(block.timestamp);
        updateTerms(current, block.timestamp, false);
        mandate = current;
        nextTermsAt = SafeCast.toUint48(block.timestamp + TERMS_PERIOD);
        recordStatus(wallet, block.timestamp, Status.NotSuspended);
    }



    /// @notice Chiude il mandato e contabilizza il debito fino al timestamp del blocco corrente.
    function endMandate(address wallet) external onlyDAO {

        require(wallet != address(0) && mandate.wallet == wallet, "Invalid mandate end");

        mandate.endsAt = block.timestamp;
        checkpoint();
    }



    /// @notice Chiunque può contabilizzare i periodi chiusi, fino a 24 per chiamata.
    function refreshTerms() external {

        settle();
    }



    /// @dev Alla chiusura del periodo legge valore e supply storici prima del confine.
    function termsFor(Mandate memory current, uint timestamp, bool historical) private view returns(uint held) {

        uint value;
        uint supply;
        if (historical) (value, supply) = ITokenFeeHistory(address(property)).feeTermsBefore(timestamp);
        else (value, supply) = (property.getValue(), property.totalSupply());

        current.value = feeValue(value);
        current.supply = SafeCast.toUint64(supply);
        require(value > 0 && supply > 0, "Invalid Property valuation");

        address wallet = current.wallet;
        held = Math.min(averageBalance(address(property), propertyCustody[wallet], wallet, timestamp), supply);

        uint propertyRate = Math.mulDiv(ANNUAL_FEE_BPS * current.value, (supply - held) * FEE_PRECISION, supply);
        current.rate = Math.saturatingSub(propertyRate, tagDiscount(current, timestamp, historical));
    }



    function tagDiscount(Mandate memory current, uint timestamp, bool historical) private view returns(uint) {

        uint value;
        uint supply;
        if (historical) (value, supply) = ITokenFeeHistory(address(tag)).feeTermsBefore(timestamp);
        else (value, supply) = (tag.getValue(), tag.totalSupply());

        current.tagUnitValue = 0;
        if (supply == 0) return 0;

        uint scaledValue = feeValue(value) * FEE_PRECISION;
        current.tagUnitValue = scaledValue / supply;

        address wallet = current.wallet;
        uint held = averageBalance(address(tag), tagCustody[wallet], wallet, timestamp);

        return Math.mulDiv(Math.min(held, supply), scaledValue * ANNUAL_FEE_BPS, supply);
    }



    function feeValue(uint value) private pure returns(uint) {

        // Un valore storico oltre la precisione contabile non deve bloccare i periodi successivi.
        return Math.min(value, type(uint128).max);
    }



    function averageBalance(address token, BalanceHistory.Trace storage custody, address wallet, uint timestamp) private view returns(uint) {

        uint from = Math.saturatingSub(timestamp, TERMS_PERIOD);
        return BalanceHistory.average(
            ITokenFeeHistory(token).balanceIntegral(wallet, from, timestamp),
            custody.integral(from, timestamp),
            TERMS_PERIOD
        );
    }



    function updateTerms(Mandate memory current, uint timestamp, bool historical) private {

        uint held = termsFor(current, timestamp, historical);
        emit TermsObserved(current.wallet, current.value, current.supply, held);
    }










    //%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

        // 𝘿𝙚𝙥𝙤𝙨𝙞𝙩𝙞, 𝙥𝙖𝙜𝙖𝙢𝙚𝙣𝙩𝙞 𝙚 𝙧𝙞𝙩𝙞𝙧𝙞

    //%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%



    /// @notice Deposita Property già approvati dal portafoglio.
    /// @param amount Importo da attribuire al depositante in unità minime di Property.
    function deposit(uint amount) external nonReentrant {

        require(dao != address(0), "Fees not linked");
        require(amount > 0, "Amount must be > 0");

        checkpoint();

        Account storage account = accounts[msg.sender];
        account.deposited += amount;
        recordDeposit(msg.sender, account.deposited);

        transferIn(IERC20(address(property)), amount);

        emit Deposited(msg.sender, amount);
    }





    /// @notice Deposita il TAG della pool collegata come garanzia aggiuntiva.
    function depositTAG(uint amount) external nonReentrant {

        require(dao != address(0), "Fees not linked");
        require(amount > 0, "Amount must be > 0");

        checkpoint();
        accounts[msg.sender].depositedTAG += amount;
        tagCustody[msg.sender].record(accounts[msg.sender].depositedTAG);
        transferIn(tag, amount);

        emit TAGDeposited(msg.sender, amount);
    }



    /// @notice Restituisce il deposito corrente del portafoglio, inclusi i Property bloccati per debito.
    function depositedBalance(address wallet) external view returns(uint) {
        return accounts[wallet].deposited;
    }



    /// @notice Restituisce il deposito attribuito al portafoglio alla fine di un blocco passato.
    function depositedAt(address wallet, uint snapshotBlock) external view returns(uint) {

        require(snapshotBlock < block.number, "Block not yet historical");
        return deposits[wallet].upperLookupRecent(SafeCast.toUint48(snapshotBlock));
    }



    /// @notice Registra il saldo totale in deposito nel blocco corrente per gli snapshot della DAO.
    function recordDeposit(address wallet, uint amount) private {

        deposits[wallet].push(SafeCast.toUint48(block.number), SafeCast.toUint208(amount));
        propertyCustody[wallet].record(amount);
    }





    /// @notice Incassa in USDT al massimo l'importo indicato dal portafoglio.
    /// @dev Il saldo integrale libera i token bloccati per debito e chiude l'eventuale sospensione del mandato attivo.
    /// @return amount Importo effettivamente versato alla tesoreria in unità minime di USDT.
    function pay(uint maxUSDT) external nonReentrant returns(uint amount) {

        checkpoint();

        Account storage account = accounts[msg.sender];
        amount = Math.min(maxUSDT, debtUSDT(account.debt));
        require(amount > 0, "Nothing to pay");


        uint credit = amount * YEAR_BPS * FEE_PRECISION;
        if (credit >= account.debt) {

            account.debt = 0;
            account.lockedExtra = 0;
            account.lockedBase = 0;
            account.lockedTAG = 0;

            if (account.suspended && mandate.wallet == msg.sender) {

                recordStatus(msg.sender, block.timestamp, Status.NotSuspended);
                emit Resumed(msg.sender, block.timestamp);
            }

            account.suspended = false;

        } else {

            account.debt -= credit;
        }


        transferIn(USDT, amount);
        uint treasuryBalance = USDT.balanceOf(treasury);
        USDT.safeTransfer(treasury, amount);
        require(USDT.balanceOf(treasury) == treasuryBalance + amount, "Incorrect treasury credit");

        emit Paid(msg.sender, amount, debtUSDT(account.debt));
    }





    /// @notice Restituisce la quota ritirabile al portafoglio che l'ha depositata.
    function withdraw(uint amount) external nonReentrant {

        checkpoint();

        Account storage account = accounts[msg.sender];
        require(amount > 0 && amount <= withdrawable(account, mandate.wallet == msg.sender), "Collateral unavailable");

        account.deposited -= amount;
        recordDeposit(msg.sender, account.deposited);

        IERC20(address(property)).safeTransfer(msg.sender, amount);

        emit Withdrawn(msg.sender, amount);
    }



    /// @notice Restituisce i TAG disponibili al portafoglio che li ha depositati.
    function withdrawTAG(uint amount) external nonReentrant {

        checkpoint();
        Account storage account = accounts[msg.sender];
        uint available = withdrawableTAG(account, mandate.wallet == msg.sender);
        require(amount > 0 && amount <= available, "TAG unavailable");

        account.depositedTAG -= amount;
        tagCustody[msg.sender].record(account.depositedTAG);
        IERC20(tag).safeTransfer(msg.sender, amount);

        emit TAGWithdrawn(msg.sender, amount);
    }



    /// @notice Calcola quanto il portafoglio può ritirare in base al mandato e ai blocchi per debito.
    /// @dev Durante il mandato il ritiro richiede debito zero e lascia entrambe le quote minime in custodia.
    function withdrawable(Account memory account, bool active) private view returns(uint) {

        if (!active) return account.deposited - account.lockedExtra - account.lockedBase;
        return account.debt == 0 ? account.deposited - BASE_COLLATERAL - minimumExtra : 0;
    }



    function withdrawableTAG(Account memory account, bool active) private pure returns(uint) {

        if (active && account.debt != 0) return 0;
        return account.depositedTAG - account.lockedTAG;
    }



    /// @notice Preleva i token approvati dal chiamante e verifica che la custodia riceva l'importo esatto.
    function transferIn(IERC20 token, uint amount) private {

        uint balance = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), amount);
        require(token.balanceOf(address(this)) == balance + amount, "Incorrect deposit credit");
    }










    //%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

        // 𝘿𝙚𝙗𝙞𝙩𝙤 𝙚 𝙨𝙤𝙨𝙥𝙚𝙣𝙨𝙞𝙤𝙣𝙚

    //%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%



    /// @notice Mostra la posizione aggiornata al tempo corrente anche senza transazioni di aggiornamento.
    function position(address wallet) external view returns(Position memory result) {

        (Account memory account, bool active) = projectedAccount(wallet);
        uint base = Math.min(BASE_COLLATERAL, account.deposited);

        // Dopo la fine del mandato un ritiro libero può ridurre il saldo sotto il minimo attivo.
        base = Math.min(base, account.deposited - account.lockedExtra);

        result.deposited = account.deposited;
        result.debtUSDT = debtUSDT(account.debt);
        result.availableBase = base - account.lockedBase;
        result.availableExtra = account.deposited - base - account.lockedExtra;
        result.lockedExtra = account.lockedExtra;
        result.lockedBase = account.lockedBase;
        result.withdrawable = withdrawable(account, active);
        result.active = active;
        result.suspended = active && account.suspended;
        result.depositedTAG = account.depositedTAG;
        result.lockedTAG = account.lockedTAG;
        result.withdrawableTAG = withdrawableTAG(account, active);
    }





    /// @notice Legge lo stato durante un mandato, compresa la soglia raggiunta senza transazioni.
    /// @dev Restituisce Unknown per un immobile diverso, per una data futura o per un istante senza mandato del portafoglio.
    function statusAt(address _property, address wallet, uint timestamp) external view override returns(Status) {

        if (_property != address(property) || wallet == address(0) || timestamp > block.timestamp) return Status.Unknown;

        Mandate memory current = mandate;
        if (wallet == current.wallet && timestamp >= current.updatedAt) {
            Account memory account = projectAt(current, timestamp);
            return account.suspended ? Status.Suspended : Status.NotSuspended;
        }

        return Status(suspensionHistory[wallet].upperLookupRecent(SafeCast.toUint48(timestamp)));
    }



    /// @notice Registra il debito maturato e aggiorna i blocchi fino all'istante corrente o alla cessazione.
    function checkpoint() private {

        require(settle(), "Refresh pending fee periods");
    }



    function settle() private returns(bool) {

        if (mandate.wallet == address(0)) return true;

        uint until = block.timestamp;
        uint processed;
        while (nextTermsAt <= until && nextTermsAt != mandate.endsAt) {
            if (processed == MAX_PERIODS_PER_UPDATE) return false;

            uint boundary = nextTermsAt;
            accrueUntil(boundary);
            Mandate memory current = mandate;
            updateTerms(current, boundary, true);
            mandate = current;

            Account memory account = accounts[current.wallet];
            applyCoverage(current.wallet, account, account.debt, boundary, 0);
            nextTermsAt = SafeCast.toUint48(boundary + TERMS_PERIOD);
            processed++;
        }

        accrueUntil(until);
        if (until == mandate.endsAt) {
            recordStatus(mandate.wallet, until, Status.Unknown);
            delete mandate;
            delete nextTermsAt;
        }
        return true;
    }



    function accrueUntil(uint until) private {

        Mandate memory current = mandate;
        Account memory account = accounts[current.wallet];
        uint previousDebt = account.debt;
        account.debt += current.rate * (until - current.updatedAt);
        mandate.updatedAt = SafeCast.toUint48(until);

        applyCoverage(current.wallet, account, previousDebt, current.updatedAt, current.rate);
    }



    /// @notice Calcola la posizione e lo stato del mandato al tempo corrente senza scrivere nello storage.
    function projectedAccount(address wallet) private view returns(Account memory account, bool active) {

        account = accounts[wallet];
        Mandate memory current = mandate;
        if (wallet == address(0) || wallet != current.wallet) return (account, false);

        return (projectAt(current, block.timestamp), true);
    }



    /// @dev La proiezione riproduce gli stessi periodi e blocchi della contabilizzazione.
    function projectAt(Mandate memory current, uint timestamp) private view returns(Account memory account) {

        account = accounts[current.wallet];
        uint boundary = nextTermsAt;
        while (boundary <= timestamp) {
            account.debt += current.rate * (boundary - current.updatedAt);
            coverDebt(account, current);
            current.updatedAt = SafeCast.toUint48(boundary);

            termsFor(current, boundary, true);
            coverDebt(account, current);
            boundary += TERMS_PERIOD;
        }

        account.debt += current.rate * (timestamp - current.updatedAt);
        coverDebt(account, current);
    }



    /// @notice Registra i token bloccati e l'istante in cui il Beneficiario ha esaurito la quota aggiuntiva.
    /// @dev Se la soglia è stata superata tra due operazioni, ricostruisce il primo secondo in cui è stata raggiunta.
    function applyCoverage(address wallet, Account memory account, uint previousDebt, uint from, uint rate) private {

        bool wasSuspended = account.suspended;
        uint thresholdUnits = account.deposited - BASE_COLLATERAL + account.lockedBase;
        coverDebt(account, mandate);

        if (!wasSuspended && account.suspended) {
            // L'arrotondamento per eccesso esaurisce l'extra oltre l'ultima unità ancora libera.
            uint threshold = Math.mulDiv(thresholdUnits - 1, coverageDenominator(mandate.value), mandate.supply) + 1;
            uint tagCoverage = Math.saturatingMul(account.depositedTAG, mandate.tagUnitValue * YEAR_BPS);
            threshold = Math.saturatingAdd(threshold, tagCoverage);

            uint effectiveAt = from;
            if (rate != 0 && threshold > previousDebt) {
                effectiveAt += Math.ceilDiv(threshold - previousDebt, rate);
            }

            if (mandate.endsAt == 0 || effectiveAt < mandate.endsAt) {
                recordStatus(wallet, effectiveAt, Status.Suspended);
                emit Suspended(wallet, effectiveAt);
            }
        }

        accounts[wallet] = account;
    }



    /// @notice Usa i TAG depositati prima della quota aggiuntiva e della quota base in Property.
    /// @dev I blocchi già maturati contribuiscono alla copertura e restano fino al saldo.
    function coverDebt(Account memory account, Mandate memory current) private pure {

        uint extra = account.deposited - BASE_COLLATERAL;
        uint denominator = coverageDenominator(current.value);
        uint alreadyLocked = account.lockedExtra + account.lockedBase;
        uint propertyCoverage = Math.mulDiv(alreadyLocked, denominator, current.supply);
        uint tagUnitDebt = current.tagUnitValue * YEAR_BPS;
        uint lockedTAGValue = Math.saturatingMul(account.lockedTAG, tagUnitDebt);
        uint remaining = Math.saturatingSub(Math.saturatingSub(account.debt, propertyCoverage), lockedTAGValue);

        if (tagUnitDebt > 0 && remaining > 0) {
            uint newLockedTAG = Math.min(account.depositedTAG - account.lockedTAG, Math.ceilDiv(remaining, tagUnitDebt));
            account.lockedTAG += newLockedTAG;
            remaining = Math.saturatingSub(remaining, Math.saturatingMul(newLockedTAG, tagUnitDebt));
        }

        if (remaining > 0) {
            uint required = Math.min(
                account.deposited, Math.mulDiv(remaining + propertyCoverage, current.supply, denominator, Math.Rounding.Ceil)
            );
            uint additional = required - alreadyLocked;
            uint fromExtra = Math.min(additional, extra - account.lockedExtra);

            account.lockedExtra += fromExtra;
            account.lockedBase += additional - fromExtra;
        }

        if (account.lockedExtra == extra) account.suspended = true;
    }



    /// @notice Restituisce il denominatore che converte il debito interno in unità minime di Property.
    function coverageDenominator(uint value) private pure returns(uint) {
        return value * YEAR_BPS * FEE_PRECISION;
    }


    /// @notice Converte il debito interno in unità minime di USDT, arrotondando per eccesso.
    function debtUSDT(uint debt) private pure returns(uint) {
        return Math.ceilDiv(debt, YEAR_BPS * FEE_PRECISION);
    }


    /// @notice Registra lo stato di sospensione del portafoglio con il suo timestamp di decorrenza.
    function recordStatus(address wallet, uint timestamp, Status status) private {

        suspensionHistory[wallet].push(SafeCast.toUint48(timestamp), uint208(status));
    }
}
