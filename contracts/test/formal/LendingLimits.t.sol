// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {TransparentUpgradeableProxy, ITransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {LendingPool} from "../../src/Lending/LendingPool.sol";
import {LendingStorage} from "../../src/Lending/LendingStorage.sol";
import {LendingFormalFixture, LendingFormalToken, LendingFormalPrice} from "./Lending.t.sol";
import {poolAdmin} from "../helpers/PoolProxy.sol";


contract LendingLimitsFormal is LendingFormalFixture {

    function position(LendingFormalToken token) internal view returns(bytes32) {

        address asset = address(token);
        return keccak256(abi.encode(
            pool.getReserve(asset), pool.userLendShares(address(pool), asset),
            pool.userLendShares(LENDER, asset), pool.userLendShares(BORROWER, asset),
            pool.userDebtShares(LENDER, asset), pool.userDebtShares(BORROWER, asset),
            token.balanceOf(address(pool)), token.balanceOf(LENDER), token.balanceOf(BORROWER),
            token.allowance(LENDER, address(pool)), token.allowance(BORROWER, address(pool))
        ));
    }


    function state() internal view returns(bytes32) {

        return keccak256(abi.encode(position(tag), position(usdt), pool.tagPriceFeed(), pool.tagPriceMaxAge()));
    }


    function test_oneUnitCannotBuyOrRepayFractionalShares(bool tagDebt) public {

        (address asset,) = open(tagDebt, DEBT);
        vm.warp(1 + 365 days);
        bytes32 before = state();
        vm.startPrank(BORROWER);
        vm.expectRevert("Supply too small");
        pool.lend(asset, 1);
        vm.expectRevert("Repayment too small");
        pool.repay(asset, 1);
        vm.stopPrank();
        assert(state() == before);
    }


    function test_partialWithdrawalCannotBurnLastShare(bool tagDebt) public {

        (address asset,) = open(tagDebt, DEBT);
        // Interesse semplice del 4% sul 40% della riserva. Dopo 63 anni una quota vale 2,008.
        vm.warp(1 + 63 * 365 days);
        LendingFormalToken token = LendingFormalToken(asset);
        vm.prank(LENDER);
        token.transfer(SECOND_LENDER, 3);
        vm.startPrank(SECOND_LENDER);
        token.approve(address(pool), 3);
        pool.lend(asset, 3);
        assert(pool.userLendShares(SECOND_LENDER, asset) == 1);
        assert(pool.depositBalance(SECOND_LENDER, asset) == 2);
        vm.expectRevert("Withdraw full balance");
        pool.withdraw(asset, 1);
        assert(pool.userLendShares(SECOND_LENDER, asset) == 1);
        pool.withdraw(asset, type(uint).max);
        vm.stopPrank();
        assert(token.balanceOf(SECOND_LENDER) == 2);
        assert(pool.userLendShares(SECOND_LENDER, asset) == 0);
        checkReserve(asset);
    }


    function test_liquidationAtHealthBoundary() public {

        (address asset, address collateral) = open(false, 350e6);
        feed.setPrice(0.5e8);
        (,, uint health) = pool.accountData(BORROWER);
        assert(health == 1e18);
        bytes32 before = state();
        vm.prank(LENDER);
        vm.expectRevert("Healthy position");
        pool.liquidate(BORROWER, asset, collateral, DEBT, 0);
        assert(state() == before);

        feed.setPrice(0.5e8 - 1);
        vm.prank(LENDER);
        pool.liquidate(BORROWER, asset, collateral, DEBT, 1);
        assert(pool.debtBalance(BORROWER, asset) == 175e6);
        checkReserve(asset);
        checkReserve(collateral);
    }


    function test_unpayableLiquidationsLeaveBothReservesIntact(bool tagDebt) public {

        (address asset, address collateral) = open(tagDebt, DEBT);
        vm.warp(1 + 365 days);
        feed.setPrice(tagDebt ? int(2e8) : int(0.5e8));
        bytes32 before = state();
        vm.startPrank(LENDER);
        vm.expectRevert("Invalid repayment");
        pool.liquidate(BORROWER, asset, collateral, 0, 0);
        vm.expectRevert("Invalid repayment");
        pool.liquidate(BORROWER, collateral, asset, DEBT, 0);
        vm.expectRevert("Repayment too small");
        pool.liquidate(BORROWER, asset, collateral, 1, 0);
        vm.expectRevert("Repayment too small");
        pool.liquidate(BORROWER, asset, asset, DEBT, 0);
        vm.stopPrank();
        assert(state() == before);
    }


    function test_twoDebtsShareOneBorrowLimit(uint32 amount) public {

        vm.assume(amount > 0 && amount <= 100e6);
        (address asset, address collateral) = open(false, DEBT);
        vm.startPrank(BORROWER);
        pool.borrow(collateral, amount);
        (uint capacity, uint debt,) = pool.accountData(BORROWER);
        assert(capacity == FUNDING / 2 && debt == DEBT + amount);
        bytes32 before = state();
        vm.expectRevert("Insufficient collateral");
        pool.borrow(asset, capacity - debt + 1);
        assert(state() == before);
        pool.repay(collateral, type(uint).max);
        vm.stopPrank();
        assert(pool.debtBalance(BORROWER, asset) == DEBT);
        assert(pool.debtBalance(BORROWER, collateral) == 0);
        checkReserve(asset);
        checkReserve(collateral);
    }


    function test_liquidationWithDebtAndCollateralInSameReserve() public {

        (address asset, address collateral) = open(false, DEBT);
        vm.prank(BORROWER);
        pool.borrow(collateral, 100e6);
        feed.setPrice(0.5e8);

        // Il pagamento di 50 TAG vale 25 USD. Con il bonus spettano 52,5 TAG.
        vm.prank(LENDER);
        pool.liquidate(BORROWER, collateral, collateral, type(uint).max, 52.5e6);
        assert(pool.debtBalance(BORROWER, asset) == DEBT);
        assert(pool.debtBalance(BORROWER, collateral) == 50e6);
        assert(pool.depositBalance(LENDER, collateral) == 52.5e6);
        assert(pool.depositBalance(BORROWER, collateral) == FUNDING - 52.5e6);
        assert(pool.getReserve(collateral).cash == FUNDING - 50e6);
        checkReserve(asset);
        checkReserve(collateral);
    }


    function test_callbackRollsBackBorrowRepayLiquidationAndCoverage(uint8 operation) public {

        vm.assume(operation < 4);
        (address asset, address collateral) = open(false, DEBT);
        if (operation == 2) feed.setPrice(0.5e8);
        if (operation == 3) {

            feed.setPrice(0.1e8);
            vm.prank(LENDER);
            pool.liquidate(BORROWER, asset, collateral, type(uint).max, FUNDING);
            assert(pool.getReserve(asset).deficit > 0);
        }

        usdt.setCallback(address(pool), abi.encodeCall(LendingPool.repay, (asset, 1)));
        bytes32 before = state();
        vm.prank(operation < 2 ? BORROWER : LENDER);
        vm.expectRevert(abi.encodeWithSignature("ReentrancyGuardReentrantCall()"));
        if (operation == 0) pool.borrow(asset, 1);
        if (operation == 1) pool.repay(asset, 1);
        if (operation == 2) pool.liquidate(BORROWER, asset, collateral, DEBT, 1);
        if (operation == 3) pool.coverDeficit(asset, 1);
        assert(state() == before);
        checkReserve(asset);
        checkReserve(collateral);
    }


    function test_inexactCoverageRestoresDeficitAndAllowance(bool tagDebt) public {

        (address asset, address collateral) = open(tagDebt, DEBT);
        feed.setPrice(tagDebt ? int(10e8) : int(0.1e8));
        LendingFormalToken token = LendingFormalToken(asset);
        vm.startPrank(LENDER);
        pool.liquidate(BORROWER, asset, collateral, type(uint).max, FUNDING);
        uint loss = pool.getReserve(asset).deficit;
        assert(loss > 0);
        token.approve(address(pool), loss);
        token.setInexact(true);
        bytes32 before = state();
        vm.expectRevert("Invalid transfer amount");
        pool.coverDeficit(asset, type(uint).max);
        assert(state() == before);
        token.setInexact(false);
        pool.coverDeficit(asset, type(uint).max);
        vm.stopPrank();
        assert(token.allowance(LENDER, address(pool)) == 0);
        assert(pool.getReserve(asset).deficit == 0 && pool.depositBalance(LENDER, asset) == FUNDING);
        checkReserve(asset);
        checkReserve(collateral);
    }


    function test_zeroValueSharesMayExitAfterTotalLoss() public {

        vm.prank(LENDER);
        pool.lend(address(usdt), DEBT);
        vm.startPrank(BORROWER);
        pool.lend(address(tag), FUNDING);
        pool.borrow(address(usdt), DEBT);
        vm.stopPrank();
        pool.setTagPriceFeed(address(new LendingFormalPrice(1, 1, 1, 18)), MAX_AGE);
        pool.closeInsolventPosition(BORROWER);

        address asset = address(usdt);
        assert(pool.getReserve(asset).deficit == DEBT && pool.depositBalance(LENDER, asset) == 0);
        uint wallet = usdt.balanceOf(LENDER);
        vm.prank(SECOND_LENDER);
        vm.expectRevert("Invalid withdrawal");
        pool.withdraw(asset, type(uint).max);
        vm.startPrank(LENDER);
        vm.expectRevert("Invalid withdrawal");
        pool.withdraw(asset, 0);
        pool.withdraw(asset, type(uint).max);
        assert(usdt.balanceOf(LENDER) == wallet && pool.userLendShares(LENDER, asset) == 0);
        assert(pool.getReserve(asset).deficit == 0 && pool.getReserve(asset).lent == 0);
        pool.lend(asset, 1);
        vm.stopPrank();
        assert(pool.depositBalance(LENDER, asset) == 1);
        checkReserve(asset);
    }


    function test_stalePricePreventsWriteOffUntilRefresh() public {

        (address asset,) = open(false, DEBT);
        vm.warp(2 + MAX_AGE);
        bytes32 before = state();
        vm.expectRevert("Stale TAG price");
        pool.closeInsolventPosition(BORROWER);
        assert(state() == before);
        feed.setPrice(1e8);
        vm.expectRevert("Position solvent");
        pool.closeInsolventPosition(BORROWER);
        assert(pool.getReserve(asset).deficit == 0);
    }


    function test_rejectedFeedKeepsLastValidConfiguration() public {

        open(false, DEBT);
        bytes32 before = state();
        vm.expectRevert("Invalid TAG price feed");
        pool.setTagPriceFeed(address(0), MAX_AGE);
        vm.expectRevert("Invalid TAG price feed");
        pool.setTagPriceFeed(address(feed), 0);
        assert(state() == before);
        (uint capacity, uint debt,) = pool.accountData(BORROWER);
        assert(capacity == FUNDING / 2 && debt == DEBT);
    }


    function test_sameCodeUpgradePreservesAccrualAndRepayment(bool tagDebt) public {

        (address asset, address collateral) = open(tagDebt, DEBT);
        vm.warp(2);
        vm.prank(LENDER);
        pool.lend(collateral, 1);
        bytes32 before = state();
        poolAdmin(address(pool)).upgradeAndCall(ITransparentUpgradeableProxy(address(pool)), address(new LendingPool()), "");
        assert(state() == before && pool.owner() == address(this));

        vm.warp(3);
        assert(pool.debtBalance(BORROWER, asset) == DEBT + 1);
        vm.startPrank(BORROWER);
        pool.repay(asset, type(uint).max);
        pool.withdraw(collateral, type(uint).max);
        vm.stopPrank();
        assert(pool.depositBalance(LENDER, asset) == FUNDING + 1);
        assert(pool.depositBalance(LENDER, collateral) == 1);
        checkReserve(asset);
        checkReserve(collateral);
    }
}


// Replica solo le letture del TAG necessarie all'inizializzazione.
contract LendingCategoryToken {

    address public pool;
    string private category;

    constructor(string memory code) { category = code; }
    function decimals() external pure returns(uint8) { return 6; }
    function getTAG() external view returns(string memory) { return category; }
    function setPool(address backing) external { pool = backing; }
}


contract LendingCategoryFormal is LendingFormalFixture {

    function test_emptyOrDifferentCategoryRejected(bool empty) public {

        LendingCategoryToken token = new LendingCategoryToken(empty ? "" : "ita03a");
        LendingFormalToken backing = new LendingFormalToken(address(token), LENDER, BORROWER);
        token.setPool(address(backing));
        LendingPool implementation = new LendingPool();
        LendingStorage.RiskConfig memory risk = LendingStorage.RiskConfig(5000, 7000, 500, 5000, 200, 8000, 400, 5000);

        vm.expectRevert("Category mismatch");
        new TransparentUpgradeableProxy(
            address(implementation), address(this),
            abi.encodeCall(LendingPool.initialize, (address(usdt), address(token), address(this), risk, risk, address(feed), MAX_AGE))
        );
    }
}
