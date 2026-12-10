// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {ConversionPool} from "../src/ConversionPool.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG} from "../src/Tokens/TAG.sol";


contract ConversionPoolSepoliaTest is Test {

    function test_roundTripOnSepoliaFork() public {

        if (block.chainid != 11155111) vm.skip(true);

        ConversionPool pool = ConversionPool(0x6f4de692A7375dc14D12BA636bE567a6F93844a2);
        Property property = Property(0x138fEFEa7Ad3393987b4898aa5aE0F10357e178f);
        TAG tag = TAG(0xd3A6790BA272932171F394cBee947e00eeF8DC10);
        address recipient = 0xF692ff3297BC7f9a9D6b20Df10EE7dE97af5F492;

        assertEq(tag.pool(), address(pool));
        assertEq(property.pool(), address(pool));
        assertEq(tag.totalSupply(), 0);
        uint startBalance = property.balanceOf(recipient);

        vm.startPrank(recipient);
        property.approve(address(pool), 42e6);
        pool.propertyToTAG(address(property), 42e6, 1e6);
        assertEq(tag.balanceOf(recipient), 1e6);
        assertEq(tag.allowance(recipient, address(pool)), 0);
        pool.TAGtoProperty(address(property), 1e6, 42e6);
        vm.stopPrank();

        assertEq(property.balanceOf(recipient), startBalance);
        assertEq(pool.depositedProperties(address(property)), 0);
        assertEq(tag.totalSupply(), 0);
        assertEq(tag.getValue(), 0);
    }
}
