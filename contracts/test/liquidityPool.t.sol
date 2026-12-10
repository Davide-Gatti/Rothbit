// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {IPropertyMintCall} from "./helpers/PropertyMintCall.sol";

import {deployPool, poolAdmin} from "./helpers/PoolProxy.sol";

import {RealTokens} from "./helpers/RealTokens.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG as TAGToken} from "../src/Tokens/TAG.sol";
import {LiquidityPool} from "../verification/legacy/liquidityPool.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";


contract LiquidityPoolTest is RealTokens {

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    function setUp() public { deployTokens(); }


    function deposit(uint amount) internal {
        vm.prank(alice);
        pool.propertyToTAG(address(property), amount);
    }


    function quoteSwap(uint amount, bool isQuote) internal view returns(uint) {
        uint reserveIn = isQuote ? pool.reserveUSDT() : pool.reserveTAG();
        uint reserveOut = isQuote ? pool.reserveTAG() : pool.reserveUSDT();
        return amount * 995 * reserveOut / (reserveIn * 1000 + amount * 995);
    }


    function test_swapFuzz(uint reserveA, uint reserveB, uint amount, bool isQuote) public {
        reserveA = bound(reserveA, 1001, 1e12);
        reserveB = bound(reserveB, 1001, 1e12);
        amount = bound(amount, 1, 1e12);
        vm.prank(alice);
        pool.addLiquidity(reserveA, reserveB, 1);
        uint output = quoteSwap(amount, isQuote);
        vm.prank(bob);
        pool.swap(amount, isQuote, output);
        assertEq(pool.reserveUSDT(), isQuote ? reserveA + amount : reserveA - output);
        assertEq(pool.reserveTAG(), isQuote ? reserveB - output : reserveB + amount);
        assertEq(quote.balanceOf(bob), isQuote ? USER_BALANCE - amount : USER_BALANCE + output);
        assertEq(tag.balanceOf(bob), isQuote ? USER_BALANCE + output : USER_BALANCE - amount);
        assertEq(quote.balanceOf(address(pool)), pool.reserveUSDT());
        assertEq(tag.balanceOf(address(pool)), pool.reserveTAG());
        assertGe(pool.reserveUSDT() * pool.reserveTAG(), reserveA * reserveB);
    }


    function test_swapReservesZero(bool isQuote) public {
        vm.prank(alice);
        vm.expectRevert("reserves must be > 0");
        pool.swap(1, isQuote, 0);
    }


    function test_swapAmountZero(bool isQuote) public {
        initialize();
        bytes32 state = snapshot(alice);
        vm.prank(alice);
        vm.expectRevert("_amountIn must be > 0");
        pool.swap(0, isQuote, 0);
        assertEq(snapshot(alice), state);
    }


    function test_swapMinimumOutputFuzz(uint minimum, bool isQuote) public {
        initialize();
        uint output = quoteSwap(10000, isQuote);
        minimum = bound(minimum, 0, 20000);
        bytes32 state = snapshot(bob);
        vm.prank(bob);
        if (minimum > output) vm.expectRevert("Insufficient output amount");
        pool.swap(10000, isQuote, minimum);
        if (minimum > output) assertEq(snapshot(bob), state);
    }


    function test_swapMaximumMinimum(bool isQuote) public {
        initialize();
        bytes32 state = snapshot(bob);
        vm.prank(bob);
        vm.expectRevert("Insufficient output amount");
        pool.swap(100, isQuote, type(uint).max);
        assertEq(snapshot(bob), state);
    }


    function checkSwapAllowanceAndBalance(bool isQuote, bool allowanceFailure) internal {
        initialize();
        IERC20 token = isQuote ? IERC20(address(quote)) : IERC20(address(tag));
        vm.startPrank(bob);
        if (allowanceFailure) token.approve(address(pool), 9999);
        else assertTrue(token.transfer(carol, USER_BALANCE - 9999));
        bytes32 state = snapshot(bob);
        vm.expectRevert(allowanceFailure
            ? abi.encodeWithSignature("ERC20InsufficientAllowance(address,uint256,uint256)", address(pool), 9999, 10000)
            : abi.encodeWithSignature("ERC20InsufficientBalance(address,uint256,uint256)", bob, 9999, 10000));
        pool.swap(10000, isQuote, 0);
        vm.stopPrank();
        assertEq(snapshot(bob), state);
    }


    function checkSwapAllowance(bool isQuote, bool infinite) internal {
        initialize();
        IERC20 token = isQuote ? IERC20(address(quote)) : IERC20(address(tag));
        vm.startPrank(bob);
        token.approve(address(pool), infinite ? type(uint).max : 10000);
        pool.swap(10000, isQuote, 0);
        vm.stopPrank();
        assertEq(token.allowance(bob, address(pool)), infinite ? type(uint).max : 0);
    }


    function checkSwapZeroOutput(bool isQuote, bool requireOutput) internal {
        initialize();
        bytes32 state = snapshot(bob);
        vm.prank(bob);
        if (requireOutput) vm.expectRevert("Insufficient output amount");
        pool.swap(1, isQuote, requireOutput ? 1 : 0);
        if (requireOutput) assertEq(snapshot(bob), state);
        else assertEq(isQuote ? quote.balanceOf(bob) : tag.balanceOf(bob), USER_BALANCE - 1);
    }


    function test_swapAmountOverflow(bool isQuote) public {
        initialize();
        bytes32 state = snapshot(bob);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSignature("Panic(uint256)", 0x11));
        pool.swap(type(uint).max, isQuote, 0);
        assertEq(snapshot(bob), state);
    }


    function test_swapRoundTrip(bool isQuote) public {
        initialize();
        uint output = quoteSwap(1000000, isQuote);
        vm.startPrank(bob);
        pool.swap(1000000, isQuote, output);
        uint returned = quoteSwap(output, !isQuote);
        pool.swap(output, !isQuote, returned);
        vm.stopPrank();
        assertLt(returned, 1000000);
        assertLe(quote.balanceOf(bob), USER_BALANCE);
        assertLe(tag.balanceOf(bob), USER_BALANCE);
    }


    function test_swapSequenceFuzz(uint seed, uint steps) public {
        initialize();
        steps = bound(steps, 1, 32);
        for (uint i; i < steps; i++) {
            seed = uint(keccak256(abi.encode(seed, i)));
            bool isQuote = seed % 2 == 0;
            uint amount = bound(seed >> 1, 1, 1e9);
            uint product = pool.reserveUSDT() * pool.reserveTAG();
            vm.prank(bob);
            pool.swap(amount, isQuote, 0);
            assertGe(pool.reserveUSDT() * pool.reserveTAG(), product);
            assertEq(pool.reserveUSDT(), quote.balanceOf(address(pool)));
            assertEq(pool.reserveTAG(), tag.balanceOf(address(pool)));
        }
        assertEq(quote.totalSupply(), INITIAL_SUPPLY);
        assertEq(tag.totalSupply(), INITIAL_SUPPLY);
    }


    function test_swapDirectDonation(bool isQuote) public {
        initialize();
        uint output = quoteSwap(10000, isQuote);
        assertTrue(quote.transfer(address(pool), 10));
        assertTrue(tag.transfer(address(pool), 20));
        vm.prank(bob);
        pool.swap(10000, isQuote, output);
        assertEq(quote.balanceOf(address(pool)), pool.reserveUSDT() + 10);
        assertEq(tag.balanceOf(address(pool)), pool.reserveTAG() + 20);
    }


    function test_swapPropertyDataUnchanged(bool isQuote) public {
        initialize();
        deposit(10000);
        uint value = tag.getValue();
        uint supply = tag.totalSupply();
        vm.prank(bob);
        pool.swap(10000, isQuote, 0);
        assertEq(pool.depositedProperties(address(property)), 10000);
        assertEq(property.balanceOf(address(pool)), 10000);
        assertEq(property.getValue(), INITIAL_SUPPLY);
        assertEq(tag.getValue(), value);
        assertEq(tag.totalSupply(), supply);
    }


    function test_propertyToTAGFuzz(uint amount) public {
        amount = bound(amount, 1, USER_BALANCE);
        deposit(amount);
        uint fee = amount / 500;
        assertEq(property.balanceOf(alice), USER_BALANCE - amount);
        assertEq(property.balanceOf(address(pool)), amount);
        assertEq(pool.depositedProperties(address(property)), amount);
        assertEq(tag.balanceOf(alice), USER_BALANCE + amount - fee);
        assertEq(tag.balanceOf(address(pool)), fee);
        assertEq(pool.reserveTAG(), fee);
        assertEq(tag.totalSupply(), INITIAL_SUPPLY + amount);
        assertEq(tag.getValue(), INITIAL_SUPPLY + amount);
    }


    function test_propertyToTAGRepeated() public {
        deposit(400);
        deposit(600);
        assertEq(pool.depositedProperties(address(property)), 1000);
        assertEq(tag.totalSupply(), INITIAL_SUPPLY + 1000);
        assertEq(pool.reserveTAG(), 1);
    }


    function test_propertyToTAGRounding() public {
        TAGToken token = new TAGToken(address(this), "ITA03A");
                LiquidityPool target = deployPool(address(quote), address(token), address(this));
        token.setPool(address(target));
        fundTAG(token, target, INITIAL_SUPPLY, 2 * INITIAL_SUPPLY, alice);
        property = new Property("Property", "PROP", "ITA03A", address(this), address(this), INITIAL_SUPPLY);
        property.transfer(alice, USER_BALANCE);
        target.addAllowedProperty(address(property));
        property.setPool(address(target));
        revalueProperty(target, property, INITIAL_SUPPLY * 3 / 2 + 1);
        vm.startPrank(alice);
        property.approve(address(target), 3);
        target.propertyToTAG(address(property), 3);
        vm.stopPrank();
        // Valore del deposito: floor(4,5...) = 4. TAG creati: 4 / 2 = 2.
        assertEq(token.totalSupply(), INITIAL_SUPPLY + 2);
        assertEq(token.getValue(), 2 * INITIAL_SUPPLY + 4);
        assertEq(target.depositedProperties(address(property)), 3);
    }


    function test_propertyToTAGCollateralRoundsToZero() public {
        revalueProperty(pool, property, 1);
        vm.prank(alice);
        vm.expectRevert("TAG amount must be > 0");
        pool.propertyToTAG(address(property), 1);
    }


    function test_propertyToTAGTAGRoundsToZero() public {
        // Prezzo TAG di 10 USD, ottenuto rivalutando il collaterale depositato.
        TAGToken expensive = new TAGToken(address(this), "ITA03A");
                LiquidityPool other = deployPool(address(quote), address(expensive), address(this));
        expensive.setPool(address(other));
        fundTAG(expensive, other, INITIAL_SUPPLY, INITIAL_SUPPLY * 10, alice);
        property = new Property("Property", "PROP", "ITA03A", address(this), alice, INITIAL_SUPPLY);
        other.addAllowedProperty(address(property));
        property.setPool(address(other));
        vm.startPrank(alice);
        property.approve(address(other), 1);
        vm.expectRevert("TAG amount must be > 0");
        other.propertyToTAG(address(property), 1);
        vm.stopPrank();
    }


    function test_propertyToTAGAddressZero() public {
        bytes32 state = snapshot(alice);
        vm.prank(alice);
        vm.expectRevert("Property not allowed");
        pool.propertyToTAG(address(0), 1);
        assertEq(snapshot(alice), state);
    }

    function test_propertyToTAGNotAllowed() public {
        bytes32 state = snapshot(alice);
        vm.prank(alice);
        vm.expectRevert("Property not allowed");
        pool.propertyToTAG(address(quote), 1);
        assertEq(snapshot(alice), state);
    }

    function test_propertyToTAGAmountZero() public {
        bytes32 state = snapshot(alice);
        vm.prank(alice);
        vm.expectRevert("Property amount must be > 0");
        pool.propertyToTAG(address(property), 0);
        assertEq(snapshot(alice), state);
    }

    function test_TAGtoPropertyAddressZero() public {
        bytes32 state = snapshot(alice);
        vm.prank(alice);
        vm.expectRevert("Property address must not be zero");
        pool.TAGtoProperty(address(0), 1, 0);
        assertEq(snapshot(alice), state);
    }

    function test_TAGtoPropertyNotAllowed() public {
        bytes32 state = snapshot(alice);
        vm.prank(alice);
        vm.expectRevert("Property not allowed");
        pool.TAGtoProperty(address(quote), 1, 0);
        assertEq(snapshot(alice), state);
    }

    function test_TAGtoPropertyAmountZero() public {
        bytes32 state = snapshot(alice);
        vm.prank(alice);
        vm.expectRevert("TAG amount must be > 0");
        pool.TAGtoProperty(address(property), 0, 0);
        assertEq(snapshot(alice), state);
    }


    function checkPropertyAllowanceAndBalance(bool allowanceFailure) internal {
        vm.startPrank(alice);
        if (allowanceFailure) property.approve(address(pool), 99);
        else assertTrue(property.transfer(carol, USER_BALANCE - 99));
        bytes32 state = snapshot(alice);
        vm.expectRevert(allowanceFailure
            ? abi.encodeWithSignature("ERC20InsufficientAllowance(address,uint256,uint256)", address(pool), 99, 100)
            : abi.encodeWithSignature("ERC20InsufficientBalance(address,uint256,uint256)", alice, 99, 100));
        pool.propertyToTAG(address(property), 100);
        vm.stopPrank();
        assertEq(snapshot(alice), state);
    }


    function test_unlinkedPoolRollsBackDeposit() public {
        LiquidityPool other = deployPool(address(quote), address(tag), address(this));
        property = new Property("Other property", "OTHER", "ITA03A", address(this), alice, INITIAL_SUPPLY);
        other.addAllowedProperty(address(property));
        property.setPool(address(other));
        vm.startPrank(alice);
        property.approve(address(other), 1000);
        vm.expectRevert("Caller must be pool");
        other.propertyToTAG(address(property), 1000);
        vm.stopPrank();
        assertEq(property.balanceOf(alice), INITIAL_SUPPLY);
        assertEq(property.balanceOf(address(other)), 0);
        assertEq(property.allowance(alice, address(other)), 1000);
        assertEq(other.depositedProperties(address(property)), 0);
        assertEq(other.reserveTAG(), 0);
        assertEq(tag.totalSupply(), INITIAL_SUPPLY);
        assertEq(tag.getValue(), INITIAL_SUPPLY);
    }


    function test_TAGtoPropertyFuzz(uint amount) public {
        deposit(1e12);
        amount = bound(amount, 1, 1e12);
        uint fee = amount / 500;
        uint burned = amount - fee;
        uint balance = tag.balanceOf(bob);
        vm.prank(bob);
        pool.TAGtoProperty(address(property), amount, burned);
        assertEq(tag.balanceOf(bob), balance - amount);
        assertEq(property.balanceOf(bob), USER_BALANCE + burned);
        assertEq(pool.depositedProperties(address(property)), 1e12 - burned);
        assertEq(tag.totalSupply(), INITIAL_SUPPLY + 1e12 - burned);
        assertEq(tag.getValue(), INITIAL_SUPPLY + 1e12 - burned);
        assertEq(pool.reserveTAG(), 1e12 / 500 + fee);
    }


    function test_TAGtoPropertyRounding() public {
        uint initialValue = INITIAL_SUPPLY * 3 / 2;
        TAGToken token = new TAGToken(address(this), "ITA03A");
                LiquidityPool target = deployPool(address(quote), address(token), address(this));
        token.setPool(address(target));
        fundTAG(token, target, INITIAL_SUPPLY, initialValue, alice);
        property = new Property("Property", "PROP", "ITA03A", address(this), address(this), INITIAL_SUPPLY);
        property.transfer(alice, USER_BALANCE);
        target.addAllowedProperty(address(property));
        property.setPool(address(target));
        revalueProperty(target, property, INITIAL_SUPPLY * 3);
        vm.startPrank(alice);
        property.approve(address(target), 100);
        target.propertyToTAG(address(property), 100);
        target.TAGtoProperty(address(property), 3, 1);
        vm.stopPrank();
        // Valore bruciato: floor(3 * 1,5) = 4. Proprietà restituita: floor(4 / 3) = 1.
        assertEq(token.totalSupply(), INITIAL_SUPPLY + 200 - 3);
        // Il collaterale rimasto vale 297: l'unità non convertita resta nel valore TAG.
        assertEq(token.getValue(), initialValue + 297);
        assertEq(target.depositedProperties(address(property)), 99);
        assertEq(property.balanceOf(alice), USER_BALANCE - 99);
    }


    function test_TAGtoPropertyPropertyRoundsToZero() public {
        revalueProperty(pool, property, INITIAL_SUPPLY * 2);
        deposit(10);
        bytes32 state = snapshot(bob);
        vm.prank(bob);
        vm.expectRevert("Property amount must be > 0");
        pool.TAGtoProperty(address(property), 1, 0);
        assertEq(snapshot(bob), state);
    }


    function checkRedemptionLimits(bool exceedsSupply) internal {
        deposit(1000);
        uint amount = exceedsSupply ? tag.totalSupply() + 1 : 2000;
        bytes32 state = snapshot(bob);
        vm.prank(bob);
        vm.expectRevert(exceedsSupply ? bytes("TAG amount exceeds supply") : bytes("Insufficient deposited property"));
        pool.TAGtoProperty(address(property), amount, 0);
        assertEq(snapshot(bob), state);
    }


    function test_TAGtoPropertyFeeMinimum() public {
        deposit(1000);
        bytes32 state = snapshot(bob);
        vm.prank(bob);
        vm.expectRevert("Insufficient output amount");
        pool.TAGtoProperty(address(property), 1000, 999);
        assertEq(snapshot(bob), state);
    }


    function test_TAGtoPropertyFeeAllowance() public {
        deposit(1000);
        vm.startPrank(bob);
        tag.approve(address(pool), 1);
        bytes32 state = snapshot(bob);
        vm.expectRevert(abi.encodeWithSignature("ERC20InsufficientAllowance(address,uint256,uint256)", address(pool), 1, 2));
        pool.TAGtoProperty(address(property), 1000, 998);
        assertEq(snapshot(bob), state);
        tag.approve(address(pool), 2);
        pool.TAGtoProperty(address(property), 1000, 998);
        vm.stopPrank();
        assertEq(tag.allowance(bob, address(pool)), 0);
    }


    function test_TAGtoPropertyBurnFailureRollsBackFee() public {
        deposit(1000);
        vm.startPrank(bob);
        assertTrue(tag.transfer(carol, USER_BALANCE - 2));
        tag.approve(address(pool), 2);
        bytes32 state = snapshot(bob);
        vm.expectRevert(abi.encodeWithSignature("ERC20InsufficientBalance(address,uint256,uint256)", bob, 0, 998));
        pool.TAGtoProperty(address(property), 1000, 998);
        vm.stopPrank();
        assertEq(snapshot(bob), state);
    }


    function checkConversionFeeRounding(uint amount, bool redeem) internal {
        amount = bound(amount, 499, 501);
        if (redeem) deposit(1000);
        uint supply = tag.totalSupply();
        uint reserve = pool.reserveTAG();
        uint fee = amount / 500;
        vm.prank(bob);
        if (redeem) pool.TAGtoProperty(address(property), amount, amount - fee);
        else pool.propertyToTAG(address(property), amount);
        assertEq(pool.reserveTAG(), reserve + fee);
        assertEq(tag.totalSupply(), redeem ? supply - amount + fee : supply + amount);
    }


    function test_propertyConversionsDifferentProperties() public {
        Property second = new Property("Second", "PROP2", "ITA03A", address(this), alice, INITIAL_SUPPLY * 2);
        pool.addAllowedProperty(address(second));
        second.setPool(address(pool));
        deposit(1000);
        vm.startPrank(alice);
        second.approve(address(pool), 1000);
        pool.propertyToTAG(address(second), 1000);
        pool.TAGtoProperty(address(second), 1000, 499);
        vm.stopPrank();
        assertEq(pool.depositedProperties(address(property)), 1000);
        assertEq(pool.depositedProperties(address(second)), 501);
        assertEq(tag.totalSupply(), INITIAL_SUPPLY + 2002);
    }


    function test_propertyFeeBeforeInitializationUnavailableForSwap() public {
        deposit(1000);
        vm.startPrank(bob);
        vm.expectRevert("reserves must be > 0");
        pool.swap(1000, true, 0);
        pool.addLiquidity(2000, 2000, 1);
        vm.stopPrank();
        assertEq(pool.totalLiquidity(), 2000);
        assertEq(pool.liquidity(bob), 1000);
        assertEq(pool.reserveUSDT(), 2000);
        assertEq(pool.reserveTAG(), 2002);
    }


    function test_fixedSupplyAndRevaluationAffectConversions() public {
        initialize();
        deposit(1000);
        vm.warp(property.deployedAt() + 365 days);
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(bob, 20_000 * 10**6);
        uint supply = property.totalSupply();
        assertEq(property.getValue(), INITIAL_SUPPLY);
        uint expected = Math.mulDiv(1000, INITIAL_SUPPLY, supply);
        uint tagSupply = tag.totalSupply();
        expected = Math.mulDiv(expected, tagSupply, tag.getValue());
        deposit(1000);
        assertEq(tag.totalSupply(), tagSupply + expected);
        revalueProperty(pool, property, supply * 2);
        tagSupply = tag.totalSupply();
        uint revaluedAmount = Math.mulDiv(2000, tagSupply, tag.getValue());
        deposit(1000);
        assertEq(tag.totalSupply(), tagSupply + revaluedAmount);
    }


    function test_addAllowedProperty() public {
        assertEq(pool.owner(), address(this));
        assertFalse(pool.allowedProperties(address(quote)));
        pool.addAllowedProperty(address(quote));
        pool.addAllowedProperty(address(quote));
        assertTrue(pool.allowedProperties(address(quote)));
        assertEq(pool.depositedProperties(address(quote)), 0);
    }


    function test_addAllowedPropertyUnauthorized() public {
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSignature("OwnableUnauthorizedAccount(address)", bob));
        pool.addAllowedProperty(address(quote));
        assertFalse(pool.allowedProperties(address(quote)));
    }


    function test_addAllowedPropertyAddressZero() public {
        vm.expectRevert("Property address must not be zero");
        pool.addAllowedProperty(address(0));
    }


    function test_transferOwnershipPoolDataUnchanged() public {
        initialize();
        deposit(1000);
        bytes32 state = snapshot(alice);
        pool.transferOwnership(bob);
        assertEq(pool.owner(), bob);
        assertEq(snapshot(alice), state);
        assertTrue(pool.allowedProperties(address(property)));
        assertEq(pool.USDT(), address(quote));
        assertEq(pool.TAG(), address(tag));
        assertEq(tag.pool(), address(pool));
    }


    function test_addAllowedPropertyNewOwner() public {
        pool.transferOwnership(bob);
        vm.expectRevert(abi.encodeWithSignature("OwnableUnauthorizedAccount(address)", address(this)));
        pool.addAllowedProperty(address(quote));
        vm.prank(bob);
        pool.addAllowedProperty(address(quote));
        assertTrue(pool.allowedProperties(address(quote)));
    }


    function test_transferOwnership() public {
        vm.expectEmit(true, true, false, true, address(pool));
        emit OwnershipTransferred(address(this), bob);
        pool.transferOwnership(bob);
        assertEq(pool.owner(), bob);
    }


    function test_transferOwnershipSameOwner() public {
        pool.transferOwnership(address(this));
        pool.addAllowedProperty(address(quote));
        assertTrue(pool.allowedProperties(address(quote)));
        assertEq(pool.owner(), address(this));
    }


    function test_transferOwnershipUnauthorized(address user) public {
        vm.assume(user != address(this) && user != address(0));
        address admin = address(poolAdmin(address(pool)));
        vm.prank(user);
        if (user == admin) {
            vm.expectRevert(abi.encodeWithSignature("ProxyDeniedAdminAccess()"));
        } else {
            vm.expectRevert(abi.encodeWithSignature("OwnableUnauthorizedAccount(address)", user));
        }
        pool.transferOwnership(carol);
        assertEq(pool.owner(), address(this));
    }

    function test_transferOwnershipByProxyAdminDenied() public {
        vm.prank(address(poolAdmin(address(pool))));
        vm.expectRevert(abi.encodeWithSignature("ProxyDeniedAdminAccess()"));
        pool.transferOwnership(carol);
        assertEq(pool.owner(), address(this));
    }


    function test_transferOwnershipAddressZero() public {
        vm.expectRevert(abi.encodeWithSignature("OwnableInvalidOwner(address)", address(0)));
        pool.transferOwnership(address(0));
    }


    function test_transferOwnershipRepeated() public {
        pool.transferOwnership(address(this));
        pool.transferOwnership(bob);
        vm.prank(bob);
        pool.transferOwnership(carol);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSignature("OwnableUnauthorizedAccount(address)", bob));
        pool.transferOwnership(bob);
        assertEq(pool.owner(), carol);
    }
    function test_swapAllowanceOneBelow(bool isQuote) public {
        checkSwapAllowanceAndBalance(isQuote, true);
    }

    function test_swapInsufficientBalance(bool isQuote) public {
        checkSwapAllowanceAndBalance(isQuote, false);
    }
    function test_swapInfiniteAllowance(bool isQuote) public {
        checkSwapAllowance(isQuote, true);
    }

    function test_swapFiniteAllowance(bool isQuote) public {
        checkSwapAllowance(isQuote, false);
    }
    function test_swapZeroOutputAllowed(bool isQuote) public {
        checkSwapZeroOutput(isQuote, false);
    }

    function test_swapZeroOutputRejected(bool isQuote) public {
        checkSwapZeroOutput(isQuote, true);
    }
    function test_propertyToTAGInsufficientAllowance() public {
        checkPropertyAllowanceAndBalance(true);
    }

    function test_propertyToTAGInsufficientBalance() public {
        checkPropertyAllowanceAndBalance(false);
    }
    function test_TAGtoPropertyAmountExceedsSupply() public {
        checkRedemptionLimits(true);
    }

    function test_TAGtoPropertyInsufficientDeposit() public {
        checkRedemptionLimits(false);
    }
    function test_propertyToTAGFeeRounding(uint amount) public {
        checkConversionFeeRounding(amount, false);
    }

    function test_TAGtoPropertyFeeRounding(uint amount) public {
        checkConversionFeeRounding(amount, true);
    }

    function test_swapInsufficientAllowance(bool isQuote) public {
        initialize();
        IERC20 token = isQuote ? IERC20(address(quote)) : IERC20(address(tag));
        vm.startPrank(bob);
        token.approve(address(pool), 0);
        bytes32 state = snapshot(bob);
        vm.expectRevert(abi.encodeWithSignature("ERC20InsufficientAllowance(address,uint256,uint256)", address(pool), 0, 10000));
        pool.swap(10000, isQuote, 0);
        vm.stopPrank();
        assertEq(snapshot(bob), state);
    }


    function test_swapInsufficientOutput(bool isQuote) public {
        initialize();
        uint output = quoteSwap(10000, isQuote);
        bytes32 state = snapshot(bob);
        vm.prank(bob);
        vm.expectRevert("Insufficient output amount");
        pool.swap(10000, isQuote, output + 1);
        assertEq(snapshot(bob), state);
    }


    function test_TAGtoPropertyInsufficientOutput() public {
        deposit(100);
        bytes32 state = snapshot(bob);
        vm.prank(bob);
        vm.expectRevert("Insufficient output amount");
        pool.TAGtoProperty(address(property), 100, 101);
        assertEq(snapshot(bob), state);
    }


    function test_TAGtoPropertyInsufficientBalance() public {
        deposit(100);
        vm.startPrank(bob);
        assertTrue(tag.transfer(carol, USER_BALANCE));
        bytes32 state = snapshot(bob);
        vm.expectRevert(abi.encodeWithSignature("ERC20InsufficientBalance(address,uint256,uint256)", bob, 0, 100));
        pool.TAGtoProperty(address(property), 100, 100);
        vm.stopPrank();
        assertEq(snapshot(bob), state);
    }
}
