// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {RealTokens} from "./helpers/RealTokens.sol";

contract LiquidityStartupTest is RealTokens {


    function setUp() public {
        deployTokens();
    }


    function testFuzz_conversionFeesCannotBlockFirstLiquidity(uint _amount) public {

        _amount = bound(_amount, 500, USER_BALANCE);

        vm.prank(bob);
        pool.propertyToTAG(address(property), _amount);
        uint feeTAG = _amount / 500;

        assertEq(pool.reserveTAG(), feeTAG);
        assertEq(pool.totalLiquidity(), 0);

        vm.startPrank(alice);
        (uint amountUSDT, uint amountTAG, uint shares) = pool.addLiquidity(2000, 2000, 1000);

        assertEq(amountUSDT, 2000);
        assertEq(amountTAG, 2000);
        assertEq(shares, 1000);
        assertEq(pool.totalLiquidity(), 2000);
        assertEq(pool.liquidity(address(0)), 1000);
        assertEq(pool.reserveUSDT(), 2000);
        assertEq(pool.reserveTAG(), 2000 + feeTAG);

        // Il primo depositante possiede metà delle quote: riceve anche metà delle fee.
        (uint receivedUSDT, uint receivedTAG) = pool.removeLiquidity(1000, 1000, 1000 + feeTAG / 2);
        vm.stopPrank();

        assertEq(receivedUSDT, 1000);
        assertEq(receivedTAG, 1000 + feeTAG / 2);
        assertEq(pool.totalLiquidity(), 1000);
        assertEq(tag.balanceOf(address(pool)), pool.reserveTAG());
        assertEq(quote.balanceOf(address(pool)), pool.reserveUSDT());
    }


    function test_redemptionFeesAlsoAllowFirstLiquidity() public {

        vm.startPrank(bob);
        pool.propertyToTAG(address(property), 1000);
        pool.TAGtoProperty(address(property), 500, 499);
        vm.stopPrank();
        assertEq(pool.reserveTAG(), 3);

        vm.prank(alice);
        pool.addLiquidity(2000, 2000, 1000);
        assertEq(pool.reserveTAG(), 2003);
        assertEq(pool.reserveUSDT(), 2000);
        assertEq(pool.totalLiquidity(), 2000);
    }


    function test_donationsRemainOutsideReservesAtStartup() public {

        vm.startPrank(bob);
        pool.propertyToTAG(address(property), 1000);
        assertTrue(tag.transfer(address(pool), 100));
        assertTrue(quote.transfer(address(pool), 200));
        vm.stopPrank();

        vm.startPrank(alice);
        pool.addLiquidity(2000, 2000, 1000);
        pool.removeLiquidity(1000, 1000, 1001);
        vm.stopPrank();

        assertEq(pool.reserveTAG(), 1001);
        assertEq(pool.reserveUSDT(), 1000);
        assertEq(tag.balanceOf(address(pool)), 1101);
        assertEq(quote.balanceOf(address(pool)), 1200);
    }


    function test_failedStartupPreservesFeesAndAllowsRetry() public {

        vm.prank(bob);
        pool.propertyToTAG(address(property), 1000);
        vm.prank(alice);
        tag.approve(address(pool), 0);
        bytes32 state = snapshot(alice);

        vm.prank(alice);
        vm.expectRevert();
        pool.addLiquidity(2000, 2000, 1000);
        assertEq(snapshot(alice), state);
        assertEq(pool.reserveTAG(), 2);
        assertEq(pool.totalLiquidity(), 0);

        vm.startPrank(alice);
        tag.approve(address(pool), 2000);
        pool.addLiquidity(2000, 2000, 1000);
        vm.stopPrank();
        assertEq(pool.reserveTAG(), 2002);
    }


    function test_feesDoNotBypassMinimumOrInflateShares() public {

        vm.prank(bob);
        pool.propertyToTAG(address(property), 1e12);
        bytes32 state = snapshot(alice);

        vm.startPrank(alice);
        vm.expectRevert("Insufficient initial liquidity");
        pool.addLiquidity(1000, 1000, 1);
        vm.expectRevert("Insufficient liquidity minted");
        pool.addLiquidity(2000, 2000, 1001);
        vm.stopPrank();
        assertEq(snapshot(alice), state);
    }
}
