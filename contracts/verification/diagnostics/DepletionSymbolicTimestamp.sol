// SPDX-License-Identifier: MIT
pragma solidity ^0.8.37;
import {Test} from "forge-std/Test.sol";
import {Property} from "../../src/Tokens/Property.sol";
import {TAG} from "../../src/Tokens/TAG.sol";
import {LiquidityPool} from "../../src/liquidityPool.sol";

/// @dev Witness dal deploy: nessun mint/burn impersonando il pool.
contract DepletionFormal is Test {
    function test_fullRedemptionLeavesUnusableCollateral() public {
        uint supply = 21_000_000 * 10**6;
        Property quote = new Property("Quote", "Q", address(this), address(this), supply);
        Property property = new Property("Property", "P", address(this), address(this), supply);
        TAG tag = new TAG(address(this), address(this), 1, 1);
        LiquidityPool pool = new LiquidityPool(address(quote), address(tag));
        tag.setPool(address(pool));
        pool.addAllowedProperty(address(property));
        property.approve(address(pool), type(uint).max);
        pool.propertyToTAG(address(property), 100);
        property.updateValue(2 * supply);
        pool.TAGtoProperty(address(property), 101, 50);
        assert(tag.totalSupply() == 0 && tag.getValue() == 0);
        assert(pool.depositedProperties(address(property)) == 50);
        assert(property.balanceOf(address(pool)) == 50);
        vm.expectRevert(abi.encodeWithSignature("Panic(uint256)", 0x12));
        pool.propertyToTAG(address(property), 100);
        assert(pool.depositedProperties(address(property)) == 50);
    }
}
