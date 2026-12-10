// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ConversionPool} from "../src/ConversionPool.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG} from "../src/Tokens/TAG.sol";


contract ConversionPoolTest is Test {

    ConversionPool pool;
    TAG tag;
    Property property;
    uint constant UNIT = 1e6;
    uint constant VALUE = 21_000_000 * UNIT;


    function setUp() public {

        tag = new TAG(address(this), "ITA03A");
        pool = ConversionPool(address(new TransparentUpgradeableProxy(
            address(new ConversionPool()),
            address(this),
            abi.encodeCall(ConversionPool.initialize, (address(tag), address(this), "ITA03A"))
        )));
        tag.setPool(address(pool));
        property = new Property("Property", "PROP", "ITA03A", address(this), address(this), VALUE);
        pool.addAllowedProperty(address(property));
        property.setPool(address(pool));
        property.approve(address(pool), 10 * UNIT);
    }


    function test_convertsBothWaysWithoutFeeOrTAGApproval() public {

        pool.propertyToTAG(address(property), 3 * UNIT, 3 * UNIT);
        pool.propertyToTAG(address(property), 2 * UNIT, 2 * UNIT);

        assertEq(tag.balanceOf(address(this)), 5 * UNIT);
        assertEq(tag.balanceOf(address(pool)), 0);
        assertEq(tag.allowance(address(this), address(pool)), 0);
        assertEq(tag.getValue(), 5 * UNIT);

        pool.TAGtoProperty(address(property), 2 * UNIT, 2 * UNIT);
        assertEq(pool.depositedProperties(address(property)), 3 * UNIT);
        pool.TAGtoProperty(address(property), 3 * UNIT, 3 * UNIT);
        assertEq(property.balanceOf(address(this)), VALUE);
        assertEq(pool.depositedProperties(address(property)), 0);
        assertEq(tag.getValue(), 0);
        assertEq(tag.totalSupply(), 0);

        pool.propertyToTAG(address(property), UNIT, UNIT);
        assertEq(tag.balanceOf(address(this)), UNIT);
    }


    function test_minimumOutputsRevertWithoutChangingBacking() public {

        vm.expectRevert("Insufficient output amount");
        pool.propertyToTAG(address(property), UNIT, UNIT + 1);
        assertEq(property.allowance(address(this), address(pool)), 10 * UNIT);
        assertEq(tag.totalSupply(), 0);

        pool.propertyToTAG(address(property), UNIT, UNIT);
        vm.expectRevert("Insufficient output amount");
        pool.TAGtoProperty(address(property), UNIT, UNIT + 1);
        assertEq(tag.balanceOf(address(this)), UNIT);
        assertEq(tag.getValue(), UNIT);
        assertEq(pool.depositedProperties(address(property)), UNIT);
    }


    function test_revaluationFollowsRegisteredCollateral() public {

        vm.expectRevert("Property address must not be zero");
        pool.updatePropertyValue(address(0), VALUE);

        pool.propertyToTAG(address(property), UNIT, UNIT);
        property.transfer(address(pool), UNIT);
        vm.warp(property.lastValueUpdate() + property.YEAR());
        pool.updatePropertyValue(address(property), 2 * VALUE);

        assertEq(tag.totalSupply(), UNIT);
        assertEq(tag.getValue(), 2 * UNIT);
        assertEq(pool.depositedProperties(address(property)), UNIT);
        pool.TAGtoProperty(address(property), UNIT, UNIT);
        assertEq(tag.getValue(), 0);
        assertEq(property.balanceOf(address(pool)), UNIT);
    }


    function test_rejectsDifferentCategoryAndRemovedSelectors() public {

        Property other = new Property("Other", "OTHER", "ita03a", address(this), address(this), VALUE);
        vm.expectRevert("Property TAG must be the same as pool TAG");
        pool.addAllowedProperty(address(other));

        (bool swap,) = address(pool).call(abi.encodeWithSignature("swap(uint256,bool,uint256)", 1, true, 1));
        (bool liquidity,) = address(pool).call(abi.encodeWithSignature("addLiquidity(uint256,uint256,uint256)", 1, 1, 1));
        (bool reserves,) = address(pool).staticcall(abi.encodeWithSignature("getReserves()"));
        assertFalse(swap || liquidity || reserves);
    }
}
