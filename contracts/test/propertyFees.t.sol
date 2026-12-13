// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {TransparentUpgradeableProxy, ITransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ProxyAdmin} from "@openzeppelin/contracts/proxy/transparent/ProxyAdmin.sol";

import {AbstractDAO, IPropertySuspension} from "../src/DAO/AbstractDAO.sol";
import {PropertyFees} from "../src/PropertyFees.sol";
import {PropertyDAO} from "../src/DAO/PropertyDAO.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG as TAGToken} from "../src/Tokens/TAG.sol";



contract FeesUSDT is ERC20 {

    constructor() ERC20("Test USD", "USDT") {}

    function decimals() public pure override returns(uint8) { return 6; }
    function mint(address wallet, uint amount) external { _mint(wallet, amount); }
}



contract FeesPool {

    address public immutable TAG;
    mapping(address => bool) public allowedProperties;

    constructor(address _tag) {

        TAG = _tag;
    }

    function issueTAG(address wallet, uint amount, uint value) external {

        TAGToken(TAG).updateValue(value);
        TAGToken(TAG).mint(wallet, amount);
    }

    function allow(address asset) external { allowedProperties[asset] = true; }
    function poolTAG() external pure returns(string memory) { return "ITA03A"; }
    function onPropertyBurn(uint) external pure {}
    function onPropertyMint(uint) external pure {}
}



/// @dev La fixture eredita l'inizializzatore e aggiunge solo un getter senza stato.
/// @custom:oz-upgrades-unsafe-allow missing-initializer
contract PropertyDAOV2 is PropertyDAO {

    function version() external pure returns(uint) { return 2; }
}



contract PropertyFeesTest is Test {

    uint constant UNIT = 10**6;
    uint constant VALUE = 21_000_000 * UNIT;
    uint constant BASE = 5_250_000 * UNIT;
    uint constant EXTRA = 1_000_000 * UNIT;
    uint constant YEAR = 365 days;
    uint constant ANNUAL = 630_000 * UNIT;
    bytes32 constant DEED = keccak256("Atto");
    bytes32 constant SUBJECT = keccak256("Incarico");

    address alice = makeAddr("Alice");
    address bob;
    address treasury = makeAddr("Rothbit");
    address daoUpgradeOwner = makeAddr("DAO Upgrade Owner");
    address pool;

    FeesUSDT usdt;
    Property property;
    TAGToken tag;
    PropertyFees fees;
    PropertyDAO dao;

    bytes rootBranch;
    mapping(address => bytes) balanceLeaves;



    function setUp() public {

        vm.warp(100 days);
        bob = walletWithNewBranch();
        tag = new TAGToken(address(this), "ITA03A");
        pool = address(new FeesPool(address(tag)));
        tag.setPool(pool);
        usdt = new FeesUSDT();
        property = new Property("Property", "PROP", "ITA03A", address(this), alice, VALUE);
        FeesPool(pool).allow(address(property));
        property.setPool(pool);

        vm.prank(alice);
        property.transfer(bob, VALUE / 2);

        fees = deployFees(address(this));
        dao = deployDAO(fees);
        fees.setDAO(address(dao));
        property.setCustody(address(fees));
        dao.registerInitialDesignation(alice);

        usdt.mint(alice, VALUE);
        vm.startPrank(alice);
        usdt.approve(address(fees), type(uint).max);
        property.approve(address(fees), type(uint).max);
        tag.approve(address(fees), type(uint).max);
        vm.stopPrank();

        vm.prank(bob);
        property.approve(address(fees), type(uint).max);
    }



    function deployFees(address owner) private returns(PropertyFees) {

        return PropertyFees(address(new TransparentUpgradeableProxy(
            address(new PropertyFees()),
            owner,
            abi.encodeCall(PropertyFees.initialize, (address(property), address(usdt), treasury, EXTRA, owner))
        )));
    }



    function deployDAO(PropertyFees custody) private returns(PropertyDAO) {

        return PropertyDAO(address(new TransparentUpgradeableProxy(
            address(new PropertyDAO()),
            daoUpgradeOwner,
            abi.encodeCall(PropertyDAO.initialize, (address(property), DEED, "ipfs://atto", address(custody), address(this)))
        )));
    }



    function test_onlyCurrentOwnerCanLinkDAOOnce() public {

        PropertyFees unlinked = deployFees(alice);
        PropertyDAO candidate = deployDAO(unlinked);

        vm.prank(alice);
        unlinked.transferOwnership(bob);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        unlinked.setDAO(address(candidate));

        vm.prank(bob);
        unlinked.setDAO(address(candidate));
        assertEq(unlinked.dao(), address(candidate));

        vm.prank(bob);
        vm.expectRevert("Invalid fee DAO");
        unlinked.setDAO(address(candidate));
    }



    function test_upgradePreservesMandateAndCustody() public {

        fundAndInstall();
        vm.warp(vm.getBlockTimestamp() + 30 days);
        uint debt = fees.position(alice).debtUSDT;
        assertGt(debt, 0);

        PropertyFees next = new PropertyFees();
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        next.initialize(address(property), address(usdt), treasury, EXTRA, alice);

        bytes32 adminSlot = bytes32(uint(keccak256("eip1967.proxy.admin")) - 1);
        ProxyAdmin admin = ProxyAdmin(address(uint160(uint(vm.load(address(fees), adminSlot)))));
        admin.upgradeAndCall(ITransparentUpgradeableProxy(address(fees)), address(next), "");

        vm.expectRevert(Initializable.InvalidInitialization.selector);
        fees.initialize(address(property), address(usdt), treasury, EXTRA, alice);

        assertEq(fees.owner(), address(this));
        assertEq(fees.dao(), address(dao));
        assertEq(address(fees.property()), address(property));
        assertEq(address(fees.tag()), address(tag));
        assertEq(address(fees.USDT()), address(usdt));
        assertEq(fees.treasury(), treasury);
        assertEq(fees.minimumExtra(), EXTRA);
        assertEq(property.balanceOf(address(fees)), BASE + EXTRA);
        assertEq(fees.depositedBalance(alice), BASE + EXTRA);
        assertEq(fees.position(alice).debtUSDT, debt);
        assertTrue(fees.position(alice).active);
    }



    function test_DAOUpgradeAndFreezePreserveMandateAndVotes() public {

        fundAndInstall();
        vm.prank(alice);
        dao.resign(1, direct(alice));
        uint id = openConsultation();
        castVote(id, alice, alice);
        bytes32 domain = dao.domainSeparator();

        PropertyDAOV2 next = new PropertyDAOV2();
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        next.initialize(address(property), DEED, "ipfs://atto", address(fees), address(this));

        vm.expectRevert(Initializable.InvalidInitialization.selector);
        dao.initialize(address(property), DEED, "ipfs://atto", address(fees), address(this));

        bytes32 adminSlot = bytes32(uint(keccak256("eip1967.proxy.admin")) - 1);
        ProxyAdmin admin = ProxyAdmin(address(uint160(uint(vm.load(address(dao), adminSlot)))));
        ITransparentUpgradeableProxy proxy = ITransparentUpgradeableProxy(address(dao));
        assertEq(admin.owner(), daoUpgradeOwner);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        admin.upgradeAndCall(proxy, address(next), "");

        vm.prank(daoUpgradeOwner);
        admin.upgradeAndCall(proxy, address(next), "");

        assertEq(PropertyDAOV2(address(dao)).version(), 2);
        assertEq(dao.domainSeparator(), domain);
        assertEq(dao.activeMandate(), 0);
        assertEq(address(dao.fees()), address(fees));
        assertEq(fees.dao(), address(dao));
        (, uint weight) = dao.ballots(id, alice);
        assertEq(weight, VALUE / 2);

        vm.prank(daoUpgradeOwner);
        admin.renounceOwnership();
        assertEq(admin.owner(), address(0));
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, daoUpgradeOwner));
        vm.prank(daoUpgradeOwner);
        admin.upgradeAndCall(proxy, address(next), "");

        vm.warp(dao.getConsultation(id).closesAt + 1);
        assertEq(uint(dao.recordOutcome(id)), uint(AbstractDAO.Outcome.Elected));
        assertTrue(fees.position(alice).active);
    }



    function test_requiresFullDepositAndIgnoresDirectTransfers() public {

        fund(alice, BASE + EXTRA - 1);

        vm.expectRevert("Mandate funding unavailable");
        vm.prank(alice);
        dao.acceptInitialMandate(1, DEED, direct(alice));

        vm.prank(alice);
        property.transfer(address(fees), 1);
        assertEq(fees.depositedBalance(alice), BASE + EXTRA - 1);

        fund(alice, 1);
        install();

        assertEq(property.balanceOf(address(fees)), BASE + EXTRA + 1);
        assertEq(fees.position(alice).availableBase, BASE);
        assertEq(fees.position(alice).availableExtra, EXTRA);
        assertEq(dao.activeMandate(), 1);
    }



    function test_linkedTAGDiscountCountsWalletAndDepositAtTheirValue() public {

        uint amount = 1_000_000 * UNIT;
        FeesPool(pool).issueTAG(alice, amount, 2 * amount);

        TAGToken otherTAG = new TAGToken(address(this), "ITA03A");
        FeesPool otherPool = new FeesPool(address(otherTAG));
        otherTAG.setPool(address(otherPool));
        otherPool.issueTAG(alice, amount, 21 * amount);

        vm.startPrank(alice);
        otherTAG.transfer(address(fees), amount);
        fees.depositTAG(amount / 2);
        vm.stopPrank();
        fundAndInstall();

        assertEq(address(fees.tag()), address(tag));
        vm.warp(vm.getBlockTimestamp() + YEAR);
        PropertyFees.Position memory position = fees.position(alice);
        assertEq(position.debtUSDT, ANNUAL - 120_000 * UNIT);
        assertEq(position.depositedTAG, amount / 2);
        assertEq(position.lockedTAG, position.debtUSDT / 2);
        assertEq(position.lockedExtra, 0);
    }



    function test_depositedTAGDelaysSuspensionAndUnlocksOnFullPayment() public {

        uint additional = 500_000 * UNIT;
        FeesPool(pool).issueTAG(alice, additional, additional);
        vm.prank(alice);
        fees.depositTAG(additional);
        fundAndInstall();

        uint annual = ANNUAL - 30_000 * UNIT;
        uint suspensionAt = vm.getBlockTimestamp() + Math.ceilDiv((EXTRA + additional - 1) * YEAR + 1, annual);
        vm.warp(suspensionAt - 1);
        assertFalse(fees.position(alice).suspended);

        vm.warp(suspensionAt);
        assertTrue(fees.position(alice).suspended);
        assertStatus(suspensionAt, IPropertySuspension.Status.Suspended);

        fees.refreshTerms();
        vm.startPrank(alice);
        fees.pay(annual);
        assertEq(fees.position(alice).lockedTAG, additional);
        vm.expectRevert("TAG unavailable");
        fees.withdrawTAG(1);
        fees.pay(type(uint).max);
        assertEq(fees.position(alice).lockedTAG, 0);
        assertFalse(fees.position(alice).suspended);
        fees.withdrawTAG(additional);
        vm.stopPrank();

        assertStatus(suspensionAt - 1, IPropertySuspension.Status.NotSuspended);
        assertEq(tag.balanceOf(alice), additional);
        assertEq(fees.position(alice).depositedTAG, 0);
    }



    function test_TAGDiscountStopsAtZeroAndKeepsMinimumPropertyDeposit() public {

        FeesPool(pool).issueTAG(alice, VALUE, VALUE);
        vm.prank(alice);
        fees.depositTAG(VALUE);
        fund(alice, BASE + EXTRA - 1);
        assertFalse(fees.canStartMandate(alice));

        fund(alice, 1);
        install();
        vm.warp(vm.getBlockTimestamp() + YEAR);

        assertEq(fees.position(alice).debtUSDT, 0);
        assertEq(fees.position(alice).withdrawableTAG, VALUE);
    }



    function test_averageSupportsFullRangeTAGBalances() public {

        FeesPool(pool).issueTAG(alice, type(uint).max, VALUE);
        fundAndInstall();

        vm.warp(fees.nextTermsAt() + 1 days);
        vm.prank(bob);
        fees.refreshTerms();
        assertEq(fees.position(alice).debtUSDT, 0);
    }



    function test_TAGValuationChangesDiscountAndCoverageAtNextObservation() public {

        uint amount = 500_000 * UNIT;
        FeesPool(pool).issueTAG(alice, amount, 2 * amount);

        vm.prank(alice);
        fees.depositTAG(amount);
        fundAndInstall();
        uint startsAt = vm.getBlockTimestamp();

        vm.warp(startsAt + YEAR);
        vm.prank(pool);
        tag.updateValue(amount);

        uint firstYear = ANNUAL - 60_000 * UNIT;
        assertEq(fees.position(alice).debtUSDT, firstYear);
        assertEq(fees.position(alice).lockedTAG, firstYear / 2);

        uint boundary = startsAt + 13 * fees.TERMS_PERIOD();
        vm.warp(boundary);
        uint previousTermsDebt = Math.ceilDiv(firstYear * (boundary - startsAt), YEAR);
        assertEq(fees.position(alice).debtUSDT, previousTermsDebt);
        assertEq(fees.position(alice).lockedTAG, amount);

        uint snapshot = vm.snapshotState();
        fees.refreshTerms();
        vm.warp(boundary + 10 days);
        uint expected = Math.ceilDiv(firstYear * (boundary - startsAt) + (ANNUAL - 30_000 * UNIT) * 10 days, YEAR);
        assertEq(fees.position(alice).debtUSDT, expected);

        assertTrue(vm.revertToState(snapshot));
        vm.prank(pool);
        tag.updateValue(2 * amount);
        vm.warp(boundary + 10 days);
        vm.prank(bob);
        fees.refreshTerms();
        assertEq(fees.position(alice).debtUSDT, expected);
    }



    function test_otherPropertyCannotBeDepositedAndDoesNotAffectCoverage() public {

        Property other = new Property("Other Property", "OTHER", "ITA03A", address(this), alice, VALUE);
        FeesPool(pool).allow(address(other));
        other.setPool(pool);
        uint amount = other.totalSupply() / 2;

        vm.startPrank(alice);
        other.approve(address(fees), amount);
        (bool accepted,) = address(fees).call(abi.encodeWithSignature("depositProperty(address,uint256)", other, amount));
        assertFalse(accepted);
        assertEq(other.balanceOf(address(fees)), 0);

        other.transfer(address(fees), amount);
        vm.stopPrank();
        fundAndInstall();

        vm.warp(vm.getBlockTimestamp() + YEAR);
        PropertyFees.Position memory position = fees.position(alice);
        assertEq(position.debtUSDT, ANNUAL);
        assertEq(position.deposited, BASE + EXTRA);
        assertEq(position.lockedExtra, ANNUAL);
        assertEq(position.depositedTAG, 0);
    }



    function test_TAGWithdrawalAfterMandateKeepsOnlyLockedTokens() public {

        uint amount = 1_000_000 * UNIT;
        FeesPool(pool).issueTAG(alice, amount, amount);

        vm.prank(alice);
        fees.depositTAG(amount);
        fundAndInstall();

        vm.warp(vm.getBlockTimestamp() + YEAR);
        vm.prank(alice);
        dao.resign(1, direct(alice));

        PropertyFees.Position memory closed = fees.position(alice);
        assertFalse(closed.active);
        assertEq(closed.depositedTAG, amount);
        assertEq(closed.lockedTAG, ANNUAL - 60_000 * UNIT);
        assertEq(closed.lockedTAG + closed.withdrawableTAG, amount);

        vm.startPrank(alice);
        vm.expectRevert("TAG unavailable");
        fees.withdrawTAG(closed.withdrawableTAG + 1);
        fees.withdrawTAG(closed.withdrawableTAG);
        fees.pay(type(uint).max);
        fees.withdrawTAG(closed.lockedTAG);
        vm.stopPrank();

        assertEq(tag.balanceOf(alice), amount);
    }



    function test_extraExhaustionIsHistoricalWithoutTransactionAndPartialPaymentKeepsLocks() public {

        fundAndInstall();
        uint startsAt = vm.getBlockTimestamp();
        uint suspensionAt = startsAt + Math.ceilDiv((EXTRA - 1) * YEAR + 1, ANNUAL);

        vm.warp(suspensionAt - 1);
        assertGt(fees.position(alice).availableExtra, 0);
        assertFalse(fees.position(alice).suspended);

        vm.warp(suspensionAt);
        assertEq(fees.position(alice).availableExtra, 0);
        assertTrue(fees.position(alice).suspended);
        assertStatus(suspensionAt, IPropertySuspension.Status.Suspended);

        vm.warp(startsAt + 2 * YEAR);
        assertEq(fees.position(alice).lockedBase, 260_000 * UNIT);

        vm.prank(alice);
        assertEq(fees.pay(ANNUAL), ANNUAL);
        assertEq(fees.position(alice).debtUSDT, ANNUAL);
        assertEq(fees.position(alice).lockedBase, 260_000 * UNIT);

        fund(alice, 100_000 * UNIT);
        assertTrue(fees.position(alice).suspended);

        vm.warp(vm.getBlockTimestamp() + 1 days);
        vm.startPrank(alice);
        uint paid = fees.pay(2 * ANNUAL);
        fees.withdraw(100_000 * UNIT);
        vm.stopPrank();

        assertEq(usdt.balanceOf(treasury), ANNUAL + paid);
        assertEq(fees.position(alice).debtUSDT, 0);
        assertEq(fees.position(alice).lockedBase, 0);
        assertEq(fees.position(alice).availableExtra, EXTRA);
        assertStatus(suspensionAt - 1, IPropertySuspension.Status.NotSuspended);
        assertStatus(suspensionAt, IPropertySuspension.Status.Suspended);
        assertStatus(vm.getBlockTimestamp(), IPropertySuspension.Status.NotSuspended);
    }



    function test_debtGrowsBeyondAllCollateralAndFormerBeneficiaryCanRedeem() public {

        fundAndInstall();
        vm.warp(vm.getBlockTimestamp() + 10 * YEAR);

        assertEq(fees.position(alice).lockedBase, BASE);
        assertEq(fees.position(alice).lockedExtra, EXTRA);
        assertEq(fees.position(alice).debtUSDT, 10 * ANNUAL);

        while (fees.nextTermsAt() <= vm.getBlockTimestamp()) {
            vm.prank(bob);
            fees.refreshTerms();
        }
        assertEq(fees.position(alice).debtUSDT, 10 * ANNUAL);

        uint endsAt = vm.getBlockTimestamp() + YEAR;
        vm.warp(endsAt);
        vm.prank(alice);
        dao.resign(1, direct(alice));
        vm.warp(endsAt + YEAR);

        assertEq(dao.activeMandate(), 0);
        assertEq(fees.position(alice).debtUSDT, 11 * ANNUAL);
        assertStatus(endsAt - 1, IPropertySuspension.Status.Suspended);
        assertStatus(endsAt, IPropertySuspension.Status.Unknown);

        vm.expectRevert("Collateral unavailable");
        vm.prank(alice);
        fees.withdraw(1);

        vm.startPrank(alice);
        fees.pay(11 * ANNUAL);
        fees.withdraw(BASE + EXTRA);
        vm.stopPrank();

        assertEq(property.balanceOf(address(fees)), 0);
        assertEq(property.balanceOf(alice), VALUE / 2);
        assertEq(usdt.balanceOf(treasury), 11 * ANNUAL);
    }



    function test_appliesPeriodAverageEvenWhenAnyoneRefreshesLate() public {

        uint amount = 3_000_000 * UNIT;
        FeesPool(pool).issueTAG(bob, 2 * amount, 2 * amount);
        fundAndInstall();
        uint start = vm.getBlockTimestamp();
        uint boundary = fees.nextTermsAt();
        assertEq(boundary - start, 30 days);

        vm.warp(start + 10 days);
        vm.prank(bob);
        tag.transfer(alice, amount);
        vm.prank(alice);
        property.transfer(bob, amount);

        vm.warp(start + 15 days);
        vm.prank(alice);
        fees.depositTAG(amount);

        vm.warp(start + 20 days);
        vm.prank(bob);
        property.transfer(alice, amount);

        vm.warp(boundary - 1);
        vm.prank(bob);
        tag.transfer(alice, amount);
        vm.prank(alice);
        tag.transfer(bob, amount);

        vm.warp(boundary + 10 days);
        uint secondRate = ANNUAL - 60_000 * UNIT;
        uint expected = Math.ceilDiv(ANNUAL * 30 days + secondRate * 10 days, YEAR);
        assertEq(fees.position(alice).debtUSDT, expected);

        vm.prank(bob);
        fees.refreshTerms();
        assertEq(fees.position(alice).debtUSDT, expected);
        assertEq(fees.nextTermsAt(), boundary + 30 days);
    }



    function test_settlementPreservesFractionsAndWithdrawalRequiresFullPayment() public {

        fund(alice, BASE + EXTRA + 1);
        install();
        uint startsAt = vm.getBlockTimestamp();

        for (uint elapsed = 1; elapsed <= 10; elapsed++) {
            vm.warp(startsAt + elapsed);
            vm.prank(alice);
            property.transfer(bob, 1);

            vm.prank(bob);
            property.transfer(alice, 1);

            fees.refreshTerms();
        }

        uint due = Math.ceilDiv(ANNUAL * 10, YEAR);
        assertEq(fees.position(alice).debtUSDT, due);

        vm.startPrank(alice);
        assertEq(fees.pay(due - 1), due - 1);
        vm.expectRevert("Collateral unavailable");
        fees.withdraw(1);
        assertEq(usdt.balanceOf(treasury), due - 1);
        assertEq(fees.position(alice).deposited, BASE + EXTRA + 1);

        assertEq(fees.pay(due), 1);
        fees.withdraw(1);
        vm.stopPrank();

        assertEq(fees.position(alice).deposited, BASE + EXTRA);
        assertEq(usdt.balanceOf(treasury), due);
    }



    function test_snapshotCountsDepositsOnceAndAllowsLateFundingForReplacement() public {

        fundAndInstall();
        uint id = openConsultation();
        vm.prank(bob);
        dao.nominate(id, DEED, direct(bob));

        fund(bob, BASE + EXTRA);
        castVote(id, alice, bob);
        castVote(id, bob, bob);

        (address choice, uint weight) = dao.ballots(id, alice);
        assertEq(choice, bob);
        assertEq(weight, VALUE / 2);
        assertEq(dao.getConsultation(id).participation, VALUE);

        vm.expectRevert("Wallet not eligible");
        vm.prank(address(fees));
        dao.vote(id, bob, new bytes[](0), direct(address(fees)));

        vm.warp(dao.getConsultation(id).closesAt + 1);
        assertEq(uint(dao.recordOutcome(id)), uint(AbstractDAO.Outcome.Elected));
        assertEq(dao.activeMandate(), 2);

        assertTrue(fees.position(bob).active);
        assertFalse(fees.position(alice).active);
        assertGt(fees.position(alice).debtUSDT, 0);
        assertEq(fees.position(bob).debtUSDT, 0);
        assertEq(property.balanceOf(address(fees)), 2 * (BASE + EXTRA));
    }



    function test_unfundedWinnerLeavesMandateVacant() public {

        fundAndInstall();
        uint id = openConsultation();

        vm.prank(bob);
        dao.nominate(id, DEED, direct(bob));
        castVote(id, bob, bob);

        vm.warp(dao.getConsultation(id).closesAt + 1);
        assertEq(uint(dao.recordOutcome(id)), uint(AbstractDAO.Outcome.CandidateBelowMinimum));
        assertEq(dao.activeMandate(), 0);
        assertFalse(fees.position(alice).active);
    }



    function test_voterWithAllTokensInCustodyProvesZeroWalletBalance() public {

        fund(alice, VALUE / 2);
        install();
        uint id = openConsultation();

        vm.expectRevert();
        vm.prank(alice);
        dao.vote(id, alice, new bytes[](0), direct(alice));

        castVote(id, alice, alice);
        (, uint weight) = dao.ballots(id, alice);
        assertEq(weight, VALUE / 2);
    }


    function test_inheritAtLastSecondAndPay() public {

        FeesPool(pool).issueTAG(alice, UNIT, UNIT);
        vm.prank(alice);
        fees.depositTAG(UNIT);
        fundAndInstall();
        vm.prank(alice);
        dao.setSuccessor(bob, direct(alice));

        vm.expectRevert("Succession unavailable");
        vm.prank(bob);
        dao.acceptSuccession(DEED, direct(bob));

        vm.warp(dao.mandateExpiration());
        dao.syncDAO();
        assertEq(dao.consultationCount(), 0);
        assertEq(uint(dao.mandateStatus()), uint(AbstractDAO.Status.AwaitingSuccession));
        PropertyFees.Position memory previous = fees.position(alice);
        assertEq(previous.withdrawable, 0);
        assertEq(previous.withdrawableTAG, 0);
        vm.warp(dao.successionDeadline() - 1);
        assertEq(previous.debtUSDT, fees.position(alice).debtUSDT);
        vm.expectRevert("Mandate not active");
        vm.prank(alice);
        dao.renewMandate(VALUE, direct(alice));

        uint free = property.balanceOf(alice);
        vm.prank(bob);
        dao.acceptSuccession(DEED, direct(bob));
        PropertyFees.Position memory current = fees.position(bob);
        assertTrue(current.suspended);
        assertEq(current.debtUSDT, previous.debtUSDT);
        assertEq(current.lockedBase, previous.lockedBase);
        assertEq(current.lockedExtra, previous.lockedExtra);
        assertEq(current.lockedTAG, UNIT);
        assertEq(current.depositedTAG, UNIT);
        assertEq(fees.position(alice).deposited, 0);
        assertEq(fees.position(alice).debtUSDT, 0);
        assertEq(property.balanceOf(alice), free);
        assertEq(property.totalSupply(), VALUE);
        dao.syncDAO();
        assertEq(dao.consultationCount(), 0);
        usdt.mint(bob, VALUE);
        vm.startPrank(bob);
        usdt.approve(address(fees), VALUE);
        fees.pay(VALUE);
        vm.stopPrank();
        assertEq(uint(dao.mandateStatus()), uint(AbstractDAO.Status.Active));
    }


    function test_expiredSuccessorBurnAndSecondBurn() public {

        fundAndInstall();
        fund(bob, BASE + EXTRA);
        vm.prank(alice);
        dao.setSuccessor(bob, direct(alice));
        vm.warp(dao.successionDeadline());
        vm.expectRevert("Succession unavailable");
        vm.prank(bob);
        dao.acceptSuccession(DEED, direct(bob));
        uint gasBefore = gasleft();
        dao.syncDAO();
        emit log_named_uint("Expiry gas", gasBefore - gasleft());
        dao.syncDAO();
        assertEq(dao.consultationCount(), 0);
        assertEq(fees.depositedBalance(bob), BASE + EXTRA);
        assertEq(fees.depositedBalance(alice), EXTRA);
        assertGt(fees.position(alice).debtUSDT, 0);
        assertEq(property.totalSupply(), VALUE - BASE);
        assertEq(dao.candidateMinimum(), BASE * 3 / 4);
        assertEq(fees.minimumExtra(), EXTRA * 3 / 4);
        uint id = openConsultation();
        assertEq(dao.getConsultation(id).eligibleWeight, VALUE - BASE);
        vm.prank(bob);
        dao.nominate(id, DEED, direct(bob));
        castVote(id, bob, bob);
        vm.warp(dao.getConsultation(id).closesAt);
        dao.syncDAO();
        assertEq(dao.activeMandate(), 2);
        vm.warp(dao.mandateExpiration());
        dao.syncDAO();
        assertEq(property.totalSupply(), VALUE * 9 / 16);
        assertEq(fees.depositedBalance(alice), EXTRA);
        assertEq(property.balanceOf(address(fees)), EXTRA * 2 + BASE / 4);
        vm.warp(vm.getBlockTimestamp() + 1);
        (,uint supply) = property.feeTermsBefore(vm.getBlockTimestamp());
        assertEq(supply, property.totalSupply());
    }


    function test_finalTermReleasesWithoutBurn() public {

        vm.warp(dao.destinationEnd() - YEAR);
        fundAndInstall();
        assertEq(dao.mandateExpiration(), dao.destinationEnd());
        vm.warp(dao.destinationEnd());
        dao.syncDAO();
        dao.syncDAO();
        assertEq(uint(dao.mandateStatus()), uint(AbstractDAO.Status.Terminated));
        assertEq(property.totalSupply(), VALUE);
        assertGt(fees.position(alice).withdrawable, 0);
    }


    function testFuzz_renewAndChangeSuccessor(uint32 elapsed) public {

        fundAndInstall();
        uint first = dao.mandateExpiration();
        vm.warp(vm.getBlockTimestamp() + bound(elapsed, 1, YEAR));
        vm.startPrank(alice);
        dao.setSuccessor(bob, direct(alice));
        dao.setSuccessor(address(4321), direct(alice));
        dao.removeSuccessor(direct(alice));
        assertEq(dao.successor(), address(0));
        dao.setSuccessor(bob, direct(alice));
        vm.expectRevert("Fees outstanding");
        dao.renewMandate(0, direct(alice));
        dao.renewMandate(VALUE, direct(alice));
        uint renewed = dao.mandateExpiration();
        assertGt(renewed, first);
        dao.renewMandate(0, direct(alice));
        assertEq(dao.mandateExpiration(), renewed);
        assertEq(dao.successor(), bob);
        assertEq(fees.position(alice).debtUSDT, 0);
        vm.stopPrank();
    }


    function test_custodyIsPermanent() public {

        vm.expectRevert("Custody unavailable");
        property.setCustody(address(fees));
        vm.expectRevert("Only custody");
        property.burnExpiredBase();
        vm.expectRevert("Only fee DAO");
        fees.expire(alice);
    }


    function fundAndInstall() private {

        fund(alice, BASE + EXTRA);
        install();
    }


    function install() private {

        vm.warp(vm.getBlockTimestamp() + fees.TERMS_PERIOD());
        vm.prank(alice);
        dao.acceptInitialMandate(1, DEED, direct(alice));
    }


    function fund(address wallet, uint amount) private {

        vm.prank(wallet);
        fees.deposit(amount);
    }


    function assertStatus(uint timestamp, IPropertySuspension.Status expected) private view {

        assertEq(uint(fees.statusAt(address(property), alice, timestamp)), uint(expected));
    }


    function castVote(uint id, address voter, address choice) private {

        bytes memory leafNode = balanceLeaves[voter];
        bytes[] memory proof = new bytes[](leafNode.length == 0 ? 1 : 2);
        proof[0] = rootBranch;
        if (leafNode.length != 0) proof[1] = leafNode;

        vm.prank(voter);
        dao.vote(id, choice, proof, direct(voter));
    }


    function direct(address wallet) private pure returns(AbstractDAO.Authorization memory) {

        return AbstractDAO.Authorization(wallet, 0, "");
    }



    function openConsultation() private returns(uint id) {

        if (dao.activeMandate() != 0) {
            vm.warp(vm.getBlockTimestamp() + 1 days);
            vm.prank(alice);
            dao.resign(1, direct(alice));
        }
        uint snapshotBlock = vm.getBlockNumber();
        vm.roll(snapshotBlock + 1);

        bytes[16] memory children;
        bytes memory supplyLeaf = storageLeaf(children, keccak256(abi.encode(uint(2))), property.totalSupply());
        balanceLeaves[alice] = storageLeaf(children, balanceKey(alice), property.balanceOf(alice));
        balanceLeaves[bob] = storageLeaf(children, balanceKey(bob), property.balanceOf(bob));

        bytes memory branch;
        for (uint i; i < children.length; i++) {
            branch = bytes.concat(branch, children[i].length == 0 ? abi.encodePacked(hex"80") : children[i]);
        }
        rootBranch = list(bytes.concat(branch, hex"80"));

        bytes[] memory supplyProof = new bytes[](2);
        supplyProof[0] = rootBranch;
        supplyProof[1] = supplyLeaf;

        bytes memory account = list(bytes.concat(
            hex"8080", item(abi.encode(keccak256(rootBranch))), item(abi.encode(address(property).codehash))
        ));
        bytes[] memory accountProof = new bytes[](1);
        accountProof[0] = leaf(keccak256(abi.encodePacked(address(property))), account);

        bytes memory header = list(bytes.concat(
            hex"808080", item(abi.encode(keccak256(accountProof[0]))), hex"80808080",
            number(snapshotBlock), hex"808080808080"
        ));
        vm.setBlockhash(snapshotBlock, keccak256(header));

        vm.prank(alice);
        dao.syncDAO();
        id = dao.consultationCount();
        vm.prank(alice);
        dao.nominate(id, DEED, direct(alice));

        dao.recordSnapshot(id, header, accountProof, supplyProof);
    }


    function storageLeaf(bytes[16] memory children, bytes32 key, uint value) private pure returns(bytes memory) {

        if (value == 0) return "";

        uint branch = uint(key) >> 252;
        bytes32 compact = bytes32((uint(key) & (type(uint).max >> 4)) | (uint(3) << 252));
        bytes memory encoded = list(bytes.concat(item(abi.encode(compact)), item(number(value))));

        children[branch] = item(abi.encode(keccak256(encoded)));
        return encoded;
    }


    function balanceKey(address wallet) private pure returns(bytes32) {

        return keccak256(abi.encode(keccak256(abi.encode(wallet, uint(0)))));
    }


    function walletWithNewBranch() private view returns(address) {

        uint supplyBranch = uint(keccak256(abi.encode(uint(2)))) >> 252;
        uint aliceBranch = uint(balanceKey(alice)) >> 252;
        assertNotEq(supplyBranch, aliceBranch);

        for (uint i = 100; i < 200; i++) {
            address wallet = address(uint160(i));
            uint branch = uint(balanceKey(wallet)) >> 252;
            if (branch != supplyBranch && branch != aliceBranch) return wallet;
        }
        revert("No unused branch");
    }


    function leaf(bytes32 key, bytes memory value) private pure returns(bytes memory) {

        return list(bytes.concat(item(abi.encodePacked(hex"20", key)), item(value)));
    }


    function number(uint value) private pure returns(bytes memory) {

        bytes memory raw;
        for (; value != 0; value >>= 8) raw = bytes.concat(bytes1(uint8(value)), raw);
        return item(raw);
    }


    function item(bytes memory raw) private pure returns(bytes memory) {

        if (raw.length == 1 && uint8(raw[0]) < 128) return raw;
        if (raw.length < 56) return bytes.concat(bytes1(uint8(128 + raw.length)), raw);
        return bytes.concat(hex"b8", bytes1(uint8(raw.length)), raw);
    }


    function list(bytes memory raw) private pure returns(bytes memory) {

        if (raw.length < 56) return bytes.concat(bytes1(uint8(192 + raw.length)), raw);
        return bytes.concat(hex"f8", bytes1(uint8(raw.length)), raw);
    }
}
