// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ITransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {poolAdmin} from "./helpers/PoolProxy.sol";

import {RealTokens} from "./helpers/RealTokens.sol";
import {LendingPool} from "../src/Lending/LendingPool.sol";
import {LendingStorage} from "../src/Lending/LendingStorage.sol";
import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";

// Nessuno stato aggiuntivo: riutilizza initialize ereditato, senza reinizializzazione.
/// @custom:oz-upgrades-unsafe-allow missing-initializer
contract LendingV2 is LendingPool {
    function version() external pure returns(uint) { return 2; }
}

contract LendingTest is RealTokens {
    LendingPool internal lending;

    function setUp() public {
        deployTokens();
        LendingStorage.RiskConfig memory config = LendingStorage.RiskConfig(5000, 7000, 500, 10000, 200, 8000, 400, 5000);
        lending = LendingPool(address(new TransparentUpgradeableProxy(address(new LendingPool()), address(this), abi.encodeCall(LendingPool.initialize, (address(quote), address(tag), address(this), config, config)))));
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
        vm.prank(alice);
        lending.lend(reverse ? address(tag) : address(quote), 1000e6);
        vm.startPrank(bob);
        lending.lend(reverse ? address(quote) : address(tag), 1000e6);
        lending.borrow(reverse ? address(tag) : address(quote), 400e6);
        vm.stopPrank();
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

    function testLiquidationTransfersShares() public {
        open(false);
        vm.warp(block.timestamp + 365 days);
        pool.updatePropertyValue(address(backing), backing.getValue() / 2);
        (,, uint health) = lending.accountData(bob);
        assertLt(health, 1e18);
        vm.prank(alice);
        lending.liquidate(bob, address(quote), address(tag), 100e6, 1);
        assertGt(lending.depositBalance(alice, address(tag)), 200e6);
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
        pool.updatePropertyValue(address(backing), backing.getValue() / 2);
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
        implementation.initialize(address(quote), address(tag), address(this), config, config);
        vm.expectRevert();
        lending.initialize(address(quote), address(tag), address(this), config, config);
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
        pool.updatePropertyValue(address(backing), backing.getValue() / 2);
        vm.prank(alice);
        lending.liquidate(bob, address(quote), address(tag), 350e6, 1);
        assertGt(lending.depositBalance(alice, address(tag)), 500e6);
    }

}
