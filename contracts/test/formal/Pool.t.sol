// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {IPropertyMintCall} from "../helpers/PropertyMintCall.sol";

import {deployConversionPool} from "../helpers/PoolProxy.sol";

import {Test} from "forge-std/Test.sol";
import {Property} from "../../src/Tokens/Property.sol";
import {TAG} from "../../src/Tokens/TAG.sol";
import {ConversionPool} from "../../src/ConversionPool.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

import {BackedTAG} from "../helpers/BackedTAG.sol";

contract PoolFormal is Test, BackedTAG {
    Property internal property;
    Property internal backing;
    TAG internal tag;
    ConversionPool internal pool;
    uint internal constant supply = 21_000_000 * 10**6;
    address internal constant trader = address(0xB0B);

    function setUp() public {
        vm.warp(1);
        property = new Property("Property", "P", "ITA03A", address(this), address(this), supply);
        tag = new TAG(address(this), "ITA03A");
        pool = deployConversionPool(address(tag), address(this), "ITA03A");
        tag.setPool(address(pool));
        backing = fundTAG(pool, supply);
        pool.addAllowedProperty(address(property));
        property.setPool(address(pool));
        property.approve(address(pool), type(uint).max);
    }

    function covered() internal view {
        assert(backing.balanceOf(address(pool)) >= pool.depositedProperties(address(backing)));
        assert(property.balanceOf(address(pool)) >= pool.depositedProperties(address(property)));
        assert(tag.getValue() ==
            Math.mulDiv(pool.depositedProperties(address(backing)), backing.getValue(), backing.totalSupply()) +
            Math.mulDiv(pool.depositedProperties(address(property)), property.getValue(), property.totalSupply()));
        assert(tag.balanceOf(address(pool)) == 0);
    }

    function test_conversionDeposit(uint amount) public {
        vm.assume(amount > 0 && amount <= supply);
        pool.propertyToTAG(address(property), amount, 0);
        assert(pool.depositedProperties(address(property)) == amount);
        assert(property.balanceOf(address(pool)) == amount);
        assert(tag.totalSupply() == supply + amount);
        assert(tag.getValue() == supply + amount);
        assert(tag.balanceOf(address(this)) == supply + amount);
        covered();
    }

    function test_conversionRedeem(uint deposit, uint amount) public {
        vm.assume(deposit > 0 && deposit <= supply);
        vm.assume(amount > 0 && amount <= deposit);
        pool.propertyToTAG(address(property), deposit, 0);
        pool.TAGtoProperty(address(property), amount, amount);
        assert(pool.depositedProperties(address(property)) == deposit - amount);
        assert(property.balanceOf(address(pool)) == deposit - amount);
        assert(tag.totalSupply() == supply + deposit - amount);
        assert(tag.getValue() == supply + deposit - amount);
        covered();
    }

    function test_depositAfterValuationZero(uint value) public {
        // Given value >= supply/2 and amount > 0, collateral is zero exactly
        // when amount == 1 and value < supply. The positive test covers the
        // complement, so the pair covers every input of the original test.
        vm.assume(value >= supply / 2 && value < supply);
        // In this range the helper always performs exactly one annual update.
        vm.warp(property.lastValueUpdate() + property.YEAR());
        pool.updatePropertyValue(address(property), value);
        vm.expectRevert("TAG amount must be > 0");
        pool.propertyToTAG(address(property), 1, 0);
        assert(pool.depositedProperties(address(property)) == 0);
        assert(tag.totalSupply() == supply);
    }

    function test_depositAfterValuationPositive(uint value, uint amount) public {
        vm.assume(value >= supply / 2 && value <= supply * 2);
        vm.assume(amount > 0 && amount <= supply);
        // The admitted bounds make amount * value < 2**256, so this is
        // exactly the same floor quotient as Math.mulDiv in the pool.
        uint collateral = amount * value / supply;
        vm.assume(collateral > 0);
        vm.warp(property.lastValueUpdate() + property.YEAR());
        pool.updatePropertyValue(address(property), value);
        pool.propertyToTAG(address(property), amount, 0);
        assert(tag.totalSupply() == supply + collateral);
        assert(tag.getValue() == supply + collateral);
        assert(tag.balanceOf(address(this)) == supply + collateral);
        assert(pool.depositedProperties(address(property)) == amount);
        covered();
    }

    function test_splitDepositsTrackAggregateCollateral() public {
        revalueProperty(pool, property, supply * 3 / 2);
        pool.propertyToTAG(address(property), 1, 0);
        pool.propertyToTAG(address(property), 1, 0);
        assert(tag.totalSupply() == supply + 2);
        assert(tag.getValue() == supply + 3);
        assert(pool.depositedProperties(address(property)) == 2);

        revalueProperty(pool, property, supply * 3 / 4);
        assert(tag.totalSupply() == supply + 2);
        assert(tag.getValue() == supply + 1);
        assert(tag.getValue() == supply + Math.mulDiv(2, property.getValue(), property.totalSupply()));
        covered();
    }

    function test_rejectedMintPreservesRegisteredCollateral(uint amount) public {
        pool.propertyToTAG(address(property), 1000, 0);
        uint oldValue = tag.getValue();
        uint oldSupply = tag.totalSupply();
        vm.warp(block.timestamp + property.YEAR());
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(address(this), amount);
        assert(property.totalSupply() == supply);
        assert(pool.depositedProperties(address(property)) == 1000);
        assert(tag.getValue() == oldValue);
        assert(tag.totalSupply() == oldSupply);
        covered();
    }

    function test_twoPropertiesKeepIndependentCollateralValues() public {
        pool.propertyToTAG(address(property), 1000, 0);
        revalueProperty(pool, backing, supply * 2);
        revalueProperty(pool, property, supply / 2);

        uint backingValue = Math.mulDiv(
            pool.depositedProperties(address(backing)), backing.getValue(), backing.totalSupply()
        );
        uint propertyValue = Math.mulDiv(
            pool.depositedProperties(address(property)), property.getValue(), property.totalSupply()
        );
        assert(backingValue == supply * 2);
        assert(propertyValue == 500);
        assert(tag.getValue() == backingValue + propertyValue);
        assert(tag.totalSupply() == supply + 1000);
        covered();
    }

    function test_fullRedemptionCannotSeizeOtherProperty() public {
        pool.propertyToTAG(address(property), 1000, 0);
        uint oldValue = tag.getValue();
        uint oldSupply = tag.totalSupply();

        vm.expectRevert("Insufficient deposited property");
        pool.TAGtoProperty(address(property), oldSupply, 0);

        assert(tag.getValue() == oldValue);
        assert(tag.totalSupply() == oldSupply);
        assert(pool.depositedProperties(address(backing)) == supply);
        assert(pool.depositedProperties(address(property)) == 1000);
        covered();
    }

    function test_redeemAfterValuation(uint value) public {
        vm.assume(value >= supply / 2 && value <= supply * 2);
        pool.propertyToTAG(address(property), 1000, 0);
        revalueProperty(pool, property, value);
        uint revaluedTAG = tag.getValue();
        uint redeemedValue = Math.mulDiv(1000, revaluedTAG, tag.totalSupply());
        uint released = Math.mulDiv(redeemedValue, supply, value);
        if (released == 0 || released > 1000) {
            vm.expectRevert();
            pool.TAGtoProperty(address(property), 1000, 0);
            assert(tag.totalSupply() == supply + 1000);
            assert(pool.depositedProperties(address(property)) == 1000);
        } else {
            pool.TAGtoProperty(address(property), 1000, released);
            assert(tag.totalSupply() == supply);
            assert(tag.getValue() == supply + Math.mulDiv(1000 - released, value, supply));
            assert(revaluedTAG - tag.getValue() <= redeemedValue);
            assert(pool.depositedProperties(address(property)) == 1000 - released);
            assert(property.balanceOf(address(pool)) == 1000 - released);
        }
        covered();
    }

    function test_redemptionBeyondDeposit(uint amount) public {
        vm.assume(amount > 1000 && amount <= supply);
        pool.propertyToTAG(address(property), 1000, 0);
        vm.expectRevert("Insufficient deposited property");
        pool.TAGtoProperty(address(property), amount, 0);
        assert(pool.depositedProperties(address(property)) == 1000);
        assert(tag.totalSupply() == supply + 1000);
    }

    function test_redemptionMinimumRollback(uint minimum) public {
        vm.assume(minimum > 1000);
        pool.propertyToTAG(address(property), 1000, 0);
        vm.expectRevert("Insufficient output amount");
        pool.TAGtoProperty(address(property), 1000, minimum);
        assert(pool.depositedProperties(address(property)) == 1000);
        assert(tag.totalSupply() == supply + 1000);
    }

    function test_whitelistUnauthorized(address caller, address candidate) public {
        vm.assume(caller != address(this));
        bool previouslyAllowed = pool.allowedProperties(candidate);
        vm.prank(caller);
        // ProxyAdmin is denied by the transparent proxy; other callers reach Ownable.
        vm.expectRevert();
        pool.addAllowedProperty(candidate);
        assert(pool.allowedProperties(candidate) == previouslyAllowed);
    }

    function test_whitelistUnauthorizedPreservesBothStates() public {
        assert(pool.allowedProperties(address(property)));
        assert(!pool.allowedProperties(trader));
        test_whitelistUnauthorized(trader, address(property));
        test_whitelistUnauthorized(trader, trader);
    }
}
