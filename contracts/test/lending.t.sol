// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ITransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {poolAdmin} from "./helpers/PoolProxy.sol";

import {RealTokens} from "./helpers/RealTokens.sol";
import {LendingPool} from "../src/Lending/LendingPool.sol";
import {TagPriceFeed} from "../src/Lending/TagPriceFeed.sol";
import {LendingStorage} from "../src/Lending/LendingStorage.sol";
import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";

// Nessuno stato aggiuntivo: riutilizza initialize ereditato, senza reinizializzazione.
/// @custom:oz-upgrades-unsafe-allow missing-initializer
contract LendingV2 is LendingPool {
    function version() external pure returns(uint) { return 2; }
}

contract FixedTagPriceFeed {

    uint8 public immutable decimals;
    int256 private immutable price;
    uint private immutable updatedAt;

    constructor(uint8 _decimals, int256 _price, uint _updatedAt) {

        decimals = _decimals;
        price = _price;
        updatedAt = _updatedAt;
    }

    function latestRoundData() external view returns(uint80, int256, uint, uint, uint80) {

        return (1, price, updatedAt, updatedAt, 1);
    }
}


contract LendingTest is RealTokens {
    LendingPool internal lending;
    TagPriceFeed internal feed;

    function setUp() public {
        deployTokens();
        feed = new TagPriceFeed(address(this), "ITA03A / USD", 1e8);
        LendingStorage.RiskConfig memory config = LendingStorage.RiskConfig(5000, 7000, 500, 10000, 200, 8000, 400, 5000);
        lending = LendingPool(address(new TransparentUpgradeableProxy(address(new LendingPool()), address(this), abi.encodeCall(LendingPool.initialize, (address(quote), address(tag), address(this), config, config, address(feed), 48 hours)))));
        vm.startPrank(alice);
        quote.approve(address(lending), type(uint).max);
        tag.approve(address(lending), type(uint).max);
        vm.stopPrank();
        vm.startPrank(bob);
        quote.approve(address(lending), type(uint).max);
        tag.approve(address(lending), type(uint).max);
        vm.stopPrank();
    }

    function open(bool reverse) internal {

        open(reverse, 400e6);
    }


    function open(bool reverse, uint amount) internal {

        vm.prank(alice);
        lending.lend(reverse ? address(tag) : address(quote), 1000e6);
        vm.startPrank(bob);
        lending.lend(reverse ? address(quote) : address(tag), 1000e6);
        lending.borrow(reverse ? address(tag) : address(quote), amount);
        vm.stopPrank();
    }


    function testFuzzBorrowAndRepayBothAssets(bool tagDebt, uint96 loanInput, uint96 repaymentInput) public {

        uint funding = 1000e6;
        uint amount = bound(uint(loanInput), 2, funding / 2);
        uint repayment = bound(uint(repaymentInput), 1, amount - 1);
        address asset = tagDebt ? address(tag) : address(quote);
        address collateral = tagDebt ? address(quote) : address(tag);
        uint initialAsset = IERC20(asset).balanceOf(bob);
        uint initialCollateral = IERC20(collateral).balanceOf(bob);

        open(tagDebt, amount);
        (uint capacity, uint debt, uint health) = lending.accountData(bob);
        assertEq(capacity, funding / 2);
        assertEq(debt, amount);
        assertGe(health, 1e18);
        assertEq(lending.getReserve(asset).cash, funding - amount);

        vm.startPrank(bob);
        lending.repay(asset, repayment);
        assertEq(lending.debtBalance(bob, asset), amount - repayment);
        assertEq(lending.getReserve(asset).cash, funding - amount + repayment);
        lending.repay(asset, type(uint).max);
        lending.withdraw(collateral, type(uint).max);
        vm.stopPrank();

        assertEq(IERC20(asset).balanceOf(bob), initialAsset);
        assertEq(IERC20(collateral).balanceOf(bob), initialCollateral);
        LendingStorage.Reserve memory reserve = lending.getReserve(asset);
        assertEq(reserve.cash, funding);
        assertEq(reserve.lent, funding);
        assertEq(reserve.borrowed, 0);
        assertEq(reserve.debtShares, 0);
        assertEq(lending.userDebtShares(bob, asset), 0);
        assertEq(lending.getReserve(collateral).lendShares, 0);
    }

    function testBorrowBothDirections() public {
        open(false);
        assertEq(lending.debtBalance(bob, address(quote)), 400e6);
        vm.prank(alice);
        lending.borrow(address(tag), 100e6);
        assertEq(lending.debtBalance(alice, address(tag)), 100e6);
    }

    function testInterestRepaymentWithdrawal() public {
        open(true);
        vm.warp(block.timestamp + 365 days);
        uint debt = lending.debtBalance(bob, address(tag));
        assertGt(debt, 400e6);
        assertEq(lending.depositBalance(alice, address(tag)), 1000e6 + debt - 400e6);
        vm.prank(bob);
        lending.repay(address(tag), type(uint).max);
        assertEq(lending.debtBalance(bob, address(tag)), 0);
        vm.prank(alice);
        lending.withdraw(address(tag), type(uint).max);
        assertEq(lending.depositBalance(alice, address(tag)), 0);
    }

    function testCollateralLimits() public {
        open(false);
        vm.startPrank(bob);
        vm.expectRevert(bytes("Insufficient collateral"));
        lending.borrow(address(quote), 101e6);
        vm.expectRevert(bytes("Insufficient collateral"));
        lending.withdraw(address(tag), 300e6);
        vm.stopPrank();
    }

    function testFeeHistoryWithRedepositAndRepayment() public {

        uint start = vm.getBlockTimestamp();
        open(true);
        vm.prank(bob);
        tag.transfer(carol, 400e6);
        vm.startPrank(carol);
        tag.approve(address(lending), 400e6);
        lending.lend(address(tag), 400e6);
        vm.stopPrank();
        vm.warp(start + 1 days);
        vm.prank(bob);
        lending.repay(address(tag), 200e6);
        vm.warp(start + 2 days);
        vm.prank(alice);
        lending.withdraw(address(tag), 100e6);
        vm.warp(start + 3 days);

        (uint first,) = lending.feeBalanceAt(alice, start);
        assertEq(first, uint(1000e6) * 1000 / 1400);
        for (uint day; day < 3; day++) {

            uint from = start + day * 1 days;
            uint cash = day == 0 ? 1000e6 : day == 1 ? 1200e6 : 1100e6;
            (uint a, uint nextA) = lending.feeBalanceAt(alice, from);
            (uint b, uint nextB) = lending.feeBalanceAt(carol, from);
            assertEq(nextA, day == 2 ? type(uint).max : from + 1 days);
            assertEq(nextB, nextA);
            assertLe(a + b, cash);
            assertApproxEqAbs(a + b, cash, 2);
        }
    }


    function testLiquidationTransfersShares() public {
        open(false);
        vm.warp(block.timestamp + 365 days);
        feed.setPrice(0.5e8);
        (,, uint health) = lending.accountData(bob);
        assertLt(health, 1e18);
        vm.prank(alice);
        lending.liquidate(bob, address(quote), address(tag), 100e6, 1);
        assertEq(lending.depositBalance(alice, address(tag)), 210e6);
        uint at = vm.getBlockTimestamp();
        vm.warp(at + 1 days);
        (uint before, uint change) = lending.feeBalanceAt(alice, at - 1 days);
        (uint received,) = lending.feeBalanceAt(alice, at);
        (uint remaining,) = lending.feeBalanceAt(bob, at);
        assertEq(before, 0);
        assertEq(change, at);
        assertEq(received, 210e6);
        assertEq(remaining, 790e6);
        assertLt(lending.debtBalance(bob, address(quote)), 400e6);
    }

    function testDonationDoesNotMintClaims() public {
        open(false);
        vm.prank(alice);
        quote.transfer(address(lending), 100e6);
        assertEq(lending.depositBalance(alice, address(quote)), 1000e6);
        assertEq(lending.getReserve(address(quote)).cash, 600e6);
    }

    function testFuzzRoundTrip(uint96 input) public {
        uint amount = bound(uint(input), 1, 1000000e6);
        vm.startPrank(alice);
        lending.lend(address(quote), amount);
        lending.withdraw(address(quote), type(uint).max);
        vm.stopPrank();
        assertEq(lending.getReserve(address(quote)).cash, 0);
        assertEq(lending.getReserve(address(quote)).lent, 0);
    }
    function testDeficitAndCover() public {
        open(false);
        vm.warp(block.timestamp + 10 * 365 days);
        feed.setPrice(0.5e8);
        vm.prank(alice);
        lending.liquidate(bob, address(quote), address(tag), type(uint).max, 1);
        uint deficit = lending.getReserve(address(quote)).deficit;
        assertGt(deficit, 0);
        assertEq(lending.debtBalance(bob, address(quote)), 0);
        vm.startPrank(alice);
        vm.expectRevert(bytes("Invalid supply"));
        lending.lend(address(quote), 1e6);
        lending.coverDeficit(address(quote), type(uint).max);
        vm.stopPrank();
        assertEq(lending.getReserve(address(quote)).deficit, 0);
        assertEq(lending.getReserve(address(quote)).borrowed, 0);
        assertEq(lending.getReserve(address(quote)).cash, lending.getReserve(address(quote)).lent);
    }

    function testHealthyLiquidationReverts() public {
        open(false);
        vm.prank(alice);
        vm.expectRevert(bytes("Healthy position"));
        lending.liquidate(bob, address(quote), address(tag), 100e6, 1);
    }

    function testImplementationAndProxyCannotReinitialize() public {
        LendingStorage.RiskConfig memory config = LendingStorage.RiskConfig(5000, 7000, 500, 10000, 200, 8000, 400, 5000);
        LendingPool implementation = new LendingPool();
        vm.expectRevert();
        implementation.initialize(address(quote), address(tag), address(this), config, config, address(feed), 48 hours);
        vm.expectRevert();
        lending.initialize(address(quote), address(tag), address(this), config, config, address(feed), 48 hours);
    }

    function testFuzzAccounting(uint96 input) public {
        open(false);
        uint amount = bound(uint(input), 1, 400e6);
        vm.prank(bob);
        lending.repay(address(quote), amount);
        LendingStorage.Reserve memory reserve = lending.getReserve(address(quote));
        assertEq(reserve.lent, reserve.cash + reserve.borrowed + reserve.deficit);
    }

    function testUpgradePreservesPositions() public {
        open(false);
        uint shares = lending.userLendShares(bob, address(tag));
        poolAdmin(address(lending)).upgradeAndCall(ITransparentUpgradeableProxy(address(lending)), address(new LendingV2()), "");
        assertEq(LendingV2(address(lending)).version(), 2);
        assertEq(lending.userLendShares(bob, address(tag)), shares);
        assertEq(lending.debtBalance(bob, address(quote)), 400e6);
        assertEq(lending.TAG(), address(tag));
        assertEq(lending.tagPriceFeed(), address(feed));
        assertEq(lending.tagPriceMaxAge(), 48 hours);
    }

    function testTransferFailureRollsBack() public {
        vm.mockCall(address(quote), abi.encodeWithSignature("transferFrom(address,address,uint256)", alice, address(lending), 100e6), abi.encode(false));
        vm.prank(alice);
        vm.expectRevert();
        lending.lend(address(quote), 100e6);
        assertEq(lending.getReserve(address(quote)).cash, 0);
        assertEq(lending.userLendShares(alice, address(quote)), 0);
    }

    function testLiquidationWithBorrowedCollateral() public {
        open(false);
        vm.prank(alice);
        lending.borrow(address(tag), 500e6);
        vm.warp(block.timestamp + 365 days);
        feed.setPrice(0.5e8);
        vm.prank(alice);
        lending.liquidate(bob, address(quote), address(tag), 350e6, 1);
        assertGt(lending.depositBalance(alice, address(tag)), 500e6);
    }




    function testBackingRevaluationDoesNotChangeHealth() public {

        vm.warp(block.timestamp + 365 days);
        feed.setPrice(1e8);
        open(false);
        (,, uint previousHealth) = lending.accountData(bob);

        pool.updatePropertyValue(address(backing), backing.getValue() / 2);
        (,, uint health) = lending.accountData(bob);

        assertEq(health, previousHealth);
    }


    function testLiquidationWithTAGDebt() public {

        open(true);
        feed.setPrice(2e8);

        vm.prank(alice);
        lending.liquidate(bob, address(tag), address(quote), 100e6, 210e6);

        assertEq(lending.depositBalance(alice, address(quote)), 210e6);
        assertEq(lending.debtBalance(bob, address(tag)), 300e6);
    }


    function testManualFeedRoundsAndPublisher() public {

        TagPriceFeed ownedByAlice = new TagPriceFeed(alice, "ITA03A / USD", 1e8);
        uint firstUpdate = block.timestamp;
        assertEq(ownedByAlice.decimals(), 8);
        assertEq(ownedByAlice.description(), "ITA03A / USD");
        assertEq(ownedByAlice.version(), 1);

        vm.expectRevert();
        ownedByAlice.setPrice(2e8);
        vm.expectRevert(bytes("No data present"));
        ownedByAlice.getRoundData(2);

        vm.warp(firstUpdate + 1);
        vm.startPrank(alice);
        vm.expectRevert(bytes("Invalid TAG price"));
        ownedByAlice.setPrice(0);
        ownedByAlice.setPrice(0.82e8);
        vm.stopPrank();

        (uint80 roundId, int256 price, uint startedAt, uint updatedAt, uint80 answerRound) = ownedByAlice.latestRoundData();
        assertEq(roundId, 2);
        assertEq(price, 0.82e8);
        assertEq(startedAt, block.timestamp);
        assertEq(updatedAt, block.timestamp);
        assertEq(answerRound, roundId);

        (, price,, updatedAt,) = ownedByAlice.getRoundData(1);
        assertEq(price, 1e8);
        assertEq(updatedAt, firstUpdate);
    }


    function testStalePriceBlocksValuationUntilRefreshed() public {

        open(false);
        vm.warp(block.timestamp + 48 hours);
        lending.accountData(bob);

        vm.warp(block.timestamp + 1);
        vm.expectRevert(bytes("Stale TAG price"));
        lending.accountData(bob);
        vm.expectRevert(bytes("Stale TAG price"));
        vm.prank(alice);
        lending.liquidate(bob, address(quote), address(tag), 100e6, 1);

        vm.startPrank(bob);
        vm.expectRevert(bytes("Stale TAG price"));
        lending.withdraw(address(tag), 1e6);
        vm.expectRevert(bytes("Stale TAG price"));
        lending.borrow(address(quote), 1e6);
        lending.lend(address(tag), 1e6);
        lending.repay(address(quote), type(uint).max);
        lending.withdraw(address(tag), type(uint).max);
        lending.lend(address(tag), 1e6);
        vm.stopPrank();

        feed.setPrice(1e8);
        lending.accountData(alice);
        vm.prank(alice);
        lending.borrow(address(tag), 1e6);
    }


    function testFeedReplacementAndValidation() public {

        open(false);
        feed.setPrice(0.82e8);
        (uint oldCapacity, uint oldDebt, uint oldHealth) = lending.accountData(bob);
        FixedTagPriceFeed replacement = new FixedTagPriceFeed(18, 0.82e18, block.timestamp);

        vm.prank(alice);
        vm.expectRevert();
        lending.setTagPriceFeed(address(replacement), 1 days);

        vm.expectRevert(bytes("Invalid TAG price feed"));
        lending.setTagPriceFeed(address(0), 1 days);

        FixedTagPriceFeed future = new FixedTagPriceFeed(8, 1e8, block.timestamp + 1);
        vm.expectRevert(bytes("Invalid TAG price"));
        lending.setTagPriceFeed(address(future), 1 days);

        FixedTagPriceFeed negative = new FixedTagPriceFeed(8, -1, block.timestamp);
        vm.expectRevert(bytes("Invalid TAG price"));
        lending.setTagPriceFeed(address(negative), 1 days);

        lending.setTagPriceFeed(address(replacement), 1 days);
        (uint capacity, uint debt, uint health) = lending.accountData(bob);

        assertEq(capacity, oldCapacity);
        assertEq(debt, oldDebt);
        assertEq(health, oldHealth);
        assertEq(lending.tagPriceMaxAge(), 1 days);
    }
}
