// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {deployConversionPool} from "../../helpers/PoolProxy.sol";
import {Test} from "forge-std/Test.sol";
import {ConversionPropertyToken} from "../../helpers/ConversionPropertyToken.sol";
import {ConversionPool} from "../../../src/ConversionPool.sol";
import {TAG} from "../../../src/Tokens/TAG.sol";

contract TokenFailuresFormal is Test {

    ConversionPropertyToken internal property;
    TAG internal tag;
    ConversionPool internal pool;


    function setUp() public {

        property = new ConversionPropertyToken();
        tag = new TAG(address(this), "ITA03A");
        pool = deployConversionPool(address(tag), address(this), "ITA03A");
        tag.setPool(address(pool));
        pool.addAllowedProperty(address(property));
        property.setPool(address(pool));
        property.approve(address(pool), 10000);
    }


    function unchanged() internal view {

        assert(pool.depositedProperties(address(property)) == 0);
        assert(property.balanceOf(address(this)) == 10000);
        assert(property.balanceOf(address(pool)) == 0);
        assert(property.allowance(address(this), address(pool)) == 10000);
        assert(tag.totalSupply() == 0 && tag.getValue() == 0);
    }


    function test_transferRollback(uint mode) public {

        vm.assume(mode >= 1 && mode <= 4);
        property.setMode(mode);
        vm.expectRevert();
        pool.propertyToTAG(address(property), 2000, 2000);
        unchanged();
    }


    function test_emptyReturn() public {

        property.setMode(5);
        pool.propertyToTAG(address(property), 2000, 2000);
        assert(pool.depositedProperties(address(property)) == 2000);
        assert(property.balanceOf(address(pool)) == 2000);
        assert(tag.balanceOf(address(this)) == 2000);
        assert(tag.totalSupply() == 2000 && tag.getValue() == 2000);
    }


    function test_reentrantRollback(bool redeem) public {

        bytes memory data = redeem
            ? abi.encodeCall(pool.TAGtoProperty, (address(property), 1, 0))
            : abi.encodeCall(pool.propertyToTAG, (address(property), 1, 0));
        property.setCallback(address(pool), data);
        vm.expectRevert(abi.encodeWithSignature("ReentrancyGuardReentrantCall()"));
        pool.propertyToTAG(address(property), 2000, 2000);
        unchanged();
    }
}
