// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {deployPool} from "../helpers/PoolProxy.sol";

import {Test} from "forge-std/Test.sol";
import {TAG} from "../../src/Tokens/TAG.sol";
import {LiquidityPool} from "../../verification/legacy/liquidityPool.sol";
import {LiquidityToken} from "./liquidityOperations.t.sol";

contract TAGBackingAdversarialTest is Test {

    function test_inexactFirstDepositCannotCreateTAG() public {

        LiquidityToken property = new LiquidityToken(6);
        LiquidityToken quote = new LiquidityToken(6);
        TAG tag = new TAG(address(this), "ITA03A");
        LiquidityPool pool = deployPool(address(quote), address(tag), address(this));

        tag.setPool(address(pool));
        pool.addAllowedProperty(address(property));
        property.setPool(address(pool));
        property.mint(address(this), 1000);
        property.updateValue(1000);
        property.approve(address(pool), 1000);
        property.setModes(3, 0);

        vm.expectRevert("Unexpected property receipt");
        pool.propertyToTAG(address(property), 1000);

        assertEq(tag.totalSupply(), 0);
        assertEq(tag.getValue(), 0);
        assertEq(pool.depositedProperties(address(property)), 0);
        assertEq(property.balanceOf(address(pool)), 0);
        assertEq(property.balanceOf(address(this)), 1000);
        assertEq(property.allowance(address(this), address(pool)), 1000);
    }


    function test_failedTAGMintRollsBackFirstDeposit() public {

        LiquidityToken property = new LiquidityToken(6);
        LiquidityToken quote = new LiquidityToken(6);
        LiquidityToken tag = new LiquidityToken(6);
        LiquidityPool pool = deployPool(address(quote), address(tag), address(this));

        pool.addAllowedProperty(address(property));
        property.setPool(address(pool));
        property.mint(address(this), 1000);
        property.updateValue(1000);
        property.approve(address(pool), 1000);
        tag.setSupplyModes(1, 0);

        vm.expectRevert("Unexpected TAG mint");
        pool.propertyToTAG(address(property), 1000);

        assertEq(tag.totalSupply(), 0);
        assertEq(tag.getValue(), 0);
        assertEq(pool.depositedProperties(address(property)), 0);
        assertEq(property.balanceOf(address(pool)), 0);
        assertEq(property.balanceOf(address(this)), 1000);
    }
}
