// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {deployPool} from "../helpers/PoolProxy.sol";
import {Test} from "forge-std/Test.sol";
import {Property} from "../../src/Tokens/Property.sol";
import {TAG} from "../../src/Tokens/TAG.sol";
import {LiquidityPool} from "../../verification/legacy/liquidityPool.sol";

/// @dev Witness dal deploy: nessun mint/burn impersonando il pool.
import {BackedTAG} from "../helpers/BackedTAG.sol";

contract DepletionFormal is Test, BackedTAG {
    function test_fullRedemptionAfterRevaluation() public {
        vm.warp(1);
        uint supply = 21_000_000 * 10**6;
        Property quote = new Property("Quote", "Q", "ITA03A", address(this), address(this), supply);
        Property property = new Property("Property", "P", "ITA03A", address(this), address(this), supply);
        TAG tag = new TAG(address(this), "ITA03A");
        LiquidityPool pool = deployPool(address(quote), address(tag), address(this));
        tag.setPool(address(pool));
        pool.addAllowedProperty(address(property));
        property.setPool(address(pool));
        property.approve(address(pool), type(uint).max);
        pool.propertyToTAG(address(property), 100);
        revalueProperty(pool, property, 2 * supply);
        pool.TAGtoProperty(address(property), 100, 100);
        assert(tag.totalSupply() == 0 && tag.getValue() == 0);
        assert(pool.depositedProperties(address(property)) == 0);
        assert(property.balanceOf(address(pool)) == 0);
        pool.propertyToTAG(address(property), 100);
        assert(pool.depositedProperties(address(property)) == 100);
        assert(tag.totalSupply() == 200 && tag.getValue() == 200);
    }
}
