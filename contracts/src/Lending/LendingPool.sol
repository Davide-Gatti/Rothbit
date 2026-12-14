// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ITAG} from "../Tokens/TAG.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {BalanceHistory} from "../Tokens/BalanceHistory.sol";
import {LendingAccounting} from "./LendingAccounting.sol";


interface ILendingTAG {
    function pool() external view returns(address);
}


interface ILendingBacking {
    function TAG() external view returns(address);
    function poolTAG() external view returns(string memory);
}


contract LendingPool is LendingAccounting {
    using SafeERC20 for IERC20;
    using LendingFeeHistory for LendingFeeHistory.History;

    LendingFeeHistory.History private feeHistory;



    /// @notice Avvia lo storico anche per una riserva già popolata prima dell'upgrade.
    function syncFeeLiquidity() public {

        Reserve storage reserve = reserves[TAG];
        feeHistory.recordCash(reserve.cash, reserve.lendShares);
    }



    function feeBalanceAt(address wallet, uint timestamp) external view returns(uint balance, uint until) {

        require(timestamp <= block.timestamp, "Future fee balance");
        if (wallet == address(this)) return (0, type(uint).max);
        return feeHistory.balanceAt(wallet, userLendShares[wallet][TAG], timestamp);
    }



    function setLendShares(address wallet, address asset, uint shares) private {

        if (asset == TAG && wallet != address(this)) {

            feeHistory.recordShares(wallet, userLendShares[wallet][asset], shares);
        }
        userLendShares[wallet][asset] = shares;
    }




    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {

        _disableInitializers();
    }





    /// @notice Configura token, categoria, riserve e oracolo una sola volta nel proxy.
    function initialize(

        address _usdt,
        address _tag,
        address _owner,
        RiskConfig calldata _tagRisk,
        RiskConfig calldata _usdtRisk,
        address _tagPriceFeed,
        uint _tagPriceMaxAge

    ) external initializer {

        string memory category = checkTokens(_usdt, _tag);
        checkRiskConfig(_tagRisk);
        checkRiskConfig(_usdtRisk);
        __Ownable_init(_owner);
        USDT = _usdt;
        TAG = _tag;
        poolTAG = category;
        risk[_tag] = _tagRisk;
        risk[_usdt] = _usdtRisk;
        reserves[_tag].updated = block.timestamp;
        reserves[_usdt].updated = block.timestamp;
        configureTagPriceFeed(_tagPriceFeed, _tagPriceMaxAge);
    }





    function checkTokens(address _usdt, address _tag) private view returns(string memory category) {

        require(_usdt != _tag && _usdt.code.length > 0 && _tag.code.length > 0, "Invalid tokens");


        require(IERC20Metadata(_usdt).decimals() == 6 && IERC20Metadata(_tag).decimals() == 6, "Invalid decimals");
        address backing = ILendingTAG(_tag).pool();

        require(backing.code.length > 0 && ILendingBacking(backing).TAG() == _tag, "Invalid backing pool");
        category = ITAG(_tag).getTAG();

        require(

            bytes(category).length > 0 && keccak256(bytes(category)) == keccak256(bytes(ILendingBacking(backing).poolTAG())),
            "Category mismatch"
        );
    }





    /// @notice Imposta un feed TAG/USD con prezzo valido e durata massima in secondi.
    function setTagPriceFeed(address _feed, uint _maxAge) external onlyOwner {

        configureTagPriceFeed(_feed, _maxAge);
    }





    function configureTagPriceFeed(address _feed, uint _maxAge) private {

        readTagPrice(_feed, _maxAge);

        address previousFeed = tagPriceFeed;
        tagPriceFeed = _feed;
        tagPriceMaxAge = _maxAge;

        emit TagPriceFeedUpdated(previousFeed, _feed, _maxAge);
    }





    /// @notice Deposita TAG oppure USDT e assegna quote interne utilizzate anche come garanzia.
    function lend(address _asset, uint _amount) external nonReentrant {


        //𝐂𝐇𝐄𝐂𝐊𝐒

        checkAsset(_asset);
        updateReserves();

        Reserve storage reserve = reserves[_asset];
        require(_amount > 0 && reserve.deficit == 0, "Invalid supply");

        // Calcola le quote da assegnare, arrotondando per difetto.
        uint newShares = reserve.lendShares == 0

            ? _amount
            : Math.mulDiv(_amount, reserve.lendShares, lenderAssets(reserve))
        ;

        require(newShares > 0, "Supply too small");


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐄𝐅𝐅𝐄𝐂𝐓𝐒

        reserve.cash += _amount;
        reserve.lent += _amount;
        reserve.lendShares += newShares;
        setLendShares(msg.sender, _asset, userLendShares[msg.sender][_asset] + newShares);


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐈𝐍𝐓𝐄𝐑𝐀𝐂𝐓𝐈𝐎𝐍𝐒

        transferIn(_asset, _amount);

        if (_asset == TAG) syncFeeLiquidity();
        emit Supplied(msg.sender, _asset, _amount);
    }





    /// @notice Il massimo uint ritira tutto o chiude le quote senza valore in una riserva in deficit.
    function withdraw(address _asset, uint _amount) external nonReentrant {


        //𝐂𝐇𝐄𝐂𝐊𝐒

        checkAsset(_asset);
        updateReserves();

        Reserve storage reserve = reserves[_asset];

        uint depositedAmount = depositBalance(msg.sender, _asset);
        bool withdrawAll = _amount == type(uint).max;
        if (withdrawAll) {

            _amount = depositedAmount;
        }
        require(_amount <= depositedAmount && _amount <= reserve.cash, "Invalid withdrawal");
        require(
            _amount > 0 || (withdrawAll && reserve.deficit > 0 && userLendShares[msg.sender][_asset] > 0),
            "Invalid withdrawal"
        );

        // Calcola le quote da bruciare; il prelievo totale chiude tutte le quote.
        uint sharesToBurn = _amount == depositedAmount
        
            ? userLendShares[msg.sender][_asset]
            : Math.mulDiv(_amount, reserve.lendShares, lenderAssets(reserve), Math.Rounding.Ceil)
        ;

        require(_amount == depositedAmount || sharesToBurn < userLendShares[msg.sender][_asset], "Withdraw full balance");


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐄𝐅𝐅𝐄𝐂𝐓𝐒

        setLendShares(msg.sender, _asset, userLendShares[msg.sender][_asset] - sharesToBurn);
        reserve.lendShares -= sharesToBurn;
        reserve.lent -= _amount;
        reserve.cash -= _amount;

        settleReserveWithoutDepositors(_asset);

        // Controlla la copertura usando il saldo successivo al prelievo.
        if (_amount > 0 && userDebtShares[msg.sender][TAG] + userDebtShares[msg.sender][USDT] > 0) {

            checkRiskIncrease(msg.sender);
        }


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐈𝐍𝐓𝐄𝐑𝐀𝐂𝐓𝐈𝐎𝐍𝐒

        if (_amount > 0) {

            transferOut(_asset, _amount);
        }

        if (_asset == TAG) syncFeeLiquidity();
        emit Withdrawn(msg.sender, _asset, _amount);
    }





    /// @notice Prende un prestito soltanto se liquidità e garanzie sono sufficienti.
    function borrow(address _asset, uint _amount) external nonReentrant {

        //𝐂𝐇𝐄𝐂𝐊𝐒

        checkAsset(_asset);
        updateReserves();

        Reserve storage reserve = reserves[_asset];
        require(_amount > 0 && _amount <= reserve.cash, "Insufficient liquidity");

        // Le nuove quote di debito sono arrotondate per eccesso.
        uint newDebtShares = reserve.debtShares == 0
            ? _amount
            : Math.mulDiv(_amount, reserve.debtShares, reserve.borrowed, Math.Rounding.Ceil)
        ;


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐄𝐅𝐅𝐄𝐂𝐓𝐒

        reserve.borrowed += _amount;
        reserve.debtShares += newDebtShares;
        reserve.cash -= _amount;
        userDebtShares[msg.sender][_asset] += newDebtShares;

        // La verifica include anche il prestito appena registrato.
        checkRiskIncrease(msg.sender);


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐈𝐍𝐓𝐄𝐑𝐀𝐂𝐓𝐈𝐎𝐍𝐒

        transferOut(_asset, _amount);

        if (_asset == TAG) syncFeeLiquidity();
        emit Borrowed(msg.sender, _asset, _amount);
    }





    /// @notice Rimborsa il debito del chiamante. Il massimo uint rimborsa tutto.
    function repay(address _asset, uint _amount) external nonReentrant {

        //𝐂𝐇𝐄𝐂𝐊𝐒

        checkAsset(_asset);
        updateReserves();


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐄𝐅𝐅𝐄𝐂𝐓𝐒

        _amount = reduceDebt(msg.sender, _asset, _amount);


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐈𝐍𝐓𝐄𝐑𝐀𝐂𝐓𝐈𝐎𝐍𝐒

        transferIn(_asset, _amount);

        if (_asset == TAG) syncFeeLiquidity();
        emit Repaid(msg.sender, _asset, _amount);
    }





    /// @notice Rimborsa una posizione sotto health factor 1 e trasferisce quote di garanzia al liquidatore.
    /// @param _user Indirizzo del debitore la cui posizione viene liquidata.
    /// @param _debtAsset Indirizzo del token (TAG o USDT) che il liquidatore paga per rimborsare il debito.
    /// @param _collateralAsset Indirizzo del token (TAG o USDT) di cui il liquidatore riceve quote di garanzia.
    /// @param _maxRepay Importo massimo da pagare in unità minime del token di debito (100 USDT = 100_000_000).
    /// @param _minCollateralShares Minimo di quote interne da ricevere. Se il minimo non è raggiunto, la liquidazione si annulla.
    function liquidate(

        address _user,
        address _debtAsset,
        address _collateralAsset,
        uint _maxRepay,
        uint _minCollateralShares

    ) external nonReentrant {

        //𝐂𝐇𝐄𝐂𝐊𝐒

        checkAsset(_debtAsset);
        checkAsset(_collateralAsset);
        updateReserves();

        require(_user != msg.sender, "Self liquidation");
        (,, uint healthFactor) = accountData(_user);

        require(healthFactor < 1e18, "Healthy position");

        (uint debtShares, uint repayAmount, uint collateralShares) = liquidationQuote(

            _user, _debtAsset, _collateralAsset, _maxRepay
        );

        require(_maxRepay > 0 && userDebtShares[_user][_debtAsset] > 0, "Invalid repayment");
        require(debtShares > 0, "Repayment too small");
        require(collateralShares > 0 && collateralShares >= _minCollateralShares, "Invalid seizure");


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐄𝐅𝐅𝐄𝐂𝐓𝐒

        applyDebtRepayment(_user, _debtAsset, debtShares, repayAmount);
        setLendShares(_user, _collateralAsset, userLendShares[_user][_collateralAsset] - collateralShares);
        setLendShares(msg.sender, _collateralAsset, userLendShares[msg.sender][_collateralAsset] + collateralShares);


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐈𝐍𝐓𝐄𝐑𝐀𝐂𝐓𝐈𝐎𝐍𝐒

        transferIn(_debtAsset, repayAmount);

        emit Liquidated(_user, msg.sender, _debtAsset, _collateralAsset, repayAmount, collateralShares);

        // Senza altre garanzie, separa il debito residuo dal debito remunerato.
        if (userLendShares[_user][TAG] == 0 && userLendShares[_user][USDT] == 0) {
            recordPositionDeficit(_user);
        }
        syncFeeLiquidity();
    }





    /// @notice Registra la perdita di una posizione insolvente quando nessuna garanzia consente un rimborso.
    function closeInsolventPosition(address _user) external nonReentrant {

        updateReserves();

        uint tagDebt = debtBalance(_user, TAG);
        uint usdtDebt = debtBalance(_user, USDT);
        uint debtValue = tokenValue(TAG, tagDebt, true) + usdtDebt;
        uint collateralValue = tokenValue(TAG, depositBalance(_user, TAG), false) + depositBalance(_user, USDT);

        require(collateralValue < debtValue, "Position solvent");
        require(!hasLiquidation(_user, TAG) && !hasLiquidation(_user, USDT), "Repayment available");

        seizeResidualCollateral(_user, TAG);
        seizeResidualCollateral(_user, USDT);
        recordPositionDeficit(_user);
        syncFeeLiquidity();
    }





    /// @notice Copre volontariamente il deficit a beneficio pro rata delle quote ancora in circolazione.
    function coverDeficit(address _asset, uint _amount) external nonReentrant {

        //𝐂𝐇𝐄𝐂𝐊𝐒

        checkAsset(_asset);
        updateReserves();

        Reserve storage reserve = reserves[_asset];
        _amount = Math.min(_amount, reserve.deficit);

        require(_amount > 0, "No deficit to cover");


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐄𝐅𝐅𝐄𝐂𝐓𝐒

        reserve.deficit -= _amount;
        reserve.cash += _amount;


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐈𝐍𝐓𝐄𝐑𝐀𝐂𝐓𝐈𝐎𝐍𝐒

        transferIn(_asset, _amount);

        if (_asset == TAG) syncFeeLiquidity();
        emit DeficitCovered(msg.sender, _asset, _amount);
    }





    /// @notice Verifica i parametri percentuali, tutti espressi in basis point: 10000 = 100%.
    function checkRiskConfig(RiskConfig calldata _config) private pure {

        require(_config.ltv < _config.threshold && _config.threshold < BPS, "Invalid collateral limits");

        require(_config.bonus > 0 && _config.threshold * (BPS + _config.bonus) < BPS * BPS, "Invalid bonus");

        require(_config.closeFactor > 0 && _config.closeFactor <= BPS, "Invalid close factor");

        require(_config.optimalUsage > 0 && _config.optimalUsage < BPS, "Invalid utilization");

        require(_config.baseRate <= BPS && _config.slope1 <= BPS && _config.slope2 <= BPS, "Invalid rate");
    }





    /// @notice Calcola il rimborso effettivo e le quote da trasferire prima di modificare la posizione.
    function liquidationQuote(

        address _user,
        address _debtAsset,
        address _collateralAsset,
        uint _maxRepay

    ) private view returns(uint debtShares, uint repaid, uint collateralShares) {

        uint debtAmount = debtBalance(_user, _debtAsset);
        uint repayCap = Math.mulDiv(debtAmount, risk[_debtAsset].closeFactor, BPS, Math.Rounding.Ceil);
        if (repayCap == 0 || _maxRepay == 0) {

            return (0, 0, 0);
        }
        uint collateralLimit = liquidationLimit(_user, _debtAsset, _collateralAsset);
        (debtShares, repaid) = debtRepayment(_user, _debtAsset, Math.min(Math.min(_maxRepay, repayCap), collateralLimit));
        if (debtShares == 0) {

            return (0, 0, 0);
        }
        uint availableShares = userLendShares[_user][_collateralAsset];

        // Il residuo di arrotondamento passa al liquidatore solo se paga il limite effettivo.
        collateralShares = repaid == collateralLimit
            ? availableShares
            : liquidationCollateralShares(_debtAsset, _collateralAsset, repaid)
        ;

        if (collateralShares > availableShares) {

            collateralShares = 0;
        }
    }




    /// @notice Verifica il rimborso e il sequestro con lo stesso calcolo usato da liquidate.
    function hasLiquidation(address _user, address _debtAsset) private view returns(bool) {

        (,, uint tagShares) = liquidationQuote(_user, _debtAsset, TAG, type(uint).max);
        if (tagShares > 0) {

            return true;
        }
        (,, uint usdtShares) = liquidationQuote(_user, _debtAsset, USDT, type(uint).max);

        return usdtShares > 0;
    }





    /// @notice Vincola le quote residue alla pool per sottrarle al debitore senza assegnarle al chiamante.
    function seizeResidualCollateral(address _user, address _asset) private {

        uint shares = userLendShares[_user][_asset];
        if (shares == 0) {

            return;
        }
        setLendShares(_user, _asset, 0);
        userLendShares[address(this)][_asset] += shares;

        emit ResidualCollateralSeized(_user, _asset, shares);
    }





    /// @notice Calcola il debito rimborsabile con la garanzia disponibile, includendo il bonus.
    function liquidationLimit(

        address _user,
        address _debtAsset,
        address _collateralAsset

    ) private view returns(uint) {

        uint collateralValue = tokenValue(_collateralAsset, depositBalance(_user, _collateralAsset), false);

        uint repayValueLimit = Math.mulDiv(collateralValue, BPS, BPS + risk[_collateralAsset].bonus);
        return tokenAmount(_debtAsset, repayValueLimit, Math.Rounding.Floor);
    }





    /// @notice Converte il pagamento effettivo e il bonus in quote di garanzia.
    function liquidationCollateralShares(

        address _debtAsset,
        address _collateralAsset,
        uint _amount

    ) private view returns(uint) {

        uint seizedValue = Math.mulDiv(

            tokenValue(_debtAsset, _amount, true),
            BPS + risk[_collateralAsset].bonus,
            BPS,
            Math.Rounding.Ceil
        );
        uint collateralAmount = tokenAmount(_collateralAsset, seizedValue, Math.Rounding.Ceil);
        Reserve storage collateralReserve = reserves[_collateralAsset];

        return Math.mulDiv(collateralAmount, collateralReserve.lendShares, lenderAssets(collateralReserve), Math.Rounding.Ceil);
    }





    function recordPositionDeficit(address _user) private {

        recordDeficit(_user, TAG);
        recordDeficit(_user, USDT);
        settleReserveWithoutDepositors(TAG);
        settleReserveWithoutDepositors(USDT);
    }





    /// @notice Separa il debito senza garanzie e riduce il valore di tutte le quote della riserva.
    function recordDeficit(address _user, address _asset) private {

        if (userDebtShares[_user][_asset] == 0) {

            return;
        }
        Reserve storage reserve = reserves[_asset];

        uint amount = reduceDebt(_user, _asset, type(uint).max);

        // reduceDebt accredita liquidità: qui la annulla perché non è stato incassato nulla.
        reserve.cash -= amount;
        reserve.deficit += amount;

        emit DeficitRecorded(_user, _asset, amount);
    }





    /// @notice Riceve i token e verifica che la pool abbia incassato l’importo esatto.
    function transferIn(address _asset, uint _amount) private {

        uint poolBalance = IERC20(_asset).balanceOf(address(this));
        
        IERC20(_asset).safeTransferFrom(msg.sender, address(this), _amount);
        require(IERC20(_asset).balanceOf(address(this)) == poolBalance + _amount, "Invalid transfer amount");
    }





    /// @notice Invia i token e verifica gli importi addebitati alla pool e ricevuti dall’utente.
    function transferOut(address _asset, uint _amount) private {

        uint poolBalance = IERC20(_asset).balanceOf(address(this));

        uint userBalance = IERC20(_asset).balanceOf(msg.sender);

        IERC20(_asset).safeTransfer(msg.sender, _amount);


        require(

            IERC20(_asset).balanceOf(address(this)) + _amount == poolBalance && IERC20(_asset).balanceOf(msg.sender) == userBalance + _amount,
            "Invalid transfer amount"
        );
    }
}


library LendingFeeHistory {

    using BalanceHistory for BalanceHistory.Trace;

    // 128 bit di liquidità, meno di 80 di precisione.
    uint constant PRECISION = 1e24;

    struct Point {

        uint48 timestamp;
        uint shares;
    }

    struct History {

        BalanceHistory.Trace cashPerShare;
        mapping(address => Point[]) positions;
    }



    /// @dev Il rapporto cambia anche quando un altro utente prende o restituisce TAG.
    function recordCash(History storage self, uint cash, uint shares) internal {

        uint available = Math.min(cash, type(uint128).max);
        self.cashPerShare.record(shares == 0 ? 0 : available * PRECISION / shares);
    }



    /// @dev Registra soltanto chi cambia quote. Prima del primo movimento conserva le eventuali quote pre-upgrade.
    function recordShares(History storage self, address wallet, uint previous, uint shares) internal {

        Point[] storage points = self.positions[wallet];
        if (points.length == 0 && previous != 0) points.push().shares = previous;

        uint48 nowAt = SafeCast.toUint48(block.timestamp);
        if (points.length != 0 && points[points.length - 1].timestamp == nowAt) {

            points[points.length - 1].shares = shares;
            return;
        }

        Point storage point = points.push();
        point.timestamp = nowAt;
        point.shares = shares;
    }



    /// @notice Quota di liquidità al tempo richiesto. Senza quote si salta direttamente al prossimo deposito.
    function balanceAt(History storage self, address wallet, uint shares, uint timestamp) internal view returns(uint balance, uint until) {

        Point[] storage points = self.positions[wallet];
        uint next = upperBound(points, timestamp);
        until = next == points.length ? type(uint).max : points[next].timestamp;
        if (points.length != 0) shares = next == 0 ? 0 : points[next - 1].shares;
        if (shares == 0) return (0, until);

        (uint cash, uint change) = self.cashPerShare.balanceAt(timestamp);
        return (shares * cash / PRECISION, Math.min(until, change));
    }



    function upperBound(Point[] storage points, uint timestamp) private view returns(uint low) {

        uint high = points.length;
        while (low < high) {

            uint middle = Math.average(low, high);
            if (points[middle].timestamp > timestamp) high = middle;
            else low = middle + 1;
        }
    }
}
