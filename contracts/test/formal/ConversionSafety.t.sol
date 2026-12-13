// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Panic} from "@openzeppelin/contracts/utils/Panic.sol";
import {ITransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {deployConversionPool, poolAdmin} from "../helpers/PoolProxy.sol";
import {ConversionPool} from "../../src/ConversionPool.sol";
import {Property} from "../../src/Tokens/Property.sol";
import {TAG} from "../../src/Tokens/TAG.sol";



contract ConversionSafetyFormal is Test {

    ConversionPool internal pool;
    TAG internal tag;
    Property internal first;
    Property internal second;

    uint internal constant SUPPLY = 21_000_000 * 10**6;
    address internal constant USER = address(0xB0B);


    function setUp() public {

        vm.warp(1);
        tag = new TAG(address(this), "ITA03A");
        pool = deployConversionPool(address(tag), address(this), "ITA03A");
        tag.setPool(address(pool));

        // Un titolare iniziale e un secondo utente con un immobile da 1,5 per unità.
        first = register(address(this), SUPPLY);
        second = register(USER, SUPPLY * 3 / 2);
        first.approve(address(pool), 1000);
        pool.propertyToTAG(address(first), 1000, 1000);
        vm.prank(USER);
        second.approve(address(pool), SUPPLY);
    }


    function register(address recipient, uint value) internal returns(Property asset) {

        asset = new Property("Property", "PROP", "ITA03A", address(this), recipient, value);
        pool.addAllowedProperty(address(asset));
        asset.setPool(address(pool));
    }


    // Calcolo indipendente sui due immobili della fixture, con prodotti entro 256 bit.
    function covered() internal view {

        uint a = pool.depositedProperties(address(first));
        uint b = pool.depositedProperties(address(second));
        assert(first.balanceOf(address(pool)) >= a);
        assert(second.balanceOf(address(pool)) >= b);
        assert(tag.getValue() == a * first.getValue() / SUPPLY + b * second.getValue() / SUPPLY);
        assert((tag.totalSupply() == 0) == (tag.getValue() == 0));
        assert(tag.totalSupply() == tag.balanceOf(address(this)) + tag.balanceOf(USER) + tag.balanceOf(address(pool)));
    }


    function initialState() internal view {

        assert(tag.getValue() == 1000 && tag.totalSupply() == 1000);
        assert(tag.balanceOf(address(this)) == 1000 && tag.balanceOf(USER) == 0);
        assert(pool.depositedProperties(address(first)) == 1000);
        assert(pool.depositedProperties(address(second)) == 0);
        assert(second.balanceOf(USER) == SUPPLY && second.balanceOf(address(pool)) == 0);
        assert(second.allowance(USER, address(pool)) == SUPPLY);
        covered();
    }


    function deposit(uint amount) internal {

        vm.prank(USER);
        pool.propertyToTAG(address(second), amount, 0);
    }


    function redeem(Property asset, uint amount) internal {

        vm.prank(USER);
        pool.TAGtoProperty(address(asset), amount, 0);
    }


    function revalue(Property asset, uint value) internal {

        vm.warp(block.timestamp + 365 days);
        pool.updatePropertyValue(address(asset), value);
    }


    function test_fractionalDepositPreservesIncumbent(uint32 amount) public {

        vm.assume(amount > 0);
        deposit(amount);
        uint minted = uint(amount) * 3 / 2;
        assert(tag.balanceOf(USER) == minted);
        assert(tag.balanceOf(address(this)) == 1000);
        assert(tag.getValue() >= tag.totalSupply());
        assert(second.balanceOf(USER) == SUPPLY - amount);
        assert(pool.depositedProperties(address(second)) == amount);
        covered();
    }


    function test_depositAtPremiumDoesNotDilute(uint16 amount) public {

        vm.assume(amount >= 2);
        revalue(first, 2 * SUPPLY);
        deposit(amount);
        assert(tag.balanceOf(USER) == uint(amount) * 3 / 4);
        assert(tag.getValue() >= 2 * tag.totalSupply());
        assert(tag.balanceOf(address(this)) == 1000);
        covered();
    }


    function test_depositAtDiscountUsesCurrentPrice(uint16 amount) public {

        vm.assume(amount > 0);
        revalue(first, SUPPLY / 2);
        deposit(amount);
        assert(tag.balanceOf(USER) == uint(amount) * 3 / 2 * 2);
        assert(tag.getValue() * 2 == tag.totalSupply());
        covered();
    }


    function test_partialExitPreservesOtherHolder(uint16 burned) public {

        vm.assume(burned > 0 && burned <= 600);
        deposit(400);
        redeem(first, burned);
        assert(first.balanceOf(USER) == burned);
        assert(tag.balanceOf(USER) == 600 - burned);
        assert(tag.balanceOf(address(this)) == 1000);
        assert(tag.getValue() == tag.totalSupply());
        assert(pool.depositedProperties(address(first)) == 1000 - burned);
        covered();
    }


    function test_oddRoundTripCannotIncreaseBalance(uint16 pairs) public {

        vm.assume(pairs > 0);
        uint amount = 2 * uint(pairs) + 1;
        deposit(amount);
        redeem(second, 3 * uint(pairs) + 1);
        assert(tag.balanceOf(USER) == 0);
        assert(second.balanceOf(USER) == SUPPLY - 1);
        assert(pool.depositedProperties(address(second)) == 1);
        assert(tag.getValue() == 1001 && tag.totalSupply() == 1000);
        covered();
    }


    function test_evenRoundTripIsExact(uint16 pairs) public {

        vm.assume(pairs > 0);
        deposit(2 * uint(pairs));
        redeem(second, 3 * uint(pairs));
        assert(second.balanceOf(USER) == SUPPLY);
        assert(tag.balanceOf(USER) == 0);
        assert(pool.depositedProperties(address(second)) == 0);
        assert(tag.getValue() == 1000 && tag.totalSupply() == 1000);
        covered();
    }


    function test_crossPropertyRoundTrip(uint8 pairs) public {

        vm.assume(pairs > 0);
        uint amount = 3 * uint(pairs);
        deposit(2 * uint(pairs));
        redeem(first, amount);
        assert(first.balanceOf(USER) == amount);
        covered();

        vm.startPrank(USER);
        first.approve(address(pool), amount);
        pool.propertyToTAG(address(first), amount, amount);
        vm.stopPrank();
        redeem(second, amount);
        assert(first.balanceOf(USER) == 0 && second.balanceOf(USER) == SUPPLY);
        assert(tag.balanceOf(USER) == 0 && tag.balanceOf(address(this)) == 1000);
        assert(pool.depositedProperties(address(first)) == 1000);
        assert(pool.depositedProperties(address(second)) == 0);
        covered();
    }


    function test_splitDepositsDoNotOvermint() public {

        deposit(1);
        deposit(1);
        deposit(3);
        assert(tag.balanceOf(USER) == 5);
        assert(tag.getValue() == 1007 && tag.totalSupply() == 1005);
        redeem(second, 5);
        assert(second.balanceOf(USER) == SUPPLY - 2 && tag.balanceOf(USER) == 0);
        assert(tag.getValue() == 1003 && tag.totalSupply() == 1000);
        covered();
    }


    function test_splitRedemptionsDoNotOverpay() public {

        deposit(10);
        redeem(second, 5);
        assert(tag.getValue() >= tag.totalSupply());
        redeem(second, 5);
        assert(tag.getValue() >= tag.totalSupply());
        redeem(second, 5);
        assert(tag.balanceOf(USER) == 0 && second.balanceOf(USER) == SUPPLY - 1);
        assert(tag.getValue() == 1001 && tag.totalSupply() == 1000);
        covered();
    }


    function test_transferBeforeRedemptionPreservesClaims() public {

        deposit(10);
        tag.transfer(USER, 20);
        redeem(first, 35);
        assert(first.balanceOf(USER) == 35 && tag.balanceOf(USER) == 0);
        assert(tag.balanceOf(address(this)) == 980 && tag.totalSupply() == 980);
        assert(pool.depositedProperties(address(second)) == 10);
        covered();
    }


    function test_directDonationCannotEnableRedemption(uint32 amount) public {

        vm.assume(amount >= 2);
        vm.prank(USER);
        second.transfer(address(pool), amount);
        vm.expectRevert("Insufficient deposited property");
        pool.TAGtoProperty(address(second), 3, 0);
        assert(second.balanceOf(address(pool)) == amount);
        assert(pool.depositedProperties(address(second)) == 0);
        assert(tag.balanceOf(address(this)) == 1000 && tag.getValue() == 1000);
        covered();
    }


    function test_donationExcludedAfterRevaluation(uint32 amount) public {

        vm.assume(amount > 0);
        deposit(10);
        vm.prank(USER);
        second.transfer(address(pool), amount);
        revalue(second, 3 * SUPPLY);
        assert(tag.getValue() == 1030 && tag.totalSupply() == 1015);
        assert(pool.depositedProperties(address(second)) == 10);
        assert(second.balanceOf(address(pool)) == 10 + uint(amount));
        covered();
    }


    function test_donatedTAGCannotChangeQuote(uint16 amount) public {

        vm.assume(amount > 0 && amount <= 1000);
        tag.transfer(address(pool), amount);
        deposit(10);
        assert(tag.balanceOf(USER) == 15);
        redeem(second, 15);
        assert(second.balanceOf(USER) == SUPPLY);
        assert(tag.balanceOf(address(pool)) == amount && tag.totalSupply() == 1000);
        assert(tag.getValue() == 1000);
        covered();
    }


    function test_minimumDepositRollback(uint32 amount) public {

        vm.assume(amount > 0);
        vm.prank(USER);
        vm.expectRevert("Insufficient output amount");
        pool.propertyToTAG(address(second), amount, uint(amount) * 3 / 2 + 1);
        initialState();
    }


    function test_exactMinimumBothDirections(uint16 pairs) public {

        vm.assume(pairs > 0);
        uint amount = 2 * uint(pairs);
        uint minted = 3 * uint(pairs);
        vm.startPrank(USER);
        pool.propertyToTAG(address(second), amount, minted);
        pool.TAGtoProperty(address(second), minted, amount);
        vm.stopPrank();
        assert(second.balanceOf(USER) == SUPPLY && tag.balanceOf(USER) == 0);
        assert(second.allowance(USER, address(pool)) == SUPPLY - amount);
        covered();
    }


    function test_tinyRedemptionDoesNotBurn() public {

        deposit(1);
        vm.prank(USER);
        vm.expectRevert("Property amount must be > 0");
        pool.TAGtoProperty(address(second), 1, 0);
        assert(tag.balanceOf(USER) == 1 && second.balanceOf(USER) == SUPPLY - 1);
        assert(pool.depositedProperties(address(second)) == 1);
        covered();
    }


    function test_zeroInputsRollback() public {

        vm.expectRevert("Property amount must be > 0");
        pool.propertyToTAG(address(second), 0, 0);
        vm.expectRevert("TAG amount must be > 0");
        pool.TAGtoProperty(address(first), 0, 0);
        initialState();
    }


    function test_failedBurnRestoresDeposit() public {

        vm.prank(USER);
        vm.expectRevert(abi.encodeWithSignature("ERC20InsufficientBalance(address,uint256,uint256)", USER, 0, 1));
        pool.TAGtoProperty(address(first), 1, 0);
        assert(first.balanceOf(USER) == 0);
        initialState();
    }


    function test_failedAllowanceRestoresDeposit() public {

        vm.expectRevert(abi.encodeWithSignature("ERC20InsufficientAllowance(address,uint256,uint256)", address(pool), 0, 2));
        pool.propertyToTAG(address(second), 2, 0);
        initialState();
    }


    function test_alternatingAnnualValues() public {

        deposit(11);
        revalue(first, 2 * SUPPLY);
        assert(tag.getValue() == 2016);
        revalue(second, SUPPLY * 3 / 4);
        assert(tag.getValue() == 2008);
        revalue(first, SUPPLY);
        assert(tag.getValue() == 1008);
        revalue(second, SUPPLY * 3 / 2);
        assert(tag.getValue() == 1016 && tag.totalSupply() == 1016);
        covered();
    }


    function test_revalueBetweenDepositAndExit() public {

        deposit(100);
        revalue(second, 3 * SUPPLY);
        redeem(second, 115);
        assert(second.balanceOf(USER) == SUPPLY - 57);
        assert(tag.balanceOf(USER) == 35);
        assert(tag.getValue() == 1171 && tag.totalSupply() == 1035);
        covered();
    }


    function test_revaluationBoundariesRollback() public {

        vm.warp(365 days);
        vm.expectRevert("Value update too early");
        pool.updatePropertyValue(address(first), SUPPLY * 2);
        vm.warp(1 + 365 days);
        vm.expectRevert("Value decrease exceeds 50%");
        pool.updatePropertyValue(address(first), SUPPLY / 2 - 1);
        vm.expectRevert("Value increase exceeds 100%");
        pool.updatePropertyValue(address(first), 2 * SUPPLY + 1);
        assert(first.getValue() == SUPPLY && first.lastValueUpdate() == 1);
        initialState();
    }


    function test_revaluationCannotEraseLastUnit() public {

        pool.TAGtoProperty(address(first), 999, 999);
        vm.warp(1 + 365 days);
        vm.expectRevert("Insufficient collateral precision");
        pool.updatePropertyValue(address(first), SUPPLY / 2);
        assert(first.getValue() == SUPPLY && first.lastValueUpdate() == 1);
        assert(tag.getValue() == 1 && tag.totalSupply() == 1);
        covered();
    }


    function test_unauthorizedRevaluation(uint value) public {

        vm.warp(1 + 365 days);
        vm.prank(USER);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, USER));
        pool.updatePropertyValue(address(first), value);
        assert(first.getValue() == SUPPLY && first.lastValueUpdate() == 1);
        initialState();
    }


    function test_unlistedCallbackCannotChangeValue(uint previousSupply) public {

        vm.prank(USER);
        vm.expectRevert("Property not allowed");
        pool.onPropertyMint(previousSupply);
        initialState();
    }


    function test_invalidCallbackSupplyRollback(uint previousSupply) public {

        vm.assume(previousSupply >= SUPPLY || previousSupply == 0);
        vm.prank(address(first));
        vm.expectRevert("Invalid supply change");
        pool.onPropertyMint(previousSupply);
        initialState();
    }


    function test_caseSensitiveRegistration() public {

        Property other = new Property("Other", "P", "ita03a", address(this), USER, SUPPLY);
        vm.expectRevert("Property TAG must be the same as pool TAG");
        pool.addAllowedProperty(address(other));
        assert(!pool.allowedProperties(address(other)) && other.pool() == address(0));
        initialState();
    }


    function test_permanentLinks() public {

        vm.expectRevert("Pool already set");
        first.setPool(address(second));
        vm.expectRevert("Pool already set");
        tag.setPool(address(second));
        assert(tag.pool() == address(pool) && first.pool() == address(pool));
        initialState();
    }


    function test_unlinkedAssetCannotParticipate() public {

        Property other = new Property("Other", "P", "ITA03A", address(this), USER, SUPPLY);
        pool.addAllowedProperty(address(other));
        vm.expectRevert("Property pool mismatch");
        pool.propertyToTAG(address(other), 1, 0);
        vm.expectRevert("Property pool mismatch");
        pool.TAGtoProperty(address(other), 1, 0);
        vm.expectRevert("Property pool mismatch");
        pool.updatePropertyValue(address(other), SUPPLY);
        assert(pool.depositedProperties(address(other)) == 0);
        initialState();
    }


    function test_overflowCannotPartiallyRegisterDeposit() public {

        Property other = register(address(this), type(uint).max);
        other.approve(address(pool), SUPPLY);
        vm.expectRevert(abi.encodeWithSignature("Panic(uint256)", Panic.UNDER_OVERFLOW));
        pool.propertyToTAG(address(other), SUPPLY, 0);
        assert(other.balanceOf(address(this)) == SUPPLY && other.balanceOf(address(pool)) == 0);
        assert(other.allowance(address(this), address(pool)) == SUPPLY);
        assert(pool.depositedProperties(address(other)) == 0);
        initialState();
    }


    function test_upgradePreservesAccountingAndExit() public {

        deposit(10);
        poolAdmin(address(pool)).upgradeAndCall(ITransparentUpgradeableProxy(address(pool)), address(new ConversionPool()), "");
        assert(pool.owner() == address(this) && pool.TAG() == address(tag));
        assert(keccak256(bytes(pool.poolTAG())) == keccak256("ITA03A"));
        assert(pool.allowedProperties(address(first)) && pool.allowedProperties(address(second)));
        assert(pool.depositedProperties(address(first)) == 1000 && pool.depositedProperties(address(second)) == 10);
        assert(tag.getValue() == 1015 && tag.totalSupply() == 1015);
        covered();
        redeem(second, 15);
        assert(second.balanceOf(USER) == SUPPLY && tag.balanceOf(USER) == 0);
        covered();
    }
}
