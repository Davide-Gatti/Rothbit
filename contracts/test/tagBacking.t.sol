// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {deployPool} from "./helpers/PoolProxy.sol";

import {Test} from "forge-std/Test.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG} from "../src/Tokens/TAG.sol";
import {LiquidityPool} from "../verification/legacy/liquidityPool.sol";

import {BackedTAG} from "./helpers/BackedTAG.sol";

contract TAGBackingTest is Test, BackedTAG {

    Property property;
    Property quote;
    TAG tag;
    LiquidityPool pool;

    address alice = address(0xA11CE);
    address bob = address(0xB0B);
    uint constant SUPPLY = 21_000_000 * 10**6;


    function setUp() public {

        property = new Property("Property", "PROP", "ITA03A", address(this), alice, SUPPLY);
        quote = new Property("Quote", "QUOTE", "ITA03A", address(this), alice, SUPPLY);
        tag = new TAG(address(this), "ITA03A");
        pool = deployPool(address(quote), address(tag), address(this));

        tag.setPool(address(pool));
        pool.addAllowedProperty(address(property));
        property.setPool(address(pool));

        vm.startPrank(alice);
        property.approve(address(pool), type(uint).max);
        quote.approve(address(pool), type(uint).max);
        tag.approve(address(pool), type(uint).max);
        vm.stopPrank();
    }


    function test_deployHasNoUnbackedTAG() public {

        assertEq(tag.totalSupply(), 0);
        assertEq(tag.getValue(), 0);
        assertEq(tag.balanceOf(address(this)), 0);
        assertEq(tag.balanceOf(alice), 0);
        vm.expectRevert("Caller must be pool");
        tag.mint(address(this), 1000);
    }


    function test_firstDepositAndLiquidity() public {

        vm.startPrank(alice);
        pool.propertyToTAG(address(property), 1e12);

        assertEq(tag.totalSupply(), 1e12);
        assertEq(tag.getValue(), 1e12);
        assertEq(tag.balanceOf(alice), 1e12);
        assertEq(pool.depositedProperties(address(property)), 1e12);
        assertEq(property.balanceOf(address(pool)), 1e12);
        assertEq(pool.reserveTAG(), 0);

        pool.addLiquidity(1e11, 1e11, 1e11 - 1000);
        vm.stopPrank();
        assertEq(pool.reserveTAG(), 1e11);
        assertEq(pool.reserveUSDT(), 1e11);
    }


    function test_secondDepositorCannotBlockStartup() public {

        vm.startPrank(alice);
        pool.propertyToTAG(address(property), 1e12);
        assertTrue(property.transfer(bob, 1000));
        vm.stopPrank();

        vm.startPrank(bob);
        property.approve(address(pool), 1000);
        pool.propertyToTAG(address(property), 1000);
        vm.stopPrank();
        assertEq(pool.reserveTAG(), 2);
        assertEq(pool.totalLiquidity(), 0);

        vm.prank(alice);
        pool.addLiquidity(1e11, 1e11, 1e11 - 1000);
        assertEq(pool.reserveUSDT(), 1e11);
        assertEq(pool.reserveTAG(), 1e11 + 2);
        assertEq(pool.liquidity(alice), 1e11 - 1000);
        assertEq(pool.totalLiquidity(), 1e11);
    }


    function test_ownerCannotRedeemOtherUsersCollateralWithoutTAG() public {

        vm.prank(alice);
        pool.propertyToTAG(address(property), 1_000_000);
        tag.approve(address(pool), type(uint).max);
        vm.expectRevert();
        pool.TAGtoProperty(address(property), 1_000_000, 1);
        assertEq(pool.depositedProperties(address(property)), 1_000_000);
        assertEq(tag.balanceOf(alice), 1_000_000);
        assertEq(property.balanceOf(address(this)), 0);
    }


    function test_nextDepositUsesCurrentPriceAndFee() public {

        vm.prank(alice);
        pool.propertyToTAG(address(property), 1e6);
        revalueProperty(pool, property, SUPPLY * 2);
        vm.startPrank(alice);
        assertTrue(property.transfer(bob, 1e6));
        vm.stopPrank();
        vm.startPrank(bob);
        property.approve(address(pool), 1e6);
        pool.propertyToTAG(address(property), 1e6);
        vm.stopPrank();

        assertEq(tag.totalSupply(), 2e6);
        assertEq(tag.getValue(), 4e6);
        assertEq(tag.balanceOf(bob), 998_000);
        assertEq(pool.reserveTAG(), 2000);
        assertEq(property.balanceOf(address(pool)), 2e6);
    }


    function testFuzz_firstDepositBackedAtNonUnitPrice(uint value, uint amount) public {

        value = bound(value, SUPPLY / 2, SUPPLY * 5);
        amount = bound(amount, 2, SUPPLY);
        revalueProperty(pool, property, value);
        vm.prank(alice);
        pool.propertyToTAG(address(property), amount);

        uint collateral = Math.mulDiv(amount, value, SUPPLY);
        assertEq(tag.totalSupply(), collateral);
        assertEq(tag.getValue(), collateral);
        assertEq(tag.balanceOf(alice), collateral);
        assertEq(property.balanceOf(address(pool)), amount);
        assertEq(pool.depositedProperties(address(property)), amount);
    }


    function test_failedFirstDepositCreatesNoTAG() public {

        vm.prank(alice);
        property.approve(address(pool), 0);
        vm.prank(alice);
        vm.expectRevert();
        pool.propertyToTAG(address(property), 1000);
        assertEq(tag.totalSupply(), 0);
        assertEq(tag.getValue(), 0);
        assertEq(pool.depositedProperties(address(property)), 0);
        assertEq(property.balanceOf(address(pool)), 0);
    }


    function test_zeroRoundedCollateralCreatesNoTAG() public {

        revalueProperty(pool, property, 1);
        vm.prank(alice);
        vm.expectRevert("TAG amount must be > 0");
        pool.propertyToTAG(address(property), 1);
        assertEq(tag.totalSupply(), 0);
        assertEq(tag.getValue(), 0);
    }


    function test_completeRedemptionAndRestart() public {

        vm.startPrank(alice);
        pool.propertyToTAG(address(property), 100);
        pool.TAGtoProperty(address(property), 100, 100);
        assertEq(tag.totalSupply(), 0);
        assertEq(tag.getValue(), 0);
        assertEq(pool.depositedProperties(address(property)), 0);

        pool.propertyToTAG(address(property), 200);
        vm.stopPrank();
        assertEq(tag.totalSupply(), 200);
        assertEq(tag.getValue(), 200);
        assertEq(pool.depositedProperties(address(property)), 200);
    }
}
