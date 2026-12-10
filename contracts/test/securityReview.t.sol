// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {IPropertyMintCall} from "./helpers/PropertyMintCall.sol";

import {deployPool} from "./helpers/PoolProxy.sol";

import {Test} from "forge-std/Test.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG} from "../src/Tokens/TAG.sol";
import {LiquidityPool} from "../verification/legacy/liquidityPool.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @notice Regressioni della contabilità e witness degli altri rischi della revisione.
/// Uses production contracts, without storage mutation or simulated tokens.
contract SecurityReviewTest is Test {
    uint constant S = 21_000_000 * 1e6;
    address constant USER = address(0xBEEF);
    TAG tag;
    Property quote;
    LiquidityPool pool;

    function setUp() public {
        quote = new Property("Quote", "Q", "ITA03A", address(this), address(this), S);
        tag = new TAG(address(this), "ITA03A");
        pool = deployPool(address(quote), address(tag), address(this));
        tag.setPool(address(pool));
        quote.approve(address(pool), type(uint).max);
        tag.approve(address(pool), type(uint).max);
    }

    function property(uint value, bool link) internal returns (Property p) {
        p = new Property("Property", "P", "ITA03A", address(this), address(this), value);
        pool.addAllowedProperty(address(p));
        if (link) p.setPool(address(pool));
        p.approve(address(pool), type(uint).max);
    }

    function test_fractionalDepositsKeepConversionsAvailableAfterRevaluation() public {
        Property p = property(S * 3 / 2, true);
        pool.propertyToTAG(address(p), 1);
        pool.propertyToTAG(address(p), 1);
        assertEq(tag.totalSupply(), 2);
        assertEq(tag.getValue(), 3);
        vm.warp(block.timestamp + 365 days);
        pool.updatePropertyValue(address(p), S * 3 / 4);
        assertEq(tag.getValue(), 1);
        assertEq(tag.totalSupply(), 2);
        assertEq(pool.depositedProperties(address(p)), 2);
        pool.TAGtoProperty(address(p), 2, 2);
        assertEq(tag.totalSupply(), 0);
        assertEq(tag.getValue(), 0);
        assertEq(pool.depositedProperties(address(p)), 0);
        pool.propertyToTAG(address(p), S / 100);
        assertEq(tag.getValue(), S * 3 / 400);
    }

    function test_fractionalDepositsAllowRepeatedRevaluation() public {
        Property p = property(S * 19 / 10, true);
        for (uint i; i < 10; ++i) pool.propertyToTAG(address(p), 2);
        assertEq(tag.getValue(), 38);
        vm.warp(block.timestamp + 365 days);
        pool.updatePropertyValue(address(p), S * 19 / 20);
        assertEq(tag.getValue(), 19);
        vm.warp(block.timestamp + 365 days);
        pool.updatePropertyValue(address(p), S * 19 / 40);
        assertEq(tag.getValue(), 9);
        vm.warp(block.timestamp + 365 days);
        pool.updatePropertyValue(address(p), S * 19 / 80);
        assertEq(tag.getValue(), 4);
    }

    function test_partialRedemptionCannotSpendOtherHoldersRounding() public {
        Property p = property(S * 3 / 2, true);
        pool.propertyToTAG(address(p), 2);
        // Tre unità USD registrate. Rimuovere un token ne sottrarrebbe due, non una.
        vm.expectRevert(bytes("Property amount must be > 0"));
        pool.TAGtoProperty(address(p), 1, 0);
        assertEq(tag.getValue(), 3);
        pool.TAGtoProperty(address(p), 2, 1);
        assertEq(tag.getValue(), 1);
        assertEq(tag.totalSupply(), 1);
        pool.TAGtoProperty(address(p), 1, 1);
        assertEq(tag.getValue(), 0);
        assertEq(tag.totalSupply(), 0);
    }

    function test_partialRedemptionAccountsOnlyReleasedCollateral() public {
        Property p = property(S * 3 / 2, true);
        pool.propertyToTAG(address(p), 3);
        // Budget di due unità USD: un token restituito, due rimasti valgono tre.
        pool.TAGtoProperty(address(p), 2, 1);
        assertEq(pool.depositedProperties(address(p)), 2);
        assertEq(tag.getValue(), 3);
        assertEq(tag.totalSupply(), 2);
    }

    function test_lastRedemptionReleasesRegisteredDustAndCanRestart() public {
        Property p = property(S * 3 / 2, true);
        pool.propertyToTAG(address(p), 3);
        p.transfer(address(pool), 7);
        pool.TAGtoProperty(address(p), 4, 3);
        assertEq(tag.getValue(), 0);
        assertEq(tag.totalSupply(), 0);
        assertEq(pool.depositedProperties(address(p)), 0);
        assertEq(p.balanceOf(address(pool)), 7);
        pool.propertyToTAG(address(p), 3);
        assertEq(tag.getValue(), 4);
    }

    function test_zeroValuedResidualCannotCreateValueWithoutTAG() public {
        Property p = property(S, true);
        pool.propertyToTAG(address(p), 1);
        Property other = property(S, true);
        pool.propertyToTAG(address(other), 10);
        vm.warp(block.timestamp + 365 days);
        pool.updatePropertyValue(address(p), S / 2);
        assertEq(tag.getValue(), 10);
        pool.TAGtoProperty(address(other), 11, 10);
        assertEq(tag.totalSupply(), 0);
        assertEq(tag.getValue(), 0);
        assertEq(pool.depositedProperties(address(p)), 1);
        vm.warp(block.timestamp + 365 days);
        vm.expectRevert(bytes("Insufficient collateral precision"));
        pool.updatePropertyValue(address(p), S);
        assertEq(p.getValue(), S / 2);
        pool.propertyToTAG(address(other), 10);
        pool.updatePropertyValue(address(p), S);
        assertEq(tag.getValue(), 11);
    }

    function test_fixedSupplyAndPrecisionLimitRejectChanges() public {
        Property p = property(S, true);
        pool.propertyToTAG(address(p), 1);
        vm.warp(block.timestamp + 365 days);
        vm.expectRevert();
        IPropertyMintCall(address(p)).mint(address(this), 1);
        assertEq(p.totalSupply(), S);
        vm.expectRevert(bytes("Insufficient collateral precision"));
        pool.updatePropertyValue(address(p), S / 2);
        assertEq(p.getValue(), S);
        assertEq(p.lastValueUpdate(), p.deployedAt());
        pool.TAGtoProperty(address(p), 1, 1);
        assertEq(tag.getValue(), 0);
    }

    function testFuzz_splitDepositsAndRevaluationKeepActualBacking(uint amount, uint value) public {
        amount = bound(amount, 10, S / 10);
        value = bound(value, S / 2, 3 * S);
        Property backing = property(S, true);
        pool.propertyToTAG(address(backing), 1000);
        Property p = property(value, true);
        for (uint i; i < 3; ++i) {
            uint previousValue = tag.getValue();
            uint previousSupply = tag.totalSupply();
            pool.propertyToTAG(address(p), amount + i);
            assertEq(tag.getValue(), 1000 + Math.mulDiv(pool.depositedProperties(address(p)), value, S));
            assertGe(tag.getValue() * previousSupply, previousValue * tag.totalSupply());
        }
        p.transfer(address(pool), 17);
        vm.warp(block.timestamp + 365 days);
        vm.expectRevert();
        IPropertyMintCall(address(p)).mint(address(pool), 1);
        pool.updatePropertyValue(address(p), value / 2 + value % 2);
        assertEq(tag.getValue(), 1000 + Math.mulDiv(pool.depositedProperties(address(p)), p.getValue(), p.totalSupply()));
        uint beforeProperty = p.balanceOf(address(this));
        uint beforeTAG = tag.getValue();
        uint budget = Math.mulDiv(5, beforeTAG, tag.totalSupply());
        pool.TAGtoProperty(address(p), 5, 1);
        uint received = p.balanceOf(address(this)) - beforeProperty;
        assertLe(Math.mulDiv(received, p.getValue(), p.totalSupply(), Math.Rounding.Ceil), budget);
        assertLe(beforeTAG - tag.getValue(), budget);
        assertEq(tag.getValue(), 1000 + Math.mulDiv(pool.depositedProperties(address(p)), p.getValue(), p.totalSupply()));
    }

    function testFuzz_fractionalRoundTripCannotIncreasePropertyBalance(uint amount, uint value) public {
        amount = bound(amount, 10, S / 10);
        value = bound(value, S / 2, 3 * S);
        Property p = property(value, true);
        pool.propertyToTAG(address(p), 1000);
        p.transfer(USER, amount);
        vm.startPrank(USER);
        p.approve(address(pool), amount);
        tag.approve(address(pool), type(uint).max);
        pool.propertyToTAG(address(p), amount);
        pool.TAGtoProperty(address(p), tag.balanceOf(USER), 1);
        vm.stopPrank();
        assertLe(p.balanceOf(USER), amount);
        assertEq(tag.getValue(), Math.mulDiv(pool.depositedProperties(address(p)), value, S));
    }

    function test_unlinkedWhitelistedPropertyCannotDepositBeforeLinking() public {

        Property p = property(S, false);

        vm.expectRevert("Property pool mismatch");
        pool.propertyToTAG(address(p), S);

        assertEq(p.balanceOf(address(this)), S);
        assertEq(p.balanceOf(address(pool)), 0);
        assertEq(p.allowance(address(this), address(pool)), type(uint).max);
        assertEq(pool.depositedProperties(address(p)), 0);
        assertEq(pool.reserveTAG(), 0);
        assertEq(tag.totalSupply(), 0);
        assertEq(tag.getValue(), 0);

        p.setPool(address(pool));
        pool.propertyToTAG(address(p), S);
        vm.warp(block.timestamp + 365 days);
        vm.expectRevert();
        IPropertyMintCall(address(p)).mint(address(this), 1);

        uint actualCollateralValue = S * S / p.totalSupply();
        assertEq(tag.getValue(), actualCollateralValue);
        assertEq(tag.getValue(), S);
    }


    function test_propertyLinkedToAnotherPoolCannotDeposit() public {

        Property p = property(S, false);
        TAG otherTAG = new TAG(address(this), "ITA03A");
        LiquidityPool other = deployPool(address(quote), address(otherTAG), address(this));
        otherTAG.setPool(address(other));
        other.addAllowedProperty(address(p));
        p.setPool(address(other));

        vm.expectRevert("Property pool mismatch");
        pool.propertyToTAG(address(p), S);

        assertEq(p.pool(), address(other));
        assertEq(p.balanceOf(address(this)), S);
        assertEq(p.balanceOf(address(pool)), 0);
        assertEq(p.allowance(address(this), address(pool)), type(uint).max);
        assertEq(pool.depositedProperties(address(p)), 0);
        assertEq(pool.reserveTAG(), 0);
        assertEq(tag.totalSupply(), 0);
        assertEq(tag.getValue(), 0);
    }

    function test_pendingPropertyDepositAcceptsHalfTheQuotedTAG() public {
        Property backing = property(S, true);
        pool.propertyToTAG(address(backing), S);
        Property p = property(S, true);
        uint amount = 1000 * 1e6;
        p.transfer(USER, amount);
        vm.prank(USER);
        p.approve(address(pool), amount);
        uint expectedNet = amount * 998 / 1000;
        vm.warp(block.timestamp + 365 days);
        pool.updatePropertyValue(address(backing), 2 * S);
        vm.prank(USER);
        pool.propertyToTAG(address(p), amount);
        assertEq(tag.balanceOf(USER), expectedNet / 2);
    }

    function test_ownerCanAuthorizeSelfIssuedCollateralAndExtractQuoteReserve() public {
        Property backing = property(S, true);
        pool.propertyToTAG(address(backing), S);
        quote.transfer(USER, 1_000_000 * 1e6);
        tag.transfer(USER, 1_000_000 * 1e6);
        vm.startPrank(USER);
        quote.approve(address(pool), type(uint).max);
        tag.approve(address(pool), type(uint).max);
        pool.addLiquidity(1_000_000 * 1e6, 1_000_000 * 1e6, 1);
        vm.stopPrank();
        uint initialReserve = pool.reserveUSDT();
        uint initialBalance = quote.balanceOf(address(this));
        // Same production Property contract; its arbitrary initial valuation is trusted.
        Property selfIssued = property(S * 1000, true);
        uint beforeTAG = tag.balanceOf(address(this));
        pool.propertyToTAG(address(selfIssued), S);
        pool.swap(tag.balanceOf(address(this)) - beforeTAG, false, 1);
        assertGt(quote.balanceOf(address(this)) - initialBalance, initialReserve * 997 / 1000);
    }
}
