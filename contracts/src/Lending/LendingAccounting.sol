// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ITAG} from "../interfaces/ITAG.sol";
import {LendingStorage} from "./LendingStorage.sol";


/// @notice Letture, interessi e contabilità condivisi dalle operazioni della pool.
abstract contract LendingAccounting is LendingStorage {




    /// @notice Calcola il tasso annuo del prestito in base alla liquidità utilizzata.
    function borrowRate(address _asset) public view returns(uint) {

        checkAsset(_asset);

        Reserve memory reserve = reserves[_asset];

        // Utilizzo = debito / (liquidità disponibile + debito).
        uint utilization = reserve.cash + reserve.borrowed == 0

            ? 0
            : Math.mulDiv(reserve.borrowed, BPS, reserve.cash + reserve.borrowed)
        ;

        // Prima della soglia ottimale si usa slope1, oltre la soglia si aggiunge slope2.
        RiskConfig memory rateConfig = risk[_asset];
        if (utilization <= rateConfig.optimalUsage) {

            return rateConfig.baseRate + Math.mulDiv(rateConfig.slope1, utilization, rateConfig.optimalUsage);
        }

        return rateConfig.baseRate + rateConfig.slope1 + Math.mulDiv(

            rateConfig.slope2,
            utilization - rateConfig.optimalUsage,
            BPS - rateConfig.optimalUsage
        );
    }





    /// @notice Restituisce la riserva includendo gli interessi maturati, senza modificare lo storage.
    function getReserve(address _asset) public view returns(Reserve memory reserve) {

        checkAsset(_asset);
        reserve = reserves[_asset];

        // Interesse semplice sul tempo trascorso dall’ultimo aggiornamento.
        uint rateOverTime = borrowRate(_asset) * (block.timestamp - reserve.updated);

        uint interest = Math.mulDiv(reserve.borrowed, rateOverTime, BPS * YEAR);

        // Recupera anche le frazioni conservate dagli aggiornamenti precedenti.
        interest += (mulmod(reserve.borrowed, rateOverTime, BPS * YEAR) + interestRemainder[_asset]) / (BPS * YEAR);

        // Gli interessi aumentano sia il debito sia il credito dei lenders.
        reserve.borrowed += interest;
        reserve.lent += interest;
        reserve.updated = block.timestamp;
    }





    /// @notice Restituisce il tasso annuo riconosciuto ai lenders.
    function supplyRate(address _asset) external view returns(uint) {

        checkAsset(_asset);

        Reserve memory reserve = reserves[_asset];
        uint assets = lenderAssets(reserve);
        return assets == 0
            ? 0
            : Math.mulDiv(borrowRate(_asset), reserve.borrowed, assets)
        ;
    }





    /// @notice Converte le quote del lender nella quantità di token, inclusi gli interessi.
    function depositBalance(address _user, address _asset) public view returns(uint) {

        Reserve memory reserve = getReserve(_asset);
        return reserve.lendShares == 0
            ? 0
            : Math.mulDiv(userLendShares[_user][_asset], lenderAssets(reserve), reserve.lendShares)
        ;
    }





    /// @notice Valore delle quote al netto del debito registrato come perdita.
    function lenderAssets(Reserve memory _reserve) internal pure returns(uint) {

        return _reserve.lent - _reserve.deficit;
    }





    /// @notice Converte le quote di debito nei token dovuti, arrotondando per eccesso.
    function debtBalance(address _user, address _asset) public view returns(uint) {

        Reserve memory reserve = getReserve(_asset);
        return reserve.debtShares == 0
            ? 0
            : Math.mulDiv(userDebtShares[_user][_asset], reserve.borrowed, reserve.debtShares, Math.Rounding.Ceil)
        ;
    }





    /// @notice Restituisce limite di prestito, debito e health factor della posizione complessiva.
    function accountData(address _user) public view returns(uint capacity, uint debt, uint healthFactor) {

        uint liquidationCollateralValue;

        // Somma i valori USD di TAG e USDT, applicando le rispettive soglie.
        for (uint i; i < 2; i++) {

            address asset = i == 0

                ? TAG
                : USDT
            ;

            uint collateralValue = tokenValue(asset, depositBalance(_user, asset), false);
            capacity += Math.mulDiv(collateralValue, risk[asset].ltv, BPS);
            liquidationCollateralValue += Math.mulDiv(collateralValue, risk[asset].threshold, BPS);
            debt += tokenValue(asset, debtBalance(_user, asset), true);
        }

        // Sotto 1e18 la posizione è liquidabile; senza debito il valore è massimo.
        healthFactor = debt == 0
        
            ? type(uint).max
            : Math.mulDiv(liquidationCollateralValue, 1e18, debt)
        ;
    }





    /// @notice Accetta soltanto i due token configurati all’inizializzazione.
    function checkAsset(address _asset) internal view {

        require(_asset == TAG || _asset == USDT, "Unsupported asset");
    }





    /// @notice Verifica assenza di deficit e copertura del debito entro il limite LTV.
    function checkRiskIncrease(address _user) internal view {

        require(reserves[TAG].deficit == 0 && reserves[USDT].deficit == 0, "Uncovered deficit");
        (uint borrowLimit, uint debtValue,) = accountData(_user);

        require(debtValue <= borrowLimit, "Insufficient collateral");
    }





    /// @notice Aggiorna entrambe le riserve prima di modificare una posizione.
    function updateReserves() internal {

        updateReserve(TAG);
        updateReserve(USDT);
    }





    /// @notice Registra gli interessi e conserva le frazioni inferiori all’unità minima del token.
    function updateReserve(address _asset) private {

        Reserve storage previousReserve = reserves[_asset];

        uint rateOverTime = borrowRate(_asset) * (block.timestamp - previousReserve.updated);
        uint remainder = (mulmod(previousReserve.borrowed, rateOverTime, BPS * YEAR) + interestRemainder[_asset]) % (BPS * YEAR);

        // Calcola prima il nuovo saldo, poi registra il residuo per il prossimo aggiornamento.
        Reserve memory reserve = getReserve(_asset);

        interestRemainder[_asset] = remainder;

        uint interest = reserve.borrowed - reserves[_asset].borrowed;
        reserves[_asset] = reserve;
        if (interest > 0) {

            emit Accrued(_asset, interest);
        }

        settleReserveWithoutDepositors(_asset);
    }





    /// @notice Estingue il deficit quando le sole quote rimaste sono quelle della pool.
    function settleReserveWithoutDepositors(address _asset) internal {

        Reserve storage reserve = reserves[_asset];
        uint deficit = reserve.deficit;
        if (deficit == 0 && (reserve.lent > 0 || reserve.lendShares == 0)) {

            return;
        }
        uint poolShares = userLendShares[address(this)][_asset];
        if (reserve.lendShares != poolShares) {

            return;
        }
        if (deficit > 0) {

            reserve.lent -= deficit;
            reserve.deficit = 0;
            emit DeficitWrittenOff(_asset, deficit);
        }

        // Le quote della pool con attivi restano coperte da liquidità o prestiti.
        if (poolShares > 0 && reserve.lent == 0) {

            userLendShares[address(this)][_asset] = 0;
            reserve.lendShares = 0;
            emit ResidualCollateralBurned(_asset, poolShares);
        }
    }





    /// @notice Calcola il controvalore USD a 6 decimali: USDT vale 1 USD, TAG segue il valore contabile.
    function tokenValue(

        address _asset,
        uint _amount,
        bool _roundUp

    ) internal view returns(uint) {

        if (_amount == 0 || _asset == USDT) {

            return _amount;
        }
        uint tagSupply = IERC20(TAG).totalSupply();

        uint tagValue = ITAG(TAG).getValue();

        require(tagSupply > 0 && tagValue > 0, "Invalid TAG valuation");
        return Math.mulDiv(_amount, tagValue, tagSupply, _roundUp ? Math.Rounding.Ceil : Math.Rounding.Floor);
    }





    /// @notice Riduce le quote di debito e restituisce l’importo effettivo da incassare.
    function reduceDebt(

        address _user,
        address _asset,
        uint _maximum

    ) internal returns(uint amount) {


        Reserve storage reserve = reserves[_asset];

        uint debtAmount = debtBalance(_user, _asset);
        require(_maximum > 0 && debtAmount > 0, "Invalid repayment");


        //------------------------------------------------------------------------------------------


        // Non brucia più quote di quelle coperte dal rimborso massimo.
        uint sharesToBurn = _maximum >= debtAmount
            ? userDebtShares[_user][_asset]
            : Math.mulDiv(_maximum, reserve.debtShares, reserve.borrowed)
        ;

        require(sharesToBurn > 0, "Repayment too small");
        amount = Math.mulDiv(sharesToBurn, reserve.borrowed, reserve.debtShares, Math.Rounding.Ceil);

        // Aggiorna il debito e la liquidità; il chiamante gestisce il trasferimento.
        userDebtShares[_user][_asset] -= sharesToBurn;
        reserve.debtShares -= sharesToBurn;
        reserve.borrowed -= amount;
        reserve.cash += amount;
    }
}
