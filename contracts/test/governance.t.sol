// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {BeneficiaryRegistry} from "../src/BeneficiaryRegistry.sol";
import {Test} from "forge-std/Test.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG} from "../src/Tokens/TAG.sol";
import {Governance} from "../src/Governance.sol";
import {PropertyFees} from "../src/PropertyFees.sol";
import {FeesPool, FeesUSDT} from "./propertyFees.t.sol";



contract GovernanceWalletFixture {

    function isValidSignature(bytes32 digest, bytes calldata signature) external pure returns(bytes4) {
        return keccak256(signature) == keccak256(abi.encode(digest)) ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
    }
}



contract GovernanceTest is Test {

    uint constant UNIT = 10**6;
    bytes32 constant DEED = keccak256("Atto");

    Property property;
    Governance governance;
    PropertyFees fees;

    address alice = vm.addr(101);
    address bob;
    address carol;
    address pool;

    function setUp() public {

        vm.warp(100 days);
        TAG tag = new TAG(address(this), "ITA03A");
        pool = address(new FeesPool(address(tag)));
        tag.setPool(pool);
        property = new Property("Property", "PROP", "ITA03A", address(this), address(this), 21_000_000 * UNIT);
        FeesPool(pool).allow(address(property));
        property.setPool(pool);

        fees = PropertyFees(address(new TransparentUpgradeableProxy(
            address(new PropertyFees()), address(this),
            abi.encodeCall(PropertyFees.initialize, (address(property), address(new FeesUSDT()), address(this), address(this)))
        )));
        governance = deployGovernance(address(property), address(this));
        fees.setGovernance(address(governance));
        property.setCustody(address(fees));
        BeneficiaryRegistry registry = new BeneficiaryRegistry(address(this));
        FeesPool(pool).setBeneficiaryRegistry(address(registry));
        registry.register(property);

        bob = makeAddr("Bob");
        carol = address(new GovernanceWalletFixture());
        deposit(alice);
        deposit(bob);
        deposit(carol);
    }



    function deposit(address wallet) private {

        uint amount = fees.collateral();
        property.transfer(wallet, amount);
        vm.startPrank(wallet);
        property.approve(address(fees), amount);
        fees.deposit(amount);
        vm.stopPrank();
    }



    function test_registrarMayRecordProprietorAsBeneficiaryWhoAcceptsDeed() public {

        assertEq(governance.activeMandate(), 0);
        governance.syncGovernance();
        vm.expectRevert("Mandate unavailable");
        vm.prank(alice);
        governance.claimMandate(DEED, direct(alice));

        vm.expectRevert("Only registrar may record designation");
        vm.prank(alice);
        governance.registerInitialDesignation(alice);

        governance.registerInitialDesignation(alice);
        assertEq(governance.activeMandate(), 0);

        vm.expectRevert("Deed mismatch");
        vm.prank(alice);
        governance.acceptInitialMandate(1, bytes32(uint(1)), direct(alice));

        vm.prank(alice);
        governance.acceptInitialMandate(1, DEED, direct(alice));

        (address beneficiary,,) = governance.mandates(1);
        assertEq(beneficiary, alice);
        assertEq(governance.activeMandate(), 1);

        governance.syncGovernance();
        assertEq(governance.activeMandate(), 1);
    }


    function test_onlyRegistrarMayRecordDesignationOnlyForFirstMandate() public {


        vm.expectRevert("Only registrar may record designation");
        vm.prank(bob);
        governance.registerInitialDesignation(bob);

        governance.registerInitialDesignation(bob);

        vm.expectRevert("Wallet not designated");
        vm.prank(alice);
        governance.acceptInitialMandate(1, DEED, direct(alice));

        installAndResignInitialBeneficiary(bob);

        vm.expectRevert("Initial mandate already installed");
        governance.registerInitialDesignation(alice);

        uint designation = governance.designationNumber();
        vm.expectRevert("Initial mandate already installed");
        vm.prank(bob);
        governance.acceptInitialMandate(designation, DEED, direct(bob));

        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.Vacant));
    }


    function test_initialDesigneeMustMeetMinimumAndUseCurrentDesignation() public {


        vm.prank(bob);
        fees.withdraw(1);

        governance.registerInitialDesignation(bob);
        vm.expectRevert("Mandate funding unavailable");
        vm.prank(bob);
        governance.acceptInitialMandate(1, DEED, direct(bob));

        governance.registerInitialDesignation(address(0));
        vm.expectRevert("Designation unavailable");
        vm.prank(bob);
        governance.acceptInitialMandate(1, DEED, direct(bob));

        governance.registerInitialDesignation(carol);

        uint deadline = block.timestamp + 1 days;
        bytes32 digest = authorizationDigest(carol, Governance.Action.AcceptInitialMandate, 3, DEED, deadline);
        Governance.Authorization memory auth = Governance.Authorization(carol, deadline, abi.encode(digest));

        governance.acceptInitialMandate(3, DEED, auth);

        (address beneficiary,,) = governance.mandates(1);
        assertEq(beneficiary, carol);
    }


    function test_custodyMustRecognizeGovernanceBeforeInstallation() public {

        Governance unlinked = deployGovernance(address(property), address(this));
        unlinked.registerInitialDesignation(alice);
        vm.expectRevert("Governance not linked");
        vm.prank(alice);
        unlinked.acceptInitialMandate(1, DEED, direct(alice));
        assertEq(unlinked.mandateCount(), 0);
    }



    function test_signedRemovalOnlyAcceptsZeroAndConsumesNonce() public {

        governance.registerInitialDesignation(alice);
        vm.startPrank(alice);
        governance.acceptInitialMandate(1, DEED, direct(alice));
        vm.expectRevert("Invalid successor");
        governance.setSuccessor(address(fees), direct(alice));
        vm.expectRevert("Invalid successor");
        governance.setSuccessor(pool, direct(alice));
        vm.expectRevert("Invalid successor");
        governance.setSuccessor(alice, direct(alice));
        governance.setSuccessor(bob, direct(alice));
        vm.stopPrank();

        uint deadline = block.timestamp + 1 days;
        bytes32 digest = authorizationDigest(alice, Governance.Action.SetSuccessor, 1, bytes32(0), deadline);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(101, digest);
        Governance.Authorization memory auth = Governance.Authorization(alice, deadline, abi.encodePacked(r, s, v));

        vm.expectRevert("Invalid authorization");
        governance.setSuccessor(carol, auth);
        assertEq(governance.successor(), bob);

        governance.setSuccessor(address(0), auth);
        assertEq(governance.successor(), address(0));
        assertEq(governance.successionDeadline(), 0);
        vm.expectRevert("Invalid authorization");
        governance.setSuccessor(address(0), auth);
    }



    function test_firstValidClaimWinsEvenInSameBlock() public {

        installAndResignInitialBeneficiary(bob);
        vm.expectRevert("Deed mismatch");
        vm.prank(alice);
        governance.claimMandate(bytes32(0), direct(alice));
        assertEq(governance.nonces(alice), 0);

        vm.expectRevert("Wallet not eligible");
        vm.prank(pool);
        governance.claimMandate(DEED, direct(pool));

        vm.prank(alice);
        governance.claimMandate(DEED, direct(alice));
        vm.expectRevert("Mandate unavailable");
        vm.prank(bob);
        governance.claimMandate(DEED, direct(bob));

        (address wallet, uint began, uint ends) = governance.mandates(2);
        assertEq(wallet, alice);
        assertEq(began, block.timestamp);
        assertGt(ends, began);
        assertEq(governance.activeMandate(), 2);
    }



    function test_liquidationEligibilityDoesNotReleaseMandate() public {

        installAndResignInitialBeneficiary(bob);
        vm.prank(alice);
        governance.claimMandate(DEED, direct(alice));
        vm.warp(vm.getBlockTimestamp() + 2 * 365 days);
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.Liquidatable));
        assertEq(fees.registry().activeCustody(keccak256("ITA03A"), alice), address(fees));
        vm.expectRevert("Mandate unavailable");
        vm.prank(bob);
        governance.claimMandate(DEED, direct(bob));
    }



    function test_relayedLiquidationBindsLimitAndMandate() public {

        governance.registerInitialDesignation(bob);
        vm.prank(bob);
        governance.acceptInitialMandate(1, DEED, direct(bob));
        skip(2 * 365 days);
        FeesUSDT usd = FeesUSDT(address(fees.USDT()));
        uint price = fees.position(bob).collateralUSDT;
        usd.mint(alice, price);
        vm.prank(alice);
        usd.approve(address(fees), price);

        uint deadline = block.timestamp + 1 hours;
        bytes32 data = keccak256(abi.encode(DEED, price));
        bytes32 digest = authorizationDigest(alice, Governance.Action.Liquidate, 1, data, deadline);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(101, digest);
        Governance.Authorization memory auth = Governance.Authorization(alice, deadline, abi.encodePacked(r, s, v));
        vm.expectRevert("Invalid authorization");
        governance.liquidateMandate(1, price + 1, DEED, auth);
        governance.liquidateMandate(1, price, DEED, auth);
        assertEq(governance.nonces(alice), 1);
        assertEq(usd.balanceOf(address(this)), price);
        assertTrue(fees.position(alice).active);
        vm.expectRevert("Invalid authorization");
        governance.liquidateMandate(2, price, DEED, auth);
    }



    function test_expiredAuthorizationBindsActionAndMaximum() public {

        governance.registerInitialDesignation(bob);
        vm.prank(bob);
        governance.acceptInitialMandate(1, DEED, direct(bob));
        vm.warp(governance.mandateExpiration());
        (uint price,,) = fees.takeoverQuote();
        FeesUSDT usd = FeesUSDT(address(fees.USDT()));
        usd.mint(carol, price);
        vm.prank(carol);
        usd.approve(address(fees), price);

        uint deadline = block.timestamp + 1 hours;
        bytes32 data = keccak256(abi.encode(DEED, price));
        bytes32 wrong = authorizationDigest(carol, Governance.Action.Liquidate, 1, data, deadline);
        vm.expectRevert("Invalid authorization");
        governance.claimExpiredMandate(1, price, DEED, Governance.Authorization(carol, deadline, abi.encode(wrong)));

        bytes32 digest = authorizationDigest(carol, Governance.Action.ClaimExpired, 1, data, deadline);
        Governance.Authorization memory auth = Governance.Authorization(carol, deadline, abi.encode(digest));
        vm.expectRevert("Invalid authorization");
        governance.claimExpiredMandate(1, price + 1, DEED, auth);
        governance.claimExpiredMandate(1, price, DEED, auth);
        assertEq(governance.nonces(carol), 1);
        assertEq(usd.balanceOf(address(this)), price);
        assertTrue(fees.position(carol).active);
    }



    function test_relayedClaimBoundToPreviousMandateAndWallet() public {

        installAndResignInitialBeneficiary(bob);
        uint deadline = block.timestamp + 1 hours;
        bytes32 digest = authorizationDigest(alice, Governance.Action.ClaimMandate, 1, DEED, deadline);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(101, digest);
        Governance.Authorization memory auth = Governance.Authorization(alice, deadline, abi.encodePacked(r, s, v));
        bytes32 previous = authorizationDigest(carol, Governance.Action.ClaimMandate, 1, DEED, deadline);

        governance.claimMandate(DEED, auth);
        assertEq(governance.nonces(alice), 1);
        vm.prank(alice);
        governance.resign(2, direct(alice));

        vm.expectRevert("Invalid authorization");
        governance.claimMandate(DEED, auth);
        vm.expectRevert("Invalid authorization");
        governance.claimMandate(DEED, Governance.Authorization(carol, deadline, abi.encode(previous)));

        bytes32 current = authorizationDigest(carol, Governance.Action.ClaimMandate, 2, DEED, deadline);
        governance.claimMandate(DEED, Governance.Authorization(carol, deadline, abi.encode(current)));
        (address wallet,,) = governance.mandates(3);
        assertEq(wallet, carol);
    }



    function test_vacancyEndsAtDestinationDeadline() public {

        installAndResignInitialBeneficiary(bob);
        vm.warp(governance.destinationEnd());
        vm.expectRevert("Destination ended");
        vm.prank(alice);
        governance.claimMandate(DEED, direct(alice));
        governance.syncGovernance();
        assertTrue(governance.terminated());
    }



    function deployGovernance(address propertyAddress, address registrar) private returns(Governance) {
        return Governance(address(new TransparentUpgradeableProxy(
            address(new Governance()),
            address(this),
            abi.encodeCall(Governance.initialize, (propertyAddress, DEED, "ipfs://atto", address(fees), registrar))
        )));
    }


    function installAndResignInitialBeneficiary(address wallet) private {

        governance.registerInitialDesignation(wallet);
        uint designation = governance.designationNumber();

        vm.startPrank(wallet);
        governance.acceptInitialMandate(designation, DEED, direct(wallet));
        governance.resign(1, direct(wallet));
        vm.stopPrank();
    }


    function authorizationDigest(
        address wallet,
        Governance.Action action,
        uint referenceId,
        bytes32 dataHash,
        uint deadline
    ) private view returns(bytes32) {

        bytes32 payload = keccak256(abi.encode(governance.AUTHORIZATION_TYPEHASH(), wallet, action, referenceId, dataHash, governance.nonces(wallet), deadline));
        return keccak256(abi.encodePacked(hex"1901", governance.domainSeparator(), payload));
    }


    function direct(address wallet) private pure returns(Governance.Authorization memory) {
        return Governance.Authorization(wallet, 0, "");
    }
}
