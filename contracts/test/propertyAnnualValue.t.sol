// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {RealTokens} from "./helpers/RealTokens.sol";
import {Property} from "../src/Tokens/Property.sol";

contract PropertyAnnualValueTest is RealTokens {


    function setUp() public {
        deployTokens();
    }


    function test_firstUpdateWaitsOneYearAndExactBoundaryWorks() public {

        uint deployed = property.deployedAt();
        assertEq(property.lastValueUpdate(), deployed);

        vm.warp(deployed + 365 days - 1);
        vm.expectRevert("Value update too early");
        pool.updatePropertyValue(address(property), 2 * INITIAL_SUPPLY);
        assertEq(property.lastValueUpdate(), deployed);
        assertEq(property.getValue(), INITIAL_SUPPLY);

        vm.warp(deployed + 365 days);
        pool.updatePropertyValue(address(property), 2 * INITIAL_SUPPLY);
        assertEq(property.getValue(), 2 * INITIAL_SUPPLY);
        assertEq(property.lastValueUpdate(), block.timestamp);
    }


    function test_rollingYearAndNoAccumulatedUpdates() public {

        vm.warp(property.deployedAt() + 5 * 365 days - 1);
        pool.updatePropertyValue(address(property), 2 * INITIAL_SUPPLY);
        uint updated = block.timestamp;

        vm.warp(updated + 1);
        vm.expectRevert("Value update too early");
        pool.updatePropertyValue(address(property), INITIAL_SUPPLY);
        vm.warp(updated + 365 days - 1);
        vm.expectRevert("Value update too early");
        pool.updatePropertyValue(address(property), INITIAL_SUPPLY);

        vm.warp(updated + 365 days);
        pool.updatePropertyValue(address(property), INITIAL_SUPPLY);
        assertEq(property.getValue(), INITIAL_SUPPLY);
    }


    function test_limitsAndFailedUpdatesDoNotConsumeYear() public {

        vm.warp(property.deployedAt() + 365 days);
        uint previousDate = property.lastValueUpdate();
        vm.expectRevert("Value increase exceeds 100%");
        pool.updatePropertyValue(address(property), 2 * INITIAL_SUPPLY + 1);
        vm.expectRevert("Value decrease exceeds 50%");
        pool.updatePropertyValue(address(property), INITIAL_SUPPLY / 2 - 1);
        assertEq(property.lastValueUpdate(), previousDate);
        assertEq(property.getValue(), INITIAL_SUPPLY);

        pool.updatePropertyValue(address(property), INITIAL_SUPPLY / 2);
        assertEq(property.getValue(), INITIAL_SUPPLY / 2);
        vm.warp(block.timestamp + 365 days);
        pool.updatePropertyValue(address(property), INITIAL_SUPPLY);
        assertEq(property.getValue(), INITIAL_SUPPLY);
    }


    function test_eachPropertyHasIndependentDate() public {

        pool.addAllowedProperty(address(quote));
        quote.setPool(address(pool));
        vm.warp(property.deployedAt() + 365 days);
        pool.updatePropertyValue(address(property), 2 * INITIAL_SUPPLY);
        pool.updatePropertyValue(address(quote), INITIAL_SUPPLY / 2);
        assertEq(property.getValue(), 2 * INITIAL_SUPPLY);
        assertEq(quote.getValue(), INITIAL_SUPPLY / 2);
        vm.expectRevert("Value update too early");
        pool.updatePropertyValue(address(property), INITIAL_SUPPLY);
    }


    function test_oddValuesCannotFallByMoreThanHalf() public {

        Property other = new Property("Odd", "ODD", "ITA03A", address(this), alice, 5);
        pool.addAllowedProperty(address(other));
        other.setPool(address(pool));
        vm.warp(other.deployedAt() + 365 days);
        vm.expectRevert("Value decrease exceeds 50%");
        pool.updatePropertyValue(address(other), 2);
        pool.updatePropertyValue(address(other), 3);
        assertEq(other.getValue(), 3);
    }


    function test_largeValueDoesNotOverflowWhenCheckingDouble() public {

        uint value = type(uint).max / 2 + 1;
        Property other = new Property("Large", "BIG", "ITA03A", address(this), alice, value);
        pool.addAllowedProperty(address(other));
        other.setPool(address(pool));
        vm.warp(other.deployedAt() + 365 days);
        pool.updatePropertyValue(address(other), type(uint).max);
        assertEq(other.getValue(), type(uint).max);

        vm.warp(block.timestamp + 365 days);
        vm.expectRevert("Value decrease exceeds 50%");
        pool.updatePropertyValue(address(other), type(uint).max / 2);
        pool.updatePropertyValue(address(other), value);
        assertEq(other.getValue(), value);
    }


    function test_ownershipAndUnchangedValueDoNotBypassInterval() public {

        vm.warp(property.deployedAt() + 365 days);
        pool.updatePropertyValue(address(property), INITIAL_SUPPLY);
        pool.transferOwnership(alice);
        vm.prank(alice);
        vm.expectRevert("Value update too early");
        pool.updatePropertyValue(address(property), 2 * INITIAL_SUPPLY);

        vm.prank(address(pool));
        vm.expectRevert("Value update too early");
        property.updateValue(2 * INITIAL_SUPPLY);
    }


    function testFuzz_validAnnualUpdateKeepsTAGInSync(uint value) public {

        value = bound(value, INITIAL_SUPPLY / 2, INITIAL_SUPPLY * 2);
        vm.prank(alice);
        pool.propertyToTAG(address(property), INITIAL_SUPPLY / 7, 0);
        uint depositedValue = INITIAL_SUPPLY / 7;
        vm.warp(property.deployedAt() + 365 days);
        pool.updatePropertyValue(address(property), value);
        assertEq(tag.getValue(), INITIAL_SUPPLY + depositedValue * value / INITIAL_SUPPLY);
        assertEq(property.lastValueUpdate(), block.timestamp);
        uint tagValue = tag.getValue();
        vm.expectRevert("Value update too early");
        pool.updatePropertyValue(address(property), value);
        assertEq(tag.getValue(), tagValue);
    }
}
