// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {IPropertyMintCall} from "./helpers/PropertyMintCall.sol";

import {deployConversionPool} from "./helpers/PoolProxy.sol";

import {RealTokens} from "./helpers/RealTokens.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG as TAGToken} from "../src/Tokens/TAG.sol";
import {ConversionPool} from "../src/ConversionPool.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

contract PropertyValuationTest is RealTokens {
    function setUp() public {
        deployTokens();
    }

    function test_revalueWithoutDepositDoesNotChangeTAG() public {
        revalueProperty(pool, property, 2 * INITIAL_SUPPLY);
        assertEq(property.getValue(), 2 * INITIAL_SUPPLY);
        assertEq(tag.getValue(), INITIAL_SUPPLY);
    }

    function test_ownershipTransferKeepsPoolAuthorityAcrossLongRevaluation() public {
        property.transferOwnership(alice);
        vm.prank(alice);
        property.acceptOwnership();
        revalueProperty(pool, property, 2);
        assertEq(property.owner(), alice);
        assertEq(property.getValue(), 2);
    }

    function test_increaseDecreaseAndRepeatedValue() public {
        vm.prank(alice);
        pool.propertyToTAG(address(property), 1000, 0);
        uint supply = tag.totalSupply();
        revalueProperty(pool, property, 2 * INITIAL_SUPPLY);
        assertEq(tag.getValue(), INITIAL_SUPPLY + 2000);
        revalueProperty(pool, property, 2 * INITIAL_SUPPLY);
        assertEq(tag.getValue(), INITIAL_SUPPLY + 2000);
        revalueProperty(pool, property, INITIAL_SUPPLY / 2);
        assertEq(tag.getValue(), INITIAL_SUPPLY + 500);
        assertEq(tag.totalSupply(), supply);
        assertEq(pool.depositedProperties(address(property)), 1000);
    }

    function test_donationsExcludedAndOtherPropertyUnaffected() public {
        pool.addAllowedProperty(address(quote));
        quote.setPool(address(pool));
        vm.startPrank(alice);
        pool.propertyToTAG(address(property), 1000, 0);
        pool.propertyToTAG(address(quote), 2000, 0);
        assertTrue(property.transfer(address(pool), 500));
        vm.stopPrank();
        revalueProperty(pool, property, 2 * INITIAL_SUPPLY);
        assertEq(tag.getValue(), INITIAL_SUPPLY + 4000);
        assertEq(quote.getValue(), INITIAL_SUPPLY);
    }

    function testFuzz_revaluationRoundTrip(uint amount, uint value) public {
        amount = bound(amount, 1, USER_BALANCE);
        value = bound(value, 1, 4 * INITIAL_SUPPLY);
        vm.prank(alice);
        pool.propertyToTAG(address(property), amount, 0);
        uint beforeValue = tag.getValue();
        revalueProperty(pool, property, value);
        assertEq(tag.getValue(), INITIAL_SUPPLY + Math.mulDiv(amount, value, INITIAL_SUPPLY));
        revalueProperty(pool, property, INITIAL_SUPPLY);
        assertEq(tag.getValue(), beforeValue);
    }

    function test_invalidInputsAndPermissions() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSignature("OwnableUnauthorizedAccount(address)", alice));
        pool.updatePropertyValue(address(property), 1);
        vm.expectRevert("Caller must be pool");
        property.updateValue(1);
        vm.expectRevert("Property address must not be zero");
        pool.updatePropertyValue(address(0), 1);
        vm.expectRevert("Property not allowed");
        pool.updatePropertyValue(address(quote), 1);
        vm.expectRevert("Value must be > 0");
        pool.updatePropertyValue(address(property), 0);
    }

    function test_propertyPoolLinkChecks() public {
        Property other = new Property("Other", "OTHER", "ITA03A", address(this), alice, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSignature("OwnableUnauthorizedAccount(address)", alice));
        other.setPool(address(pool));
        vm.expectRevert("Pool must not be zero");
        other.setPool(address(0));
        vm.expectRevert("Pool must be contract");
        other.setPool(alice);
        vm.expectRevert("Property not allowed");
        other.setPool(address(pool));
        pool.addAllowedProperty(address(other));
        other.setPool(address(pool));
        assertEq(other.pool(), address(pool));
        vm.expectRevert("Pool already set");
        other.setPool(address(pool));
    }

    function test_propertyUpdateFailureLeavesTAGUnchanged() public {
        pool.addAllowedProperty(address(quote));
        vm.expectRevert("Property pool mismatch");
        pool.updatePropertyValue(address(quote), 1);
        assertEq(quote.getValue(), INITIAL_SUPPLY);
        assertEq(tag.getValue(), INITIAL_SUPPLY);
    }

    function test_tagUpdateFailureRollsBackProperty() public {
        Property other = new Property("Other", "OTHER", "ITA03A", address(this), alice, 10);
        TAGToken unlinked = new TAGToken(address(this), "ITA03A");
        ConversionPool target = deployConversionPool(address(unlinked), address(this), "ITA03A");
        target.addAllowedProperty(address(other));
        other.setPool(address(target));
        vm.warp(other.lastValueUpdate() + 365 days);
        vm.expectRevert("Caller must be pool");
        target.updatePropertyValue(address(other), 20);
        assertEq(other.getValue(), 10);
        assertEq(other.lastValueUpdate(), other.deployedAt());
        assertEq(unlinked.getValue(), 0);
        unlinked.setPool(address(target));
        target.updatePropertyValue(address(other), 20);
        assertEq(other.lastValueUpdate(), block.timestamp);
    }
    function testFuzz_rejectedMintPreservesCollateral(uint amount, uint minted) public {
        amount = bound(amount, 1, USER_BALANCE);
        vm.prank(alice);
        pool.propertyToTAG(address(property), amount, 0);
        bytes32 before = snapshot(bob);
        vm.warp(property.deployedAt() + 365 days);
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(bob, minted);
        assertEq(snapshot(bob), before);
        revalueProperty(pool, property, 2 * INITIAL_SUPPLY);
        assertEq(tag.getValue(), INITIAL_SUPPLY + 2 * amount);
    }

    function test_rejectedMintsPreserveDonationsAndOtherCollateral() public {
        pool.addAllowedProperty(address(quote));
        quote.setPool(address(pool));
        vm.startPrank(alice);
        pool.propertyToTAG(address(property), 1e12, 0);
        pool.propertyToTAG(address(quote), 2000, 0);
        assertTrue(property.transfer(address(pool), 1e12));
        vm.stopPrank();
        bytes32 before = snapshot(bob);
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(address(pool), 1);
        assertEq(snapshot(bob), before);
        assertEq(tag.getValue(), INITIAL_SUPPLY + 2000 + 1e12);
        assertEq(pool.depositedProperties(address(property)), 1e12);
    }

    function test_mintRejectedWithoutCollateralOrPool() public {
        vm.warp(property.deployedAt() + 365 days);
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(bob, 1);
        vm.expectRevert();
        IPropertyMintCall(address(quote)).mint(bob, 1);
        assertEq(tag.getValue(), INITIAL_SUPPLY);
        assertEq(property.totalSupply(), INITIAL_SUPPLY);
        assertEq(quote.totalSupply(), INITIAL_SUPPLY);
    }

    function test_mintNotificationRejectsUnauthorizedCaller() public {
        vm.expectRevert("Property not allowed");
        pool.onPropertyMint(INITIAL_SUPPLY);
        vm.prank(alice);
        vm.expectRevert("Property not allowed");
        pool.onPropertyMint(INITIAL_SUPPLY);
        assertEq(tag.getValue(), INITIAL_SUPPLY);
    }

    function test_redemptionAfterRejectedMintUsesFixedSupply() public {
        vm.prank(alice);
        pool.propertyToTAG(address(property), 1e12, 0);
        vm.warp(property.deployedAt() + 365 days);
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(bob, 1);
        uint expectedTAGValue = INITIAL_SUPPLY + Math.mulDiv(1e12, INITIAL_SUPPLY, property.totalSupply());
        uint redeemed = Math.mulDiv(1_000_000, expectedTAGValue, tag.totalSupply());
        uint expectedProperty = Math.mulDiv(redeemed, property.totalSupply(), INITIAL_SUPPLY);
        uint balance = property.balanceOf(alice);
        vm.prank(alice);
        pool.TAGtoProperty(address(property), 1_000_000, expectedProperty);
        assertEq(property.balanceOf(alice), balance + expectedProperty);
        assertEq(tag.getValue(), INITIAL_SUPPLY + Math.mulDiv(1e12 - expectedProperty, INITIAL_SUPPLY, property.totalSupply()));
        assertLe(expectedTAGValue - tag.getValue(), redeemed);
    }
}
