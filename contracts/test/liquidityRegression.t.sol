// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {deployPool} from "./helpers/PoolProxy.sol";

import {RealTokens} from "./helpers/RealTokens.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG as TAGToken} from "../src/Tokens/TAG.sol";
import {LiquidityPool} from "../verification/legacy/liquidityPool.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {Vm} from "forge-std/Vm.sol";


/// @notice Regressioni recuperate dalla suite precedente, con soli contratti di produzione.
contract LiquidityRegressionTest is RealTokens {

    function setUp() public { deployTokens(); }


    function deposit(uint amount) internal {
        vm.prank(alice);
        pool.propertyToTAG(address(property), amount);
    }


    function smallLiquidity() internal {
        vm.prank(alice);
        pool.addLiquidity(1000, 2000, 1);
    }


    function test_swapUSDTtoTAG() public {
        smallLiquidity();
        vm.prank(bob);
        pool.swap(100, true, 180);
        assertEq(pool.reserveUSDT(), 1100);
        assertEq(pool.reserveTAG(), 1820);
        assertEq(quote.balanceOf(bob), USER_BALANCE - 100);
        assertEq(tag.balanceOf(bob), USER_BALANCE + 180);
    }


    function test_swapTAGtoUSDT() public {
        smallLiquidity();
        vm.prank(bob);
        pool.swap(200, false, 90);
        assertEq(pool.reserveUSDT(), 910);
        assertEq(pool.reserveTAG(), 2200);
        assertEq(quote.balanceOf(bob), USER_BALANCE + 90);
        assertEq(tag.balanceOf(bob), USER_BALANCE - 200);
    }


    function test_swapLargeAmount(bool isQuote) public {
        smallLiquidity();
        uint output = isQuote ? 1999 : 999;
        vm.prank(bob);
        pool.swap(USER_BALANCE, isQuote, output);
        assertEq(isQuote ? pool.reserveTAG() : pool.reserveUSDT(), 1);
        assertEq(isQuote ? tag.balanceOf(bob) : quote.balanceOf(bob), USER_BALANCE + output);
        assertEq(pool.reserveUSDT(), quote.balanceOf(address(pool)));
        assertEq(pool.reserveTAG(), tag.balanceOf(address(pool)));
    }


    function test_swapRepeated() public {
        smallLiquidity();
        vm.startPrank(bob);
        pool.swap(50, true, 94);
        pool.swap(50, true, 86);
        vm.stopPrank();
        assertEq(pool.reserveUSDT(), 1100);
        assertEq(pool.reserveTAG(), 1820);
        assertEq(tag.balanceOf(bob), USER_BALANCE + 180);
        assertEq(quote.balanceOf(bob), USER_BALANCE - 100);
    }


    function test_swapDifferentUsers(bool isQuote) public {
        smallLiquidity();
        uint aliceQuote = quote.balanceOf(alice);
        uint aliceTAG = tag.balanceOf(alice);
        uint carolQuote = quote.balanceOf(carol);
        uint carolTAG = tag.balanceOf(carol);
        vm.prank(bob);
        pool.swap(isQuote ? 100 : 200, isQuote, isQuote ? 180 : 90);
        assertEq(quote.balanceOf(alice), aliceQuote);
        assertEq(tag.balanceOf(alice), aliceTAG);
        assertEq(quote.balanceOf(carol), carolQuote);
        assertEq(tag.balanceOf(carol), carolTAG);
    }


    function test_propertyToTAG() public {
        deposit(100);
        assertEq(property.balanceOf(alice), USER_BALANCE - 100);
        assertEq(property.balanceOf(address(pool)), 100);
        assertEq(property.totalSupply(), INITIAL_SUPPLY);
        assertEq(property.getValue(), INITIAL_SUPPLY);
        assertEq(tag.balanceOf(alice), USER_BALANCE + 100);
        assertEq(tag.totalSupply(), INITIAL_SUPPLY + 100);
        assertEq(tag.getValue(), INITIAL_SUPPLY + 100);
        assertEq(pool.depositedProperties(address(property)), 100);
        assertEq(pool.reserveTAG(), 0);
    }


    function test_TAGtoProperty() public {
        deposit(100);
        vm.prank(bob);
        pool.TAGtoProperty(address(property), 100, 100);
        assertEq(pool.depositedProperties(address(property)), 0);
        assertEq(property.balanceOf(address(pool)), 0);
        assertEq(property.balanceOf(bob), USER_BALANCE + 100);
        assertEq(tag.balanceOf(bob), USER_BALANCE - 100);
        assertEq(tag.totalSupply(), INITIAL_SUPPLY);
        assertEq(tag.getValue(), INITIAL_SUPPLY);
    }


    function test_propertyToTAGDifferentUsers() public {
        deposit(100);
        vm.prank(bob);
        pool.propertyToTAG(address(property), 200);
        assertEq(tag.balanceOf(alice), USER_BALANCE + 100);
        assertEq(tag.balanceOf(bob), USER_BALANCE + 200);
        assertEq(property.balanceOf(alice), USER_BALANCE - 100);
        assertEq(property.balanceOf(bob), USER_BALANCE - 200);
        assertEq(tag.balanceOf(carol), USER_BALANCE);
        assertEq(pool.depositedProperties(address(property)), 300);
    }


    function test_TAGtoPropertyDifferentUsers() public {
        deposit(300);
        vm.prank(bob);
        pool.TAGtoProperty(address(property), 100, 100);
        vm.prank(carol);
        pool.TAGtoProperty(address(property), 200, 200);
        assertEq(tag.balanceOf(bob), USER_BALANCE - 100);
        assertEq(tag.balanceOf(carol), USER_BALANCE - 200);
        assertEq(property.balanceOf(bob), USER_BALANCE + 100);
        assertEq(property.balanceOf(carol), USER_BALANCE + 200);
        assertEq(property.balanceOf(alice), USER_BALANCE - 300);
        assertEq(pool.depositedProperties(address(property)), 0);
    }


    function test_TAGtoPropertyRepeated() public {
        deposit(1000);
        vm.startPrank(bob);
        pool.TAGtoProperty(address(property), 400, 400);
        pool.TAGtoProperty(address(property), 600, 599);
        vm.stopPrank();
        assertEq(pool.depositedProperties(address(property)), 1);
        assertEq(property.balanceOf(bob), USER_BALANCE + 999);
        assertEq(tag.totalSupply(), INITIAL_SUPPLY + 1);
        assertEq(tag.getValue(), INITIAL_SUPPLY + 1);
        assertEq(pool.reserveTAG(), 3);
    }


    function test_propertyToTAGFee() public {
        deposit(1000);
        assertEq(tag.balanceOf(alice), USER_BALANCE + 998);
        assertEq(tag.balanceOf(address(pool)), 2);
        assertEq(pool.reserveTAG(), 2);
        assertEq(tag.totalSupply(), INITIAL_SUPPLY + 1000);
        assertEq(tag.getValue(), INITIAL_SUPPLY + 1000);
    }


    function test_TAGtoPropertyFee() public {
        deposit(1000);
        vm.startPrank(bob);
        tag.approve(address(pool), 2);
        pool.TAGtoProperty(address(property), 1000, 998);
        vm.stopPrank();
        assertEq(tag.balanceOf(bob), USER_BALANCE - 1000);
        assertEq(tag.balanceOf(address(pool)), 4);
        assertEq(pool.reserveTAG(), 4);
        assertEq(tag.totalSupply(), INITIAL_SUPPLY + 2);
        assertEq(tag.getValue(), INITIAL_SUPPLY + 2);
        assertEq(tag.allowance(bob, address(pool)), 0);
    }


    function test_addAllowedPropertyDeposit() public {
        pool.addAllowedProperty(address(quote));
        quote.setPool(address(pool));
        vm.prank(bob);
        pool.propertyToTAG(address(quote), 100);
        assertEq(pool.depositedProperties(address(quote)), 100);
        assertEq(pool.depositedProperties(address(property)), 0);
        assertEq(quote.balanceOf(address(pool)), 100);
        assertEq(tag.balanceOf(bob), USER_BALANCE + 100);
    }


    /// @dev Distribuisce TAG con parametri estremi senza mint arbitrari né scritture di storage.
    function deployTAG(uint supply, uint value) internal returns(TAGToken token, LiquidityPool target) {
        token = new TAGToken(address(this), "ITA03A");
        target = deployPool(address(quote), address(token), address(this));
        token.setPool(address(target));
        fundTAG(token, target, supply, value, alice);
        property = new Property("Property", "PROP", "ITA03A", address(this), address(this), INITIAL_SUPPLY);
        assertTrue(property.transfer(alice, USER_BALANCE));
        assertTrue(property.transfer(bob, USER_BALANCE));
        assertTrue(property.transfer(carol, USER_BALANCE));
        target.addAllowedProperty(address(property));
        property.setPool(address(target));
        vm.startPrank(alice);
        token.approve(address(target), type(uint).max);
        property.approve(address(target), type(uint).max);
        quote.approve(address(target), type(uint).max);
        vm.stopPrank();
    }


    function test_propertyToTAGValueOverflow() public {
        (TAGToken token, LiquidityPool target) = deployTAG(INITIAL_SUPPLY, type(uint).max);
        revalueProperty(target, property, type(uint).max);
        uint balance = property.balanceOf(alice);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSignature("Panic(uint256)", 0x11));
        target.propertyToTAG(address(property), 1000);
        assertEq(property.balanceOf(alice), balance);
        assertEq(property.balanceOf(address(target)), 0);
        assertEq(target.depositedProperties(address(property)), 0);
        assertEq(token.totalSupply(), INITIAL_SUPPLY);
        assertEq(token.getValue(), type(uint).max);
    }


    function test_propertyToTAGLargeIntermediate() public {
        uint value = uint(1) << 240;
        (TAGToken token, LiquidityPool target) = deployTAG(value, value);
        revalueProperty(target, property, value);
        uint amount = 1e12;
        // amount * value supera uint256, mentre il risultato finale è rappresentabile.
        uint collateral = Math.mulDiv(amount, value, INITIAL_SUPPLY);
        vm.prank(alice);
        target.propertyToTAG(address(property), amount);
        assertEq(target.depositedProperties(address(property)), amount);
        assertEq(token.totalSupply(), value + collateral);
        assertEq(token.getValue(), value + collateral);
        assertEq(token.balanceOf(alice), value + collateral - collateral / 500);
        assertEq(target.reserveTAG(), collateral / 500);
    }


    function test_TAGtoPropertyLargeIntermediate() public {
        uint value = uint(1) << 240;
        (TAGToken token, LiquidityPool target) = deployTAG(value, value);
        revalueProperty(target, property, value);
        vm.startPrank(alice);
        target.propertyToTAG(address(property), 1e12);
        uint collateral = Math.mulDiv(1e12, value, INITIAL_SUPPLY);
        uint burned = collateral - collateral / 500;
        uint output = Math.mulDiv(burned, INITIAL_SUPPLY, value);
        target.TAGtoProperty(address(property), collateral, output);
        vm.stopPrank();
        assertEq(token.totalSupply(), value + collateral - burned);
        assertEq(token.getValue(), value + collateral - burned);
        assertEq(target.depositedProperties(address(property)), 1e12 - output);
        assertEq(property.balanceOf(address(target)), 1e12 - output);
        assertEq(target.reserveTAG(), 2 * (collateral / 500));
    }


    function test_existingPoolLargeIntermediate() public {
        uint amount = uint(1) << 220;
        (TAGToken token, LiquidityPool target) = deployTAG(4 * amount, 4 * amount);
        vm.startPrank(alice);
        target.addLiquidity(2000, amount, 1);
        uint total = target.totalLiquidity();
        // amount * total supera uint256: add/remove devono usare mulDiv.
        (,, uint shares) = target.addLiquidity(2000, amount, total);
        (uint gotQuote, uint gotTAG) = target.removeLiquidity(shares, 2000, amount);
        vm.stopPrank();
        assertEq(gotQuote, 2000);
        assertEq(gotTAG, amount);
        assertEq(target.totalLiquidity(), total);
        assertEq(token.balanceOf(address(target)), amount);
    }


    function test_swapNumeratorOverflow() public {
        uint reserve = uint(1) << 240;
        (TAGToken token, LiquidityPool target) = deployTAG(reserve, reserve);
        vm.startPrank(alice);
        target.addLiquidity(1001, reserve, 1);
        uint balance = quote.balanceOf(alice);
        vm.expectRevert(abi.encodeWithSignature("Panic(uint256)", 0x11));
        target.swap(100000, true, 0);
        vm.stopPrank();
        assertEq(quote.balanceOf(alice), balance);
        assertEq(target.reserveUSDT(), 1001);
        assertEq(target.reserveTAG(), reserve);
        assertEq(token.totalSupply(), reserve);
    }


    function test_swapDenominatorOverflow() public {
        uint reserve = type(uint).max / 2000;
        (TAGToken token, LiquidityPool target) = deployTAG(4 * reserve, 4 * reserve);
        vm.startPrank(alice);
        target.addLiquidity(1, reserve, 1);
        // I singoli prodotti sono validi, la somma nel denominatore non lo è.
        vm.expectRevert(abi.encodeWithSignature("Panic(uint256)", 0x11));
        target.swap(2 * reserve, false, 0);
        vm.stopPrank();
        assertEq(target.reserveTAG(), reserve);
        assertEq(token.balanceOf(alice), 3 * reserve);
        assertEq(target.reserveUSDT(), 1);
    }


    /// @dev Una rivalutazione rende riscattabili tutti i TAG, senza fee sotto 500 unità minime.
    function depletedTAG() internal returns(TAGToken token, LiquidityPool target) {
        token = new TAGToken(address(this), "ITA03A");
        target = deployPool(address(quote), address(token), address(this));
        token.setPool(address(target));
        property = new Property("Property", "PROP", "ITA03A", address(this), alice, INITIAL_SUPPLY);
        target.addAllowedProperty(address(property));
        property.setPool(address(target));
        vm.startPrank(alice);
        property.approve(address(target), type(uint).max);
        target.propertyToTAG(address(property), 100);
        vm.stopPrank();
        revalueProperty(target, property, 2 * INITIAL_SUPPLY);
        vm.prank(alice);
        target.TAGtoProperty(address(property), 100, 100);
    }


    function test_lastRedemptionCannotOrphanOtherPropertyValue() public {
        (TAGToken token, LiquidityPool target) = deployTAG(1, 1);
        vm.prank(alice);
        target.propertyToTAG(address(property), 100);
        revalueProperty(target, property, 2 * INITIAL_SUPPLY);
        vm.prank(alice);
        vm.expectRevert("Collateral remains in other properties");
        target.TAGtoProperty(address(property), 101, 100);
        assertEq(token.totalSupply(), 101);
        assertEq(token.getValue(), 201);
        assertEq(target.depositedProperties(address(property)), 100);
    }


    function test_TAGtoPropertyDepletesGlobalSupply() public {
        (TAGToken token, LiquidityPool target) = depletedTAG();
        assertEq(token.totalSupply(), 0);
        assertEq(token.getValue(), 0);
        assertEq(token.balanceOf(alice), 0);
        assertEq(target.reserveTAG(), 0);
        assertEq(target.depositedProperties(address(property)), 0);
        assertEq(property.balanceOf(address(target)), 0);
    }


    function test_propertyToTAGRestartsAfterSupplyZero() public {
        (TAGToken token, LiquidityPool target) = depletedTAG();
        uint balance = property.balanceOf(alice);
        vm.prank(alice);
        target.propertyToTAG(address(property), 100);
        assertEq(token.totalSupply(), 200);
        assertEq(token.getValue(), 200);
        assertEq(property.balanceOf(alice), balance - 100);
        assertEq(target.depositedProperties(address(property)), 100);
    }


    function test_TAGtoPropertyTAGValueZero() public {
        (, LiquidityPool target) = depletedTAG();
        uint balance = property.balanceOf(alice);
        vm.prank(alice);
        vm.expectRevert("Token values must be > 0");
        target.TAGtoProperty(address(property), 1, 0);
        assertEq(property.balanceOf(alice), balance);
        assertEq(target.depositedProperties(address(property)), 0);
    }


    function test_TAGtoPropertyCollateralRoundsToZero() public {
        (TAGToken token, LiquidityPool target) = deployTAG(INITIAL_SUPPLY, 1);
        // Il riscatto si arresta già sul valore arrotondato, prima di consultare il collaterale.
        vm.prank(alice);
        vm.expectRevert("Property amount must be > 0");
        target.TAGtoProperty(address(property), 1, 0);
        assertEq(token.totalSupply(), INITIAL_SUPPLY);
        assertEq(target.depositedProperties(address(property)), 0);
    }


    function test_operationEventsNotEmittedOnRevert(uint8 operation) public {
        operation = uint8(bound(operation, 0, 3));
        initialize();
        deposit(10000);
        vm.startPrank(bob);
        if (operation == 0) quote.approve(address(pool), 0);
        else if (operation == 2) property.approve(address(pool), 0);
        else tag.approve(address(pool), 0);
        bytes32 state = snapshot(bob);
        vm.recordLogs();
        vm.expectRevert();
        if (operation == 0) pool.swap(1000, true, 0);
        else if (operation == 1) pool.swap(1000, false, 0);
        else if (operation == 2) pool.propertyToTAG(address(property), 1000);
        else pool.TAGtoProperty(address(property), 1000, 0);
        vm.stopPrank();
        Vm.Log[] memory entries = vm.getRecordedLogs();
        for (uint i; i < entries.length; i++) assertTrue(entries[i].emitter != address(pool));
        assertEq(snapshot(bob), state);
    }
    function test_TAGtoPropertyEntireSupply() public {
        (TAGToken token, LiquidityPool target) = deployTAG(1, 1);
        vm.startPrank(alice);
        target.propertyToTAG(address(property), 1000);
        uint balance = token.balanceOf(alice);
        assertEq(balance, 999);
        target.TAGtoProperty(address(property), balance, 998);
        vm.stopPrank();
        assertEq(token.balanceOf(alice), 0);
        assertEq(token.balanceOf(address(target)), 3);
        assertEq(token.totalSupply(), 3);
        assertEq(token.getValue(), 3);
        assertEq(target.reserveTAG(), 3);
        assertEq(target.depositedProperties(address(property)), 2);
    }
}
