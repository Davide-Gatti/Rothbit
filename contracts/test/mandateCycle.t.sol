// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {BeneficiaryRegistry} from "../src/BeneficiaryRegistry.sol";
import {Test} from "forge-std/Test.sol";
import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {Governance} from "../src/Governance.sol";
import {PropertyFees} from "../src/PropertyFees.sol";
import {ConversionPool} from "../src/ConversionPool.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG} from "../src/Tokens/TAG.sol";
import {deployConversionPool} from "./helpers/PoolProxy.sol";
import {FeesUSDT} from "./propertyFees.t.sol";


contract MandateCycleTest is Test {

    Property property;
    TAG tag;
    ConversionPool pool;
    PropertyFees fees;
    Governance governance;
    FeesUSDT usd;

    address alice;
    address bob;
    uint constant UNIT = 1e6;
    uint constant BASE = 2_100_000 * UNIT;
    uint constant EXTRA = 1_000_000 * UNIT;
    bytes32 constant DEED = keccak256("Atto");


    function setUp() public {

        vm.warp(1709164800); // 29 febbraio 2024 UTC
        alice = vm.addr(101);
        bob = vm.addr(102);
        tag = new TAG(address(this), "ITA03A");
        pool = deployConversionPool(address(tag), address(this), "ITA03A");
        tag.setPool(address(pool));
        property = new Property("Property", "TEST", "ITA03A", address(this), alice, 21_000_000 * UNIT);
        pool.addAllowedProperty(address(property));
        property.setPool(address(pool));
        usd = new FeesUSDT();
        fees = PropertyFees(address(new TransparentUpgradeableProxy(
            address(new PropertyFees()), address(this),
            abi.encodeCall(PropertyFees.initialize, (address(property), address(usd), address(this), address(this)))
        )));
        governance = Governance(address(new TransparentUpgradeableProxy(
            address(new Governance()), address(this),
            abi.encodeCall(Governance.initialize, (address(property), DEED, "Atto", address(fees), address(this)))
        )));
        fees.setGovernance(address(governance));
        property.setCustody(address(fees));
        BeneficiaryRegistry registry = new BeneficiaryRegistry(address(this));
        pool.setBeneficiaryRegistry(address(registry));
        registry.register(property);
        governance.registerInitialDesignation(alice);
        usd.mint(alice, 200_000_000 * UNIT);
        vm.startPrank(alice);
        usd.approve(address(fees), type(uint).max);
        property.approve(address(fees), type(uint).max);
        property.approve(address(pool), type(uint).max);
        pool.propertyToTAG(address(property), EXTRA, 1);
        fees.deposit(BASE);
        governance.acceptInitialMandate(1, DEED, direct(alice));
        vm.stopPrank();

        bytes4[] memory actions = new bytes4[](1);
        actions[0] = this.advance.selector;
        targetSelector(FuzzSelector(address(this), actions));
        targetContract(address(this));
    }


    function direct(address wallet) private pure returns(Governance.Authorization memory) {
        return Governance.Authorization(wallet, 0, "");
    }


    function acceptance(address from, address to, uint key) private view returns(Governance.Authorization memory) {

        bytes32 data = keccak256(abi.encode(from, to, DEED, type(uint).max));
        uint deadline = block.timestamp + 1 days;
        bytes32 payload = keccak256(abi.encode(
            governance.AUTHORIZATION_TYPEHASH(), to, Governance.Action.AcceptTransfer,
            governance.mandateCount(), data, governance.nonces(to), deadline
        ));
        bytes32 digest = keccak256(abi.encodePacked(hex"1901", governance.domainSeparator(), payload));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return Governance.Authorization(to, deadline, abi.encodePacked(r, s, v));
    }


    function otherMandate(string memory code, address wallet) private returns(Governance other) {

        TAG second = new TAG(address(this), code);
        ConversionPool backing = deployConversionPool(address(second), address(this), code);
        second.setPool(address(backing));
        Property asset = new Property("Property", "TEST", code, address(this), wallet, 21_000_000 * UNIT);
        backing.addAllowedProperty(address(asset));
        asset.setPool(address(backing));
        PropertyFees custody = PropertyFees(address(new TransparentUpgradeableProxy(
            address(new PropertyFees()), address(this),
            abi.encodeCall(PropertyFees.initialize, (address(asset), address(usd), address(this), address(this)))
        )));
        other = Governance(address(new TransparentUpgradeableProxy(
            address(new Governance()), address(this),
            abi.encodeCall(Governance.initialize, (address(asset), DEED, "Atto", address(custody), address(this)))
        )));
        custody.setGovernance(address(other));
        asset.setCustody(address(custody));
        BeneficiaryRegistry registry = fees.registry();
        backing.setBeneficiaryRegistry(address(registry));
        registry.register(asset);
        other.registerInitialDesignation(wallet);
        vm.startPrank(wallet);
        asset.approve(address(custody), BASE);
        custody.deposit(BASE);
        vm.stopPrank();
    }


    function test_cannotReplaceOrBypassRegistry() public {

        BeneficiaryRegistry other = new BeneficiaryRegistry(address(this));
        vm.expectRevert("Invalid registry");
        pool.setBeneficiaryRegistry(address(other));
        vm.expectRevert("Only pool registry");
        other.register(property);
        vm.expectRevert("Invalid assignment");
        other.assign(alice, block.timestamp + 1 days);

        BeneficiaryRegistry registry = fees.registry();
        vm.prank(bob);
        registry.release(alice);
        assertEq(registry.activeCustody(keccak256("ITA03A"), alice), address(fees));
    }


    function test_sameCategoryAcrossPoolsAndResignation() public {

        Governance other = otherMandate("ITA03A", alice);
        vm.expectRevert("Beneficiary already assigned");
        vm.prank(alice);
        other.acceptInitialMandate(1, DEED, direct(alice));

        Governance different = otherMandate("ita03A", alice);
        vm.startPrank(alice);
        different.acceptInitialMandate(1, DEED, direct(alice));
        governance.resign(1, direct(alice));
        other.acceptInitialMandate(1, DEED, direct(alice));
        vm.expectRevert("Beneficiary already assigned");
        governance.claimMandate(DEED, direct(alice));
        vm.stopPrank();
        assertEq(other.activeMandate(), 1);
        assertEq(different.activeMandate(), 1);
    }


    function test_conflictingLiquidationRollsBack() public {

        Governance other = otherMandate("ITA03A", bob);
        vm.prank(bob);
        other.acceptInitialMandate(1, DEED, direct(bob));
        uint balance = property.balanceOf(alice);
        vm.prank(alice);
        property.transfer(bob, balance);
        skip(3 * 365 days);
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.Liquidatable));

        usd.mint(bob, BASE);
        vm.startPrank(bob);
        usd.approve(address(fees), BASE);
        vm.expectRevert("Beneficiary already assigned");
        governance.liquidateMandate(1, BASE, DEED, direct(bob));
        vm.stopPrank();
        assertEq(usd.balanceOf(bob), BASE);
        assertEq(fees.registry().activeCustody(keccak256("ITA03A"), alice), address(fees));
        assertEq(fees.registry().activeCustody(keccak256("ITA03A"), bob), address(other.fees()));
        assertEq(governance.activeMandate(), 1);
    }



    function test_conflictingTransferAndSuccessionRollBack() public {

        Governance other = otherMandate("ITA03A", bob);
        vm.prank(alice);
        governance.setSuccessor(bob, direct(alice));
        vm.warp(vm.getBlockTimestamp() + 1 days);
        vm.prank(bob);
        other.acceptInitialMandate(1, DEED, direct(bob));

        Governance.Authorization memory signed = acceptance(alice, bob, 102);
        vm.expectRevert("Beneficiary already assigned");
        vm.prank(alice);
        governance.transferMandate(type(uint).max, DEED, direct(alice), signed);
        assertEq(fees.registry().activeCustody(keccak256("ITA03A"), alice), address(fees));
        assertEq(governance.successor(), bob);

        vm.warp(governance.mandateExpiration());
        vm.startPrank(bob);
        vm.expectRevert("Beneficiary already assigned");
        governance.acceptSuccession(DEED, direct(bob));
        other.resign(1, direct(bob));
        governance.acceptSuccession(DEED, direct(bob));
        vm.stopPrank();
        assertEq(fees.registry().activeCustody(keccak256("ITA03A"), bob), address(fees));
    }


    function test_lateExpiryCannotClearAnotherProperty() public {

        Governance other = otherMandate("ITA03A", alice);
        vm.warp(governance.mandateExpiration());
        vm.prank(alice);
        other.acceptInitialMandate(1, DEED, direct(alice));
        governance.syncGovernance();
        assertEq(fees.registry().activeCustody(keccak256("ITA03A"), alice), address(other.fees()));
    }


    function test_renewalRestartsFiveCalendarYears() public {

        vm.warp(1740787200); // 1 marzo 2025 UTC
        vm.prank(alice);
        governance.renewMandate(type(uint).max, direct(alice));
        assertEq(governance.mandateExpiration(), 1898553600); // 1 marzo 2030 UTC
    }


    function test_fullOwnershipDiscountStartsAtInstallation() public {

        skip(1 days);
        assertEq(fees.position(alice).debtUSDT, 0);
        vm.prank(alice);
        governance.renewMandate(0, direct(alice));
    }


    function test_transferTwiceAndRejectStaleAcceptance() public {

        vm.prank(alice);
        property.transfer(bob, EXTRA);

        assertEq(governance.mandateExpiration(), 1866931200); // 28 febbraio 2029 UTC
        vm.warp(vm.getBlockTimestamp() + 1 days);
        vm.prank(alice);
        governance.setSuccessor(bob, direct(alice));
        Governance.Authorization memory signed = acceptance(alice, bob, 102);

        vm.expectRevert("Invalid authorization");
        vm.prank(alice);
        governance.transferMandate(0, DEED, direct(alice), signed);
        assertEq(fees.depositedBalance(bob), 0);
        vm.prank(alice);
        governance.transferMandate(type(uint).max, DEED, direct(alice), signed);
        assertEq(governance.activeMandate(), 2);
        assertEq(governance.mandateExpiration(), 1867017600); // 1 marzo 2029 UTC
        assertEq(governance.successor(), address(0));
        assertEq(fees.depositedBalance(bob), BASE);
        assertEq(fees.depositedBalance(alice), 0);
        assertEq(tag.balanceOf(alice), EXTRA);
        assertEq(fees.position(alice).debtUSDT, 0);
        assertEq(usd.balanceOf(address(this)), (EXTRA * 6 / 100 + 364) / 365);

        Governance.Authorization memory back = acceptance(bob, alice, 101);
        vm.prank(bob);
        governance.transferMandate(type(uint).max, DEED, direct(bob), back);
        vm.expectRevert("Invalid authorization");
        vm.prank(alice);
        governance.transferMandate(type(uint).max, DEED, direct(alice), signed);
        assertEq(governance.activeMandate(), 3);
        assertEq(fees.depositedBalance(alice), BASE);
    }


    function test_burnRevaluesAndAllowsRedemption() public {

        uint free = property.balanceOf(alice);
        vm.warp(governance.mandateExpiration());
        governance.syncGovernance();
        assertEq(property.totalSupply(), 21_000_000 * UNIT - free);
        assertEq(property.balanceOf(alice), 0);
        assertEq(tag.totalSupply(), EXTRA);
        assertEq(tag.getValue(), EXTRA * property.getValue() / property.totalSupply());
        vm.startPrank(alice);
        uint amount = tag.balanceOf(alice) - UNIT;
        pool.TAGtoProperty(address(property), amount, 1);
        vm.stopPrank();
        assertEq(tag.totalSupply(), UNIT);
        assertEq(tag.getValue(), pool.depositedProperties(address(property)) * property.getValue() / property.totalSupply());
    }


    function advance(uint32 elapsed, uint8 action) external {

        if (governance.activeMandate() == 0) return;
        vm.warp(vm.getBlockTimestamp() + elapsed % (1000 days));
        if (governance.activeMandate() == 0) {
            governance.syncGovernance();
            return;
        }
        vm.startPrank(alice);
        if (action % 4 == 0) governance.renewMandate(type(uint).max, direct(alice));
        if (action % 4 == 1) governance.setSuccessor(bob, direct(alice));
        if (action % 4 == 2) governance.setSuccessor(address(0), direct(alice));
        vm.stopPrank();
    }


    function invariant_custodyAndSupply() public view {

        assertEq(property.balanceOf(address(fees)), fees.depositedBalance(alice) + fees.depositedBalance(bob));
        assertEq(tag.balanceOf(address(fees)), 0);
        assertEq(fees.collateral(), (property.totalSupply() + 9) / 10);
        assertLe(governance.mandateExpiration(), governance.destinationEnd());
        assertEq(property.balanceOf(alice) + property.balanceOf(address(pool)) + property.balanceOf(address(fees)), property.totalSupply());
        address current = fees.registry().activeCustody(keccak256("ITA03A"), alice);
        assertEq(current, governance.activeMandate() == 0 ? address(0) : address(fees));
        if (governance.activeMandate() != 0) assertTrue(fees.position(alice).active);
    }
}
