// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {IPropertyMintCall} from "./helpers/PropertyMintCall.sol";

import {deployPool} from "./helpers/PoolProxy.sol";

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG} from "../src/Tokens/TAG.sol";
import {LiquidityPool} from "../verification/legacy/liquidityPool.sol";


import {BackedTAG} from "./helpers/BackedTAG.sol";

contract TokensTest is Test, BackedTAG {

    Property property;
    TAG tag;
    LiquidityPool pool;
    address user = address(0x1234);
    uint constant UNIT = 10**6;

    function setUp() public {

        property = new Property("Property", "PROP", "ITA03A", address(this), address(this), 210_000_000 * UNIT);
        tag = new TAG(address(this), "ITA03A");
        pool = deployPool(address(new Property("Quote", "QUOTE", "ITA03A", address(this), address(this), 21_000_000 * UNIT)), address(tag), address(this));
        tag.setPool(address(pool));
        fundTAG(tag, pool, 50_000 * UNIT, 100_000 * UNIT, address(this));
        pool.addAllowedProperty(address(property));
        property.setPool(address(pool));
    }


    function test_initialStateAndERC20() public {

        assertEq(property.decimals(), 6);
        assertEq(tag.decimals(), 6);
        assertEq(property.totalSupply(), 21_000_000 * UNIT);
        assertEq(property.INITIAL_SUPPLY(), 21_000_000 * UNIT);
        assertEq(property.balanceOf(address(this)), property.totalSupply());
        assertEq(tag.totalSupply(), 50_000 * UNIT);
        assertEq(tag.balanceOf(address(this)), tag.totalSupply());

        property.approve(user, 2 * UNIT);
        vm.prank(user);
        property.transferFrom(address(this), user, 2 * UNIT);
        assertEq(property.allowance(address(this), user), 0);
        assertEq(property.balanceOf(user), 2 * UNIT);

        tag.transfer(user, UNIT);
        vm.prank(user);
        tag.approve(address(this), UNIT);
        tag.transferFrom(user, address(this), UNIT);
        assertEq(tag.balanceOf(user), 0);
    }


    function test_noMintAtAnnualBoundaries() public {

        uint start = property.deployedAt();
        uint[6] memory elapsed = [uint(0), 365 days - 1, 365 days, 730 days, 50 * 365 days, 1000 * 365 days];
        for (uint i; i < elapsed.length; i++) {
            vm.warp(start + elapsed[i]);
            vm.expectRevert();
            IPropertyMintCall(address(property)).mint(user, 1);
            assertEq(property.totalSupply(), 21_000_000 * UNIT);
        }
    }


    function testFuzz_mintAlwaysReverts(uint amount, uint64 elapsed, address recipient) public {

        vm.warp(property.deployedAt() + uint(elapsed));
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(recipient, amount);
        assertEq(property.totalSupply(), 21_000_000 * UNIT);
        assertEq(property.balanceOf(address(this)), property.totalSupply());
        assertEq(property.getValue(), 210_000_000 * UNIT);
    }


    function testFuzz_linkedAndStandaloneSupplyIsFixed(uint amount, bool linked) public {

        Property token = linked ? property
            : new Property("Standalone", "PROP", "ITA03A", address(this), user, 210_000_000 * UNIT);
        vm.warp(token.deployedAt() + 1000 * 365 days);
        vm.expectRevert();
        IPropertyMintCall(address(token)).mint(user, amount);
        assertEq(token.totalSupply(), 21_000_000 * UNIT);
    }


    function test_entireSupplyAssignedToRecipientAtDeploy() public {

        Property token = new Property("House", "HOUSE", "ITA03A", address(this), user, 1);
        assertEq(token.totalSupply(), 21_000_000 * UNIT);
        assertEq(token.balanceOf(user), token.totalSupply());
        assertEq(token.balanceOf(address(this)), 0);
    }


    function test_ownershipTransferCannotEnableMint() public {

        property.transferOwnership(user);
        vm.prank(user);
        property.acceptOwnership();
        vm.prank(user);
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(user, 1);
        assertEq(property.totalSupply(), 21_000_000 * UNIT);
    }


    function test_propertyPermissionsAndOwnership() public {

        vm.startPrank(user);
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(user, 1);
        vm.expectRevert("Caller must be pool");
        property.updateValue(1);
        vm.stopPrank();

        property.transferOwnership(user);
        assertEq(property.owner(), address(this));
        vm.prank(user);
        property.acceptOwnership();
        assertEq(property.owner(), user);
        revalueProperty(pool, property, 100 * UNIT);
        assertEq(property.getValue(), 100 * UNIT);

        vm.expectRevert("Caller must be pool");
        property.updateValue(1);
    }


    function test_invalidPropertyInputs() public {

        vm.expectRevert("Recipient must not be zero");
        new Property("P", "P", "ITA03A", address(this), address(0), 1);
        vm.expectRevert("Property value must be > 0");
        new Property("P", "P", "ITA03A", address(this), user, 0);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableInvalidOwner.selector, address(0)));
        new Property("P", "P", "ITA03A", address(0), user, 1);
        vm.prank(address(pool));
        vm.expectRevert("Property value must be > 0");
        property.updateValue(0);
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(address(0), 1);
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(user, 0);
    }


    function test_invalidTAGInputsAndPool() public {

        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableInvalidOwner.selector, address(0)));
        new TAG(address(0), "ITA03A");

        TAG other = new TAG(address(this), "ITA03A");
        assertEq(other.totalSupply(), 0);
        assertEq(other.getValue(), 0);
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, user));
        other.setPool(address(pool));
        vm.expectRevert("Pool must not be zero");
        other.setPool(address(0));
        vm.expectRevert("Pool must be contract");
        other.setPool(user);
        vm.expectRevert("Pool TAG mismatch");
        other.setPool(address(pool));
        vm.expectRevert();
        other.setPool(address(property));
        assertEq(other.pool(), address(0));
        vm.expectRevert("Pool already set");
        tag.setPool(address(pool));
    }


    function test_TAGPermissionsAndOwnership() public {

        for (uint i; i < 2; i++) {
            vm.startPrank(i == 0 ? address(this) : user);
            vm.expectRevert("Caller must be pool");
            tag.mint(user, 1);
            vm.expectRevert("Caller must be pool");
            tag.burn(address(this), 1);
            vm.expectRevert("Caller must be pool");
            tag.updateValue(0);
            vm.stopPrank();
        }

        tag.transferOwnership(user);
        assertEq(tag.owner(), address(this));
        vm.prank(user);
        tag.acceptOwnership();
        assertEq(tag.owner(), user);
        assertEq(tag.pool(), address(pool));
        vm.prank(user);
        vm.expectRevert("Pool already set");
        tag.setPool(address(pool));

        vm.prank(address(pool));
        tag.updateValue(0);
        assertEq(tag.getValue(), 0);
    }


    function test_realTokenConversions() public {

        property.approve(address(pool), 100 * UNIT);
        pool.propertyToTAG(address(property), 100 * UNIT);

        assertEq(tag.balanceOf(address(this)), 50_499 * UNIT);
        assertEq(tag.totalSupply(), 50_500 * UNIT);
        assertEq(tag.getValue(), 101_000 * UNIT);
        assertEq(pool.reserveTAG(), UNIT);
        assertEq(pool.depositedProperties(address(property)), 100 * UNIT);

        // L'allowance copre soltanto la fee; il burn non la consuma.
        tag.approve(address(pool), UNIT);
        pool.TAGtoProperty(address(property), 500 * UNIT, 99_800_000);

        assertEq(tag.balanceOf(address(this)), 49_999 * UNIT);
        assertEq(tag.totalSupply(), 50_001 * UNIT);
        assertEq(tag.getValue(), 100_002 * UNIT);
        assertEq(tag.allowance(address(this), address(pool)), 0);
        assertEq(pool.reserveTAG(), 2 * UNIT);
        assertEq(property.balanceOf(address(pool)), 200_000);
        assertEq(pool.depositedProperties(address(property)), 200_000);
    }


    function test_conversionRollbackAndRounding() public {

        property.approve(address(pool), 100 * UNIT);
        pool.propertyToTAG(address(property), 100 * UNIT);
        tag.approve(address(pool), UNIT);

        vm.expectRevert("Insufficient output amount");
        pool.TAGtoProperty(address(property), 500 * UNIT, 100 * UNIT);
        vm.expectRevert("Insufficient deposited property");
        pool.TAGtoProperty(address(property), 1000 * UNIT, 0);

        assertEq(pool.reserveTAG(), UNIT);
        assertEq(tag.totalSupply(), 50_500 * UNIT);
        assertEq(tag.getValue(), 101_000 * UNIT);
        assertEq(property.balanceOf(address(pool)), 100 * UNIT);

        // 6 unità minime TAG valgono 12 unità USD: si riceve 1 unità Property.
        pool.TAGtoProperty(address(property), 6, 1);
        assertEq(property.balanceOf(address(pool)), 100 * UNIT - 1);
        assertEq(tag.totalSupply(), 50_500 * UNIT - 6);
        // Il token restituito vale 10: le altre 2 unità USD restano nel collaterale.
        assertEq(tag.getValue(), 101_000 * UNIT - 10);
    }


    function test_failedBurnRollsBackFeeAndAccounting() public {

        property.approve(address(pool), 100 * UNIT);
        pool.propertyToTAG(address(property), 100 * UNIT);
        tag.transfer(user, UNIT);
        vm.startPrank(user);
        tag.approve(address(pool), UNIT);
        vm.expectRevert();
        pool.TAGtoProperty(address(property), 500 * UNIT, 0);
        vm.stopPrank();

        assertEq(tag.balanceOf(user), UNIT);
        assertEq(tag.allowance(user, address(pool)), UNIT);
        assertEq(pool.reserveTAG(), UNIT);
        assertEq(tag.balanceOf(address(pool)), UNIT);
        assertEq(tag.totalSupply(), 50_500 * UNIT);
        assertEq(tag.getValue(), 101_000 * UNIT);
        assertEq(pool.depositedProperties(address(property)), 100 * UNIT);
    }
}
