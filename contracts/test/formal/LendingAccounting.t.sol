// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {LendingAccounting} from "../../src/Lending/LendingAccounting.sol";


// Gli stati iniziali sono espliciti. Le proprietà riguardano il calcolo ereditato,
// oltre alle sequenze pubbliche esercitate in Lending.t.sol.
contract LendingAccountingFormal is Test, LendingAccounting {

    address internal constant ASSET = address(0x100);
    address internal constant USER = address(0x200);


    function setUp() public {

        vm.warp(1);
        USDT = ASSET;
        risk[ASSET] = RiskConfig(5000, 7000, 500, 5000, 200, 8000, 400, 5000);
    }


    function test_repaymentQuoteStaysWithinMaximum(uint16 maximum, uint16 shares) public {

        vm.assume(shares > 0 && shares <= 10_000);
        reserves[ASSET] = Reserve(0, 20_000, 20_000, 10_000, 10_000, 0, 1);
        userDebtShares[USER][ASSET] = shares;
        (uint burned, uint paid) = debtRepayment(USER, ASSET, maximum);

        uint expectedShares = maximum / 2;
        if (expectedShares > shares) expectedShares = shares;
        assert(burned == expectedShares);
        assert(paid == 2 * burned && paid <= maximum && burned <= shares);
        assert((burned == shares) == (maximum >= 2 * uint(shares)));
    }


    function test_rateIsMonotonicAcrossUtilizationKink(uint16 first, uint16 second) public {

        vm.assume(first <= second && second <= 10_000);
        reserves[ASSET] = Reserve(10_000 - first, 10_000, first, 10_000, first, 0, 1);
        uint firstRate = borrowRate(ASSET);
        reserves[ASSET].cash = 10_000 - second;
        reserves[ASSET].borrowed = second;
        uint secondRate = borrowRate(ASSET);

        assert(firstRate >= 200 && firstRate <= secondRate && secondRate <= 5600);
        if (first == 8000) assert(firstRate == 600);
        if (second == 10_000) assert(secondRate == 5600);
    }


    function test_interestCreditsLendersAndPreservesAccounting(uint64 borrowed, uint32 elapsed) public {

        vm.assume(elapsed <= 365 days);
        uint principal = borrowed;
        reserves[ASSET] = Reserve(principal, 2 * principal, principal, principal, principal, 0, 1);
        vm.warp(1 + uint(elapsed));
        Reserve memory projected = getReserve(ASSET);

        uint interest = principal * 450 * elapsed / (10_000 * 365 days);
        assert(projected.borrowed == principal + interest);
        assert(projected.cash == principal && projected.deficit == 0);
        assert(projected.lent == projected.cash + projected.borrowed);
        assert(projected.debtShares == principal && projected.lendShares == principal);
    }
}
