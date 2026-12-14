// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {OwnableUpgradeable} from "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";

import {BeneficiaryRegistry} from "./BeneficiaryRegistry.sol";
import {IPROP, mandateCollateral} from "./Tokens/Property.sol";
import {ITokenFeeHistory} from "./Tokens/TokenFeeHistory.sol";



interface IFeesToken is IERC20Metadata, IPROP {}

interface IFeesProperty is IFeesToken {
    function custody() external view returns(address);
    function burnExpiredBalance() external;
    function pendingBurn() external view returns(uint);
}



interface IFeesPool {

    function TAG() external view returns(address);
    function beneficiaryRegistry() external view returns(address);
}


interface IFeesGovernance {

    /// @notice Restituisce l'indirizzo del token Property associato alla Governance.
    function property() external view returns(address);

    /// @notice Restituisce il contratto di custodia e riscossione associato alla Governance.
    function fees() external view returns(address);
    function renewAfterPayment(address wallet) external returns(uint);
}



/// @notice Custodisce Property e incassa in USDT le commissioni del Beneficiario di un immobile.
contract PropertyFees is ReentrancyGuard, OwnableUpgradeable {

    using SafeERC20 for IERC20;



    uint public constant GRACE_PERIOD = 30 days;
    uint public constant ANNUAL_FEE_BPS = 600;
    uint private constant YEAR_BPS = 365 days * 10_000;
    uint private constant FEE_PRECISION = 10**18;
    uint private constant MAX_CHANGES = 64;

    // Storage del proxy: non riordinare o cambiare tipo nelle implementazioni successive.
    IFeesProperty public property;
    IFeesToken public tag;
    IERC20 public USDT;
    address public treasury;

    address public governance;



    struct Account {

        uint deposited;
        uint locked;
        uint debt;
        uint liquidatableAt;
    }



    Mandate private mandate;
    struct Mandate {

        address wallet;
        uint48 updatedAt;
        uint endsAt;
        uint value;
        uint supply;
        uint rate;
    }



    struct Position {

        uint deposited;
        uint debtUSDT;
        uint available;
        uint locked;
        uint withdrawable;
        bool active;
        uint collateralUSDT;
        uint remainingUSDT;
        uint liquidatableAt;
    }



    mapping(address => Account) private accounts;

    BeneficiaryRegistry public registry;

    event RegistryLinked(address indexed registry);

    event Deposited(address indexed wallet, uint amount);
    event Paid(address indexed wallet, uint amount, uint remainingDebtUSDT);
    event TreasuryChanged(address indexed previousTreasury, address indexed newTreasury);
    event Withdrawn(address indexed wallet, uint amount);
    event GraceInherited(address indexed wallet, uint liquidatableAt);
    event GraceStarted(address indexed wallet, uint effectiveAt, uint liquidatableAt);
    event CollateralRebalanced(address indexed wallet, uint retained, uint excess);
    event CollateralReassigned(address indexed previous, address indexed wallet, uint amountUSDT, uint remainingDebtUSDT);
    event Resumed(address indexed wallet, uint effectiveAt);
    event GovernanceLinked(address indexed governance);
    event TermsObserved(address indexed wallet, uint value, uint supply, uint held);



    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {

        _disableInitializers();
    }



    /// @notice Configura il proprietario, i token e la tesoreria.
    function initialize(address _property, address _usdt, address _treasury, address _owner) external initializer {

        require(_property.code.length > 0 && _usdt.code.length > 0 && _property != _usdt, "Invalid fee tokens");
        updateTreasury(_treasury);

        property = IFeesProperty(_property);
        USDT = IERC20(_usdt);
        require(property.decimals() == 6 && IERC20Metadata(_usdt).decimals() == 6, "Invalid decimals");

        address pool = property.pool();
        require(pool.code.length > 0, "Invalid Property pool");

        IFeesToken poolTAG = IFeesToken(IFeesPool(pool).TAG());
        require(
            address(poolTAG).code.length > 0 && address(poolTAG) != _property && address(poolTAG) != _usdt,
            "Invalid pool TAG"
        );
        require(poolTAG.pool() == pool && poolTAG.decimals() == 6, "Invalid pool TAG");
        require(keccak256(bytes(poolTAG.getTAG())) == keccak256(bytes(property.getTAG())), "TAG category mismatch");
        tag = poolTAG;

        uint total = property.totalSupply();
        require(total > 1 && total <= type(uint64).max, "Invalid Property supply");
        requireFeeHistory(_property);
        requireFeeHistory(address(poolTAG));

        __Ownable_init(_owner);
    }



    /// @notice Cambia il destinatario dei prossimi pagamenti, anche per debiti già maturati.
    function setTreasury(address _treasury) external onlyOwner nonReentrant {

        updateTreasury(_treasury);
    }



    function updateTreasury(address _treasury) private {

        require(_treasury != address(0) && _treasury != address(this), "Invalid treasury");
        emit TreasuryChanged(treasury, _treasury);
        treasury = _treasury;
    }



    function requireFeeHistory(address token) private view {

        try ITokenFeeHistory(token).feeTermsAt(address(this), block.timestamp) returns(ITokenFeeHistory.Terms memory terms) {

            require(terms.value == IFeesToken(token).getValue() && terms.supply == IERC20(token).totalSupply()
                && terms.balance == IERC20(token).balanceOf(address(this)) && terms.until > block.timestamp, "Invalid token fee history");
        } catch { revert("Missing token fee history"); }
    }



    /// @notice Riserva la funzione alla Governance collegata.
    modifier onlyGovernance() {
        require(msg.sender == governance, "Only fee Governance");
        _;
    }



    //%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

        // 𝙈𝙖𝙣𝙙𝙖𝙩𝙤 𝙚 𝙧𝙞𝙡𝙚𝙫𝙖𝙯𝙞𝙤𝙣𝙞

    //%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%



    /// @notice Il proprietario collega una sola volta un contratto Governance che usa questa custodia.
    function setGovernance(address _governance) external onlyOwner {

        require(governance == address(0) && _governance.code.length > 0, "Invalid fee Governance");

        IFeesGovernance candidate = IFeesGovernance(_governance);
        require(candidate.property() == address(property), "Fees Property mismatch");
        require(candidate.fees() == address(this), "Invalid fee Governance");

        governance = _governance;
        emit GovernanceLinked(_governance);
    }



    /// @notice Collega una volta il registro comune e registra anche un mandato già in corso dopo un upgrade.
    function linkRegistry() external {

        require(msg.sender == IFeesPool(property.pool()).beneficiaryRegistry(), "Only pool registry");
        BeneficiaryRegistry _registry = BeneficiaryRegistry(msg.sender);

        require(address(registry) == address(0) && property.custody() == address(this), "Registry unavailable");
        require(_registry.category(address(this)) == keccak256(bytes(property.getTAG())), "Unregistered custody");
        registry = _registry;
        if (mandate.endsAt > block.timestamp) registry.assign(mandate.wallet, mandate.endsAt);
        emit RegistryLinked(address(_registry));
    }



    function collateral() public view returns(uint) {
        return mandateCollateral(property.totalSupply());
    }


    function funded(address wallet) private view returns(bool) {

        Account storage account = accounts[wallet];
        return wallet != address(0) && mandate.wallet == address(0) && address(registry) != address(0)
            && account.debt == 0 && account.deposited >= collateral();
    }


    function startMandate(address wallet, uint expiration) external onlyGovernance nonReentrant {

        require(funded(wallet), "Mandate funding unavailable");
        start(wallet, expiration);
    }


    function start(address wallet, uint expiration) private {

        registry.assign(wallet, expiration);
        Account storage account = accounts[wallet];
        uint excess = account.deposited - collateral();
        if (excess != 0) {

            account.deposited -= excess;
            IERC20(address(property)).safeTransfer(wallet, excess);
            emit Withdrawn(wallet, excess);
        }

        Mandate memory current;
        current.wallet = wallet;
        current.endsAt = expiration;
        current.updatedAt = SafeCast.toUint48(block.timestamp);
        (, uint held) = termsFor(current, accounts[wallet]);
        emit TermsObserved(wallet, current.value, current.supply, held);
        mandate = current;
        if (account.liquidatableAt != 0) emit GraceInherited(wallet, account.liquidatableAt);
    }


    function renew(address wallet, uint expiration, uint maxUSDT) external onlyGovernance nonReentrant {

        require(wallet == mandate.wallet && block.timestamp < mandate.endsAt, "Inactive mandate");
        checkpoint();
        clearDebt(wallet, maxUSDT);
        extendMandate(wallet, expiration);
    }


    function extendMandate(address wallet, uint expiration) private {

        registry.assign(wallet, expiration);
        mandate.endsAt = expiration;
    }


    function clearDebt(address wallet, uint maxUSDT) private {

        uint due = debtUSDT(accounts[wallet].debt);
        require(due <= maxUSDT, "Fees outstanding");
        if (due != 0) collect(wallet, due);
    }


    function endMandate(address wallet) external onlyGovernance nonReentrant {

        checkpoint();
        if (block.timestamp < mandate.endsAt) require(accounts[wallet].liquidatableAt == 0, "Full payment required");
        release(wallet);
    }


    function release(address wallet) private {

        require(wallet != address(0) && wallet == mandate.wallet, "Invalid mandate end");
        registry.release(wallet);
        delete mandate;
    }


    function expire(address wallet) external onlyGovernance nonReentrant {

        require(wallet == mandate.wallet && block.timestamp >= mandate.endsAt, "Active mandate");
        checkpoint();
        // La garanzia resta vincolata fino al pagamento. Il registro libera già il wallet alla scadenza.
        property.burnExpiredBalance();
    }


    /// @notice Prezzo, deposito richiesto ed eccedenza, anche prima della sincronizzazione del burn.
    function takeoverQuote() public view returns(uint priceUSDT, uint retained, uint excess) {

        uint deposited = accounts[mandate.wallet].deposited;
        if (deposited == 0) return (0, 0, 0);

        uint supply = property.totalSupply() - property.pendingBurn();
        retained = mandateCollateral(supply);
        excess = deposited - retained;
        uint value = property.getValue();
        if (block.timestamp < mandate.endsAt) value = feeValue(value);
        priceUSDT = Math.mulDiv(deposited, value, supply, Math.Rounding.Ceil);
    }


    /// @dev Solo la successione ordinaria conserva il debito e la decorrenza della tolleranza.
    function moveMandate(address from, address to, uint expiration, bool inherited, uint maxUSDT) external onlyGovernance nonReentrant {

        checkpoint();
        release(from);
        Account storage previous = accounts[from];
        Account storage recipient = accounts[to];
        require(recipient.debt == 0, "Recipient debt");
        if (inherited) {

            recipient.debt = previous.debt;
            recipient.locked = previous.locked;
            recipient.liquidatableAt = previous.liquidatableAt;
        } else clearDebt(from, maxUSDT);

        recipient.deposited += previous.deposited;
        delete accounts[from];
        start(to, expiration);
    }



    /// @notice Il subentrante paga la garanzia alla tesoreria. Gli arretrati eccedenti restano al cedente.
    function liquidate(address from, address to, uint expiration, uint maxUSDT) external onlyGovernance nonReentrant {

        require(from != to && from == mandate.wallet, "Inactive mandate");
        checkpoint();
        Account storage previous = accounts[from];
        if (block.timestamp < mandate.endsAt) {
            require(previous.liquidatableAt != 0 && block.timestamp >= previous.liquidatableAt, "Not liquidatable");
        }
        require(accounts[to].debt == 0, "Recipient debt");

        (uint amount, uint retained, uint excess) = takeoverQuote();
        require(amount > 0 && amount <= maxUSDT, "Price exceeds limit");
        release(from);
        accounts[to].deposited += previous.deposited;
        uint residual = Math.saturatingSub(previous.debt, Math.saturatingMul(amount, YEAR_BPS * FEE_PRECISION));
        delete accounts[from];
        accounts[from].debt = residual;

        start(to, expiration);
        payTreasury(to, amount);
        emit CollateralRebalanced(to, retained, excess);
        emit CollateralReassigned(from, to, amount, debtUSDT(residual));
    }


    /// @notice Avanza di un gruppo di variazioni. Restituisce true quando il debito è aggiornato.
    function refreshTerms() external returns(bool) {

        return settle();
    }



    /// @dev Il deposito del Beneficiario rimane costante per l'intero mandato.
    function termsFor(Mandate memory current, Account memory account) private view returns(uint until, uint held) {

        ITokenFeeHistory.Terms memory asset = ITokenFeeHistory(address(property)).feeTermsAt(current.wallet, current.updatedAt);
        require(asset.value > 0 && asset.supply > 0, "Invalid Property valuation");
        current.value = feeValue(asset.value);
        current.supply = SafeCast.toUint64(asset.supply);
        held = Math.min(asset.balance + account.deposited, asset.supply);

        uint rate = Math.mulDiv(ANNUAL_FEE_BPS * current.value, (asset.supply - held) * FEE_PRECISION, asset.supply);
        (uint discount, uint change) = tagDiscount(current);
        current.rate = Math.saturatingSub(rate, discount);
        until = Math.min(asset.until, change);
        require(until > current.updatedAt, "Invalid fee history");
    }



    function tagDiscount(Mandate memory current) private view returns(uint discount, uint until) {

        ITokenFeeHistory.Terms memory asset = ITokenFeeHistory(address(tag)).feeTermsAt(current.wallet, current.updatedAt);
        if (asset.supply == 0) return (0, asset.until);

        uint scaledValue = feeValue(asset.value) * FEE_PRECISION;
        (uint liquid, uint change) = registry.feeBalanceAt(address(tag), current.wallet, current.updatedAt);

        uint held = Math.min(asset.balance + liquid, asset.supply);
        discount = Math.mulDiv(held, scaledValue * ANNUAL_FEE_BPS, asset.supply);
        until = Math.min(asset.until, change);
    }



    function feeValue(uint value) private pure returns(uint) {

        // Un valore storico oltre la precisione contabile non deve bloccare la contabilizzazione.
        return Math.min(value, type(uint128).max);
    }



    //%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

        // 𝘿𝙚𝙥𝙤𝙨𝙞𝙩𝙞, 𝙥𝙖𝙜𝙖𝙢𝙚𝙣𝙩𝙞 𝙚 𝙧𝙞𝙩𝙞𝙧𝙞

    //%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%



    /// @notice Deposita Property già approvati dal portafoglio.
    /// @param amount Importo da attribuire al depositante in unità minime di Property.
    function deposit(uint amount) external nonReentrant {

        require(governance != address(0), "Fees not linked");
        require(amount > 0, "Amount must be > 0");

        Account storage account = accounts[msg.sender];
        require(msg.sender != mandate.wallet && account.deposited + amount <= collateral(), "Fixed collateral");
        account.deposited += amount;

        transferIn(IERC20(address(property)), msg.sender, amount);

        emit Deposited(msg.sender, amount);
    }



    /// @notice Restituisce il deposito corrente del portafoglio, inclusi i Property bloccati per debito.
    function depositedBalance(address wallet) external view returns(uint) {
        return accounts[wallet].deposited;
    }



    /// @notice Incassa in USDT al massimo l'importo indicato dal portafoglio.
    /// @dev Ogni pagamento riuscito del Beneficiario rinnova il mandato in corso, anche se resta debito.
    /// @return amount Importo effettivamente versato alla tesoreria in unità minime di USDT.
    function pay(uint maxUSDT) external nonReentrant returns(uint amount) {

        if (msg.sender == mandate.wallet) checkpoint();
        amount = collect(msg.sender, maxUSDT);

        if (msg.sender == mandate.wallet && block.timestamp < mandate.endsAt) {

            uint expiration = IFeesGovernance(governance).renewAfterPayment(msg.sender);
            extendMandate(msg.sender, expiration);
        }
    }


    function collect(address wallet, uint maxUSDT) private returns(uint amount) {

        Account storage account = accounts[wallet];
        amount = Math.min(maxUSDT, debtUSDT(account.debt));
        require(amount > 0, "Nothing to pay");


        uint credit = amount * YEAR_BPS * FEE_PRECISION;
        if (credit >= account.debt) {

            if (account.liquidatableAt != 0 && mandate.wallet == wallet && block.timestamp < mandate.endsAt)
                emit Resumed(wallet, block.timestamp);
            account.debt = 0;
            account.locked = 0;
            account.liquidatableAt = 0;

        } else {

            require(account.liquidatableAt == 0 || wallet != mandate.wallet || block.timestamp >= mandate.endsAt, "Full payment required");
            account.debt -= credit;
            if (wallet == mandate.wallet) account.locked = lockedAmount(account, mandate);
        }

        payTreasury(wallet, amount);
        emit Paid(wallet, amount, debtUSDT(account.debt));
    }


    function payTreasury(address wallet, uint amount) private {

        transferIn(USDT, wallet, amount);
        uint treasuryBalance = USDT.balanceOf(treasury);
        USDT.safeTransfer(treasury, amount);
        require(USDT.balanceOf(treasury) == treasuryBalance + amount, "Incorrect treasury credit");
    }



    /// @notice Restituisce la quota ritirabile al portafoglio che l'ha depositata.
    function withdraw(uint amount) external nonReentrant {

        Account storage account = accounts[msg.sender];
        require(amount > 0 && amount <= withdrawable(account, mandate.wallet == msg.sender), "Collateral unavailable");

        account.deposited -= amount;

        IERC20(address(property)).safeTransfer(msg.sender, amount);

        emit Withdrawn(msg.sender, amount);
    }



    function withdrawable(Account memory account, bool active) private pure returns(uint) {

        return active ? 0 : account.deposited - account.locked;
    }



    /// @notice Preleva i token approvati dal chiamante e verifica che la custodia riceva l'importo esatto.
    function transferIn(IERC20 token, address wallet, uint amount) private {

        uint balance = token.balanceOf(address(this));
        token.safeTransferFrom(wallet, address(this), amount);
        require(token.balanceOf(address(this)) == balance + amount, "Incorrect deposit credit");
    }



    //%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

        // 𝘿𝙚𝙗𝙞𝙩𝙤 𝙚 𝙡𝙞𝙦𝙪𝙞𝙙𝙖𝙯𝙞𝙤𝙣𝙚

    //%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%



    /// @notice Mostra la posizione aggiornata al tempo corrente anche senza transazioni di aggiornamento.
    function position(address wallet) external view returns(Position memory result) {

        Mandate memory current = mandate;
        bool held = wallet != address(0) && wallet == current.wallet;
        Account memory account = accounts[wallet];
        if (held) advance(current, account, Math.min(block.timestamp, current.endsAt), type(uint).max);

        result.deposited = account.deposited;
        result.debtUSDT = debtUSDT(account.debt);
        result.available = account.deposited - account.locked;
        result.locked = account.locked;
        result.withdrawable = withdrawable(account, held);
        result.active = held && block.timestamp < current.endsAt;
        if (result.active) {

            uint value = coverage(current, account.deposited);
            result.collateralUSDT = debtUSDT(value);
            result.remainingUSDT = debtUSDT(Math.saturatingSub(value, account.debt));
            result.liquidatableAt = account.liquidatableAt;
        }
    }



    /// @notice Registra il debito maturato e aggiorna i blocchi fino all'istante corrente o alla cessazione.
    function checkpoint() private {

        require(settle(), "Refresh pending fee changes");
    }



    function settle() private returns(bool) {

        Mandate memory current = mandate;
        if (current.wallet == address(0)) return true;

        Account memory account = accounts[current.wallet];
        uint until = Math.min(block.timestamp, current.endsAt);
        uint deadline = account.liquidatableAt;
        advance(current, account, until, MAX_CHANGES);
        if (deadline == 0 && account.liquidatableAt != 0) {

            emit GraceStarted(current.wallet, account.liquidatableAt - GRACE_PERIOD, account.liquidatableAt);
        }

        mandate = current;
        accounts[current.wallet] = account;
        return current.updatedAt == until;
    }



    /// @dev Stesso calcolo per le letture e per le scritture. Ogni tariffa vale fino al prossimo movimento.
    function advance(Mandate memory current, Account memory account, uint until, uint limit) private view {

        while (current.updatedAt < until && limit != 0) {

            (uint change,) = termsFor(current, account);
            uint end = Math.min(change, until);
            accrue(current, account, end);
            current.updatedAt = SafeCast.toUint48(end);
            if (change > until) return;
            limit--;
        }

        if (current.updatedAt == until && until < current.endsAt) {

            termsFor(current, account);
            accrue(current, account, until);
        }
    }



    /// @dev La soglia usa la precisione interna del debito. Una rivalutazione può esaurire la copertura all'inizio del tratto.
    function accrue(Mandate memory current, Account memory account, uint end) private pure {

        uint beforeDebt = account.debt;
        account.debt += current.rate * (end - current.updatedAt);
        account.locked = lockedAmount(account, current);
        if (account.liquidatableAt != 0) return;

        uint threshold = coverage(current, account.deposited);
        if (account.debt < threshold) return;
        uint at = current.updatedAt;
        if (threshold > beforeDebt) at += Math.ceilDiv(threshold - beforeDebt, current.rate);
        if (at < current.endsAt) account.liquidatableAt = at + GRACE_PERIOD;
    }


    function coverage(Mandate memory current, uint amount) private pure returns(uint) {

        return Math.mulDiv(amount, current.value * YEAR_BPS * FEE_PRECISION, current.supply, Math.Rounding.Ceil);
    }


    function lockedAmount(Account memory account, Mandate memory current) private pure returns(uint) {

        return Math.min(account.deposited, Math.mulDiv(
            account.debt, current.supply, current.value * YEAR_BPS * FEE_PRECISION, Math.Rounding.Ceil
        ));
    }



    /// @notice Converte il debito interno in unità minime di USDT, arrotondando per eccesso.
    function debtUSDT(uint debt) private pure returns(uint) {
        return Math.ceilDiv(debt, YEAR_BPS * FEE_PRECISION);
    }
}
