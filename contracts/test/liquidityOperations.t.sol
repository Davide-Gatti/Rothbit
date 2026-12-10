// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {deployPool} from "./helpers/PoolProxy.sol";

import {RealTokens} from "./helpers/RealTokens.sol";
import {LiquidityPool} from "../verification/legacy/liquidityPool.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";


contract LiquidityOperationsTest is RealTokens {

    event LiquidityAdded(address indexed user, uint amountUSDT, uint amountTAG, uint liquidityAmount);
    event LiquidityRemoved(address indexed user, uint amountUSDT, uint amountTAG, uint liquidityAmount);
    event Swapped(address indexed user, bool indexed isUSDT, uint amountIn, uint amountOut);
    event PropertyConvertedToTAG(address indexed user, address indexed property, uint propertyAmount, uint tagAmount, uint feeTAG);
    event TAGConvertedToProperty(address indexed user, address indexed property, uint tagAmount, uint propertyAmount, uint feeTAG);

    function setUp() public { deployTokens(); }


    function test_initialDepositAndEvents() public {
        vm.expectEmit(true, false, false, true, address(pool));
        emit LiquidityAdded(alice, 1e6, 1e12, 1e9 - 1000);
        vm.prank(alice);
        (uint paidQuote, uint paidTAG, uint shares) = pool.addLiquidity(1e6, 1e12, 1e9 - 1000);
        assertEq(paidQuote, 1e6);
        assertEq(paidTAG, 1e12);
        assertEq(shares, 1e9 - 1000);
        assertEq(pool.liquidity(address(0)), 1000);

        vm.expectEmit(true, false, false, true, address(pool));
        emit LiquidityRemoved(alice, 999999, 1e12 - 1e6, shares);
        vm.prank(alice);
        pool.removeLiquidity(shares, 999999, 1e12 - 1e6);
        assertEq(pool.totalLiquidity(), 1000);
        assertEq(pool.liquidity(alice), 0);
        assertEq(pool.reserveUSDT(), 1);
        assertEq(pool.reserveTAG(), 1e6);
    }

    function test_initialThreshold(uint amount) public {
        amount = bound(amount, 1, 1001);
        if (amount <= 1000) vm.expectRevert("Insufficient initial liquidity");
        vm.prank(alice);
        pool.addLiquidity(amount, amount, 1);
        assertEq(pool.totalLiquidity(), amount <= 1000 ? 0 : 1001);
    }

    function test_initialProductOverflow() public {
        vm.expectRevert(abi.encodeWithSignature("Panic(uint256)", 0x11));
        vm.prank(alice);
        pool.addLiquidity(type(uint).max, 2, 1);
        assertEq(pool.totalLiquidity(), 0);
    }

    function test_depositLimitsAndRounding() public {
        vm.prank(alice);
        pool.addLiquidity(10001, 40001, 1);
        uint total = pool.totalLiquidity();
        uint beforeUSDT = quote.balanceOf(bob);
        uint beforeTAG = tag.balanceOf(bob);
        vm.prank(bob);
        (uint usdt, uint paidTAG, uint shares) = pool.addLiquidity(3334, 999999, 1);
        assertLe(usdt, 3334);
        assertLt(paidTAG, 999999);
        assertEq(beforeUSDT - quote.balanceOf(bob), usdt);
        assertEq(beforeTAG - tag.balanceOf(bob), paidTAG);
        assertGe(usdt * total, shares * 10001);
        assertGe(paidTAG * total, shares * 40001);
        assertLt((usdt - 1) * total, shares * 10001);
        assertLt((paidTAG - 1) * total, shares * 40001);
    }

    function test_depositOtherLimitingToken() public {
        initialize();
        vm.prank(bob);
        (uint usdt, uint paidTAG, uint shares) = pool.addLiquidity(9000, 3000, 3000);
        assertEq(usdt, 3000);
        assertEq(paidTAG, 3000);
        assertEq(shares, 3000);
    }

    function test_repeatPartialAndFinalWithdrawal() public {
        initialize();
        vm.startPrank(bob);
        pool.addLiquidity(4000, 4000, 4000);
        pool.addLiquidity(6000, 6000, 6000);
        pool.removeLiquidity(3000, 3000, 3000);
        assertEq(pool.liquidity(bob), 7000);
        pool.removeLiquidity(7000, 7000, 7000);
        vm.stopPrank();
        vm.prank(alice);
        pool.removeLiquidity(1e12 - 1000, 1e12 - 1000, 1e12 - 1000);
        assertEq(pool.totalLiquidity(), 1000);
        assertEq(pool.reserveUSDT(), 1000);
        assertEq(pool.reserveTAG(), 1000);
        vm.prank(bob);
        pool.addLiquidity(2000, 2000, 2000);
        assertEq(pool.totalLiquidity(), 3000);
        assertEq(pool.liquidity(address(0)), 1000);
    }

    function test_invalidInputs() public {
        vm.startPrank(alice);
        vm.expectRevert("Amounts must be > 0");
        pool.addLiquidity(0, 2000, 1);
        vm.expectRevert("Amounts must be > 0");
        pool.addLiquidity(2000, 0, 1);
        vm.expectRevert("Minimum liquidity must be > 0");
        pool.addLiquidity(2000, 2000, 0);
        vm.expectRevert("Insufficient liquidity minted");
        pool.addLiquidity(2000, 2000, 1001);
        pool.addLiquidity(2000, 2000, 1000);
        vm.expectRevert("Liquidity amount must be > 0");
        pool.removeLiquidity(0, 0, 0);
        vm.expectRevert("Insufficient liquidity");
        pool.removeLiquidity(1001, 0, 0);
        vm.expectRevert("Insufficient output amount");
        pool.removeLiquidity(1000, 1001, 0);
        vm.expectRevert("Insufficient output amount");
        pool.removeLiquidity(1000, 0, 1001);
        vm.stopPrank();
        assertEq(pool.liquidity(alice), 1000);
        vm.prank(bob);
        vm.expectRevert("Insufficient liquidity");
        pool.removeLiquidity(1, 0, 0);
    }

    function test_zeroRoundedDepositAndWithdrawal() public {
        vm.startPrank(alice);
        pool.addLiquidity(2, 2e12, 1);
        vm.expectRevert("Amounts must be > 0");
        pool.removeLiquidity(1, 0, 0);
        vm.expectRevert("Insufficient liquidity minted");
        pool.addLiquidity(1, 1, 1);
        vm.stopPrank();
    }

    function test_slippageAfterSwap() public {
        initialize();
        vm.prank(alice);
        pool.swap(1e11, true, 1);
        bytes32 state = snapshot(bob);
        vm.prank(bob);
        vm.expectRevert("Insufficient liquidity minted");
        pool.addLiquidity(1e10, 1e10, 1e10);
        assertEq(snapshot(bob), state);
        vm.prank(alice);
        vm.expectRevert("Insufficient output amount");
        pool.removeLiquidity(1e10, 1e10, 1e10);
    }

    function test_donationsCannotDiluteDepositors(bool beforeInitialization) public {
        if (!beforeInitialization) initialize();
        assertTrue(quote.transfer(address(pool), 1e12));
        assertTrue(tag.transfer(address(pool), 1e12));
        if (beforeInitialization) initialize();
        vm.startPrank(bob);
        pool.addLiquidity(1e12, 1e12, 1e12);
        pool.removeLiquidity(1e12, 1e12, 1e12);
        vm.stopPrank();
        assertEq(quote.balanceOf(bob), USER_BALANCE);
        assertEq(tag.balanceOf(bob), USER_BALANCE);
        assertEq(quote.balanceOf(address(pool)), pool.reserveUSDT() + 1e12);
        assertEq(tag.balanceOf(address(pool)), pool.reserveTAG() + 1e12);
    }


    function test_insufficientAllowanceOrBalance(bool isUSDT, bool allowanceFailure) public {
        IERC20 token = isUSDT ? IERC20(address(quote)) : IERC20(address(tag));
        if (allowanceFailure) {
            vm.prank(alice);
            token.approve(address(pool), 9999);
        } else {
            uint excess = token.balanceOf(alice) - 9999;
            vm.prank(alice);
            assertTrue(token.transfer(carol, excess));
        }
        bytes32 state = snapshot(alice);
        vm.prank(alice);
        vm.expectRevert();
        pool.addLiquidity(10000, 10000, 1);
        assertEq(snapshot(alice), state);
    }


    function test_initializerChecks() public {
        LiquidityPool implementation = new LiquidityPool();
        vm.expectRevert("Token address must not be zero");
        deployPool(implementation, address(0), address(tag), address(this));
        vm.expectRevert("Token address must not be zero");
        deployPool(implementation, address(quote), address(0), address(this));
        vm.expectRevert("Tokens must be different");
        deployPool(implementation, address(tag), address(tag), address(this));
        vm.expectRevert("Tokens must be contracts");
        deployPool(implementation, alice, address(tag), address(this));
        vm.expectRevert("Tokens must be contracts");
        deployPool(implementation, address(quote), bob, address(this));
    }

    /// @notice Nessun profitto da un round trip senza fee intermedie, anche con rapporti diversi.
    function test_roundTripFuzz(uint reserveA, uint reserveB, uint maxA, uint maxB) public {
        reserveA = bound(reserveA, 1001, 1e12);
        reserveB = bound(reserveB, 1001, 1e12);
        vm.prank(alice);
        pool.addLiquidity(reserveA, reserveB, 1);
        maxA = bound(maxA, reserveA, Math.min(reserveA * 10, USER_BALANCE));
        maxB = bound(maxB, reserveB, Math.min(reserveB * 10, USER_BALANCE));
        uint initialTotal = pool.totalLiquidity();
        vm.startPrank(bob);
        (uint paidA, uint paidB, uint shares) = pool.addLiquidity(maxA, maxB, 1);
        (uint gotA, uint gotB) = pool.removeLiquidity(shares, 1, 1);
        vm.stopPrank();
        assertLe(gotA, paidA);
        assertLe(gotB, paidB);
        assertLe(paidA, maxA);
        assertLe(paidB, maxB);
        assertGe(pool.reserveUSDT(), reserveA);
        assertGe(pool.reserveTAG(), reserveB);
        assertEq(pool.totalLiquidity(), initialTotal);
        assertEq(pool.reserveUSDT(), quote.balanceOf(address(pool)));
        assertEq(pool.reserveTAG(), tag.balanceOf(address(pool)));
    }


    function test_finiteAllowanceConsumedExactly() public {
        initialize();
        vm.startPrank(bob);
        quote.approve(address(pool), 3000);
        tag.approve(address(pool), 9000);
        pool.addLiquidity(3000, 9000, 3000);
        vm.stopPrank();
        assertEq(quote.allowance(bob, address(pool)), 0);
        assertEq(tag.allowance(bob, address(pool)), 6000);
        assertEq(pool.liquidity(bob), 3000);
    }

    function test_depositMinimumAfterPropertyFee() public {
        initialize();
        vm.prank(alice);
        pool.propertyToTAG(address(property), 10000);
        bytes32 state = snapshot(bob);
        vm.prank(bob);
        vm.expectRevert("Insufficient liquidity minted");
        pool.addLiquidity(10000, 10000, 10000);
        assertEq(snapshot(bob), state);
    }

    function test_feesAfterAllUsersExitStayWithPool() public {
        initialize();
        vm.startPrank(alice);
        pool.removeLiquidity(1e12 - 1000, 1, 1);
        pool.propertyToTAG(address(property), 10000);
        vm.stopPrank();
        assertEq(pool.totalLiquidity(), 1000);
        assertEq(pool.reserveTAG(), 1020);
        vm.prank(bob);
        pool.addLiquidity(1000, 1020, 1000);
        vm.prank(bob);
        pool.removeLiquidity(1000, 1000, 1020);
        assertEq(pool.reserveTAG(), 1020);
        assertEq(pool.reserveUSDT(), 1000);
    }

    function test_initialMinimumCannotCaptureDonation() public {
        assertTrue(quote.transfer(address(pool), 1e12));
        assertTrue(tag.transfer(address(pool), 1e12));
        vm.prank(alice);
        pool.addLiquidity(1001, 1001, 1);
        vm.startPrank(bob);
        pool.addLiquidity(1e12, 1e12, 1e12);
        pool.removeLiquidity(1e12, 1e12, 1e12);
        vm.stopPrank();
        vm.prank(alice);
        (uint usdt, uint paidTAG) = pool.removeLiquidity(1, 1, 1);
        assertEq(usdt, 1);
        assertEq(paidTAG, 1);
        assertEq(quote.balanceOf(address(pool)), 1e12 + 1000);
        assertEq(tag.balanceOf(address(pool)), 1e12 + 1000);
    }

    function test_liquidityCalculationOverflowReverts() public {
        vm.prank(alice);
        pool.addLiquidity(2, 2e12, 1);
        bytes32 state = snapshot(bob);
        vm.prank(bob);
        vm.expectRevert();
        pool.addLiquidity(type(uint).max, type(uint).max, 1);
        assertEq(snapshot(bob), state);
    }


    function test_swapEvent(bool isUSDT, uint amount, bool otherUser) public {
        initialize();
        amount = bound(amount, 1, 1e12);
        address user = otherUser ? bob : alice;
        uint output = amount * 995 * 1e12 / (1e12 * 1000 + amount * 995);
        vm.expectEmit(true, true, false, true, address(pool));
        emit Swapped(user, isUSDT, amount, output);
        vm.prank(user);
        pool.swap(amount, isUSDT, output);
    }

    /// @notice L'evento riporta TAG lordi e fee, anche sotto la prima unità di commissione.
    function test_propertyToTAGEvent(uint amount, bool initialized, bool otherUser) public {
        if (initialized) initialize();
        revalueProperty(pool, property, 2 * INITIAL_SUPPLY);
        amount = bound(amount, 249, 251);
        uint tagAmount = amount * 2;
        address user = otherUser ? bob : alice;
        if (otherUser) {
            vm.prank(alice);
            assertTrue(property.transfer(bob, 1000));
            vm.prank(bob);
            property.approve(address(pool), 1000);
        }
        uint balance = tag.balanceOf(user);
        vm.expectEmit(true, true, false, true, address(pool));
        emit PropertyConvertedToTAG(user, address(property), amount, tagAmount, tagAmount / 500);
        vm.prank(user);
        pool.propertyToTAG(address(property), amount);
        assertEq(tag.balanceOf(user), balance + tagAmount - tagAmount / 500);
    }

    function test_TAGtoPropertyEvent(uint amount, bool initialized, bool otherUser) public {
        if (initialized) initialize();
        revalueProperty(pool, property, 2 * INITIAL_SUPPLY);
        vm.prank(alice);
        pool.propertyToTAG(address(property), 10000);
        amount = bound(amount, 499, 501);
        address user = otherUser ? bob : alice;
        uint fee = amount / 500;
        uint balance = tag.balanceOf(user);
        uint supply = tag.totalSupply();
        vm.expectEmit(true, true, false, true, address(pool));
        emit TAGConvertedToProperty(user, address(property), amount, (amount - fee) / 2, fee);
        vm.prank(user);
        pool.TAGtoProperty(address(property), amount, (amount - fee) / 2);
        assertEq(tag.balanceOf(user), balance - amount);
        assertEq(tag.totalSupply(), supply - amount + fee);
    }


}
