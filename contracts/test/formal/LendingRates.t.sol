// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {LendingAccounting} from "../../src/Lending/LendingAccounting.sol";


// Stati contabili espliciti, senza modificare lo storage di una pool distribuita.
contract LendingRatesFormal is Test, LendingAccounting {

    address internal constant USER = address(0xB0B);


    function setUp() public {

        vm.warp(1);
        USDT = address(0x100);
        TAG = address(0x200);
        risk[USDT] = RiskConfig(5000, 7000, 500, 5000, 200, 8000, 400, 5000);
        risk[TAG] = risk[USDT];
    }


    function test_emptyReserveAndTotalLossPayNoInterest(uint64 loss) public {

        assert(this.supplyRate(USDT) == 0);
        assert(borrowRate(USDT) == 200);
        reserves[USDT] = Reserve(0, loss, 0, loss, 0, loss, 1);
        assert(this.supplyRate(USDT) == 0);
        assert(depositBalance(USER, USDT) == 0);
    }


    function test_supplyRateOnNetAssets(uint16 used, uint64 loss) public {

        vm.assume(used <= 10_000);
        reserves[USDT] = Reserve(10_000 - used, uint(loss) + 10_000, used, 10_000, used, loss, 1);

        uint expected = used <= 8000 ? 200 + uint(used) / 20 : 600 + (uint(used) - 8000) * 5 / 2;
        assert(borrowRate(USDT) == expected);
        assert(this.supplyRate(USDT) == expected * used / 10_000);
        assert(this.supplyRate(USDT) <= expected);
    }


    function test_supplyRateRejectsUnknownAsset() public {

        vm.expectRevert("Unsupported asset");
        this.supplyRate(USER);
    }


    function test_projectionMatchesSettlementWithRemainder(uint64 principal, uint32 elapsed, uint40 fraction) public {

        vm.assume(principal > 0 && fraction < BPS * YEAR);
        uint amount = principal;
        reserves[USDT] = Reserve(amount, 2 * amount, amount, 2 * amount, amount, 0, 1);
        interestRemainder[USDT] = fraction;
        vm.warp(1 + uint(elapsed));

        uint numerator = amount * 450 * elapsed + fraction;
        Reserve memory projected = getReserve(USDT);
        assert(projected.borrowed == amount + numerator / (BPS * YEAR));
        assert(projected.lent == amount + projected.borrowed);
        assert(reserves[USDT].borrowed == amount && interestRemainder[USDT] == fraction);

        updateReserves();
        assert(interestRemainder[USDT] == numerator % (BPS * YEAR));
        assert(keccak256(abi.encode(reserves[USDT])) == keccak256(abi.encode(projected)));
        updateReserves();
        assert(keccak256(abi.encode(reserves[USDT])) == keccak256(abi.encode(projected)));
        assert(interestRemainder[USDT] == numerator % (BPS * YEAR));
    }


    function test_onlyWorthlessPoolSharesAreBurned(uint64 shares, uint64 loss) public {

        vm.assume(shares > 0 && loss > 0);
        reserves[USDT] = Reserve(0, loss, 0, shares, 0, loss, 1);
        userLendShares[address(this)][USDT] = shares;
        settleReserveWithoutDepositors(USDT);

        assert(userLendShares[address(this)][USDT] == 0);
        assert(reserves[USDT].lendShares == 0 && reserves[USDT].deficit == 0);
        assert(reserves[USDT].lent == 0 && reserves[USDT].cash == 0);
    }


    function test_poolSharesWithCashSurviveWriteOff(uint64 cash, uint64 loss) public {

        vm.assume(cash > 0 && loss > 0);
        uint total = uint(cash) + loss;
        reserves[USDT] = Reserve(cash, total, 0, total, 0, loss, 1);
        userLendShares[address(this)][USDT] = total;
        settleReserveWithoutDepositors(USDT);

        assert(reserves[USDT].deficit == 0 && reserves[USDT].lent == cash);
        assert(reserves[USDT].lendShares == total);
        assert(depositBalance(address(this), USDT) == cash);
    }


    function test_lastExternalSharePreventsWriteOff(uint64 loss) public {

        vm.assume(loss > 0);
        reserves[USDT] = Reserve(0, loss, 0, loss, 0, loss, 1);
        userLendShares[address(this)][USDT] = loss - 1;
        userLendShares[USER][USDT] = 1;
        settleReserveWithoutDepositors(USDT);

        assert(reserves[USDT].deficit == loss && reserves[USDT].lent == loss);
        assert(reserves[USDT].lendShares == loss && userLendShares[USER][USDT] == 1);
    }


    function test_repaymentCannotShiftDebtToRemainingBorrower(uint32 first, uint32 second, uint32 interest, uint64 limit) public {

        vm.assume(first > 0 && second > 0);
        uint shares = uint(first) + second;
        uint debt = shares + interest;
        reserves[USDT] = Reserve(0, debt, debt, shares, shares, 0, 1);
        userDebtShares[USER][USDT] = first;
        userDebtShares[address(this)][USDT] = second;

        uint before = debtBalance(address(this), USDT);
        (uint burned, uint paid) = debtRepayment(USER, USDT, limit);
        assert(burned <= first && paid <= limit);
        assert(paid == (burned * debt + shares - 1) / shares);
        if (burned < first) assert((burned + 1) * debt > uint(limit) * shares);

        applyDebtRepayment(USER, USDT, burned, paid);
        assert(debtBalance(address(this), USDT) <= before);
        assert(reserves[USDT].borrowed + reserves[USDT].cash == debt);
        assert(reserves[USDT].debtShares == shares - burned);
    }
}
