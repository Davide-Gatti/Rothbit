// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {LendingPool} from "../src/Lending/LendingPool.sol";
import {LendingStorage} from "../src/Lending/LendingStorage.sol";
import {TagPriceFeed} from "../src/Lending/TagPriceFeed.sol";
import {BeneficiaryRegistry, IFeeLending} from "../src/BeneficiaryRegistry.sol";
import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {TransparentUpgradeableProxy, ITransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ProxyAdmin} from "@openzeppelin/contracts/proxy/transparent/ProxyAdmin.sol";

import {PropertyFees} from "../src/PropertyFees.sol";
import {Governance} from "../src/Governance.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG as TAGToken} from "../src/Tokens/TAG.sol";



contract FeesUSDT is ERC20 {

    constructor() ERC20("Test USD", "USDT") {}

    function decimals() public pure override returns(uint8) { return 6; }
    function mint(address wallet, uint amount) external { _mint(wallet, amount); }
}



contract FeesPool {

    address public immutable TAG;
    address public beneficiaryRegistry;

    function setBeneficiaryRegistry(address registry) external { beneficiaryRegistry = registry; }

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
}



/// @dev La fixture eredita l'inizializzatore e aggiunge solo un getter senza stato.
/// @custom:oz-upgrades-unsafe-allow missing-initializer
contract GovernanceV2 is Governance {

    function version() external pure returns(uint) { return 2; }
}



contract PropertyFeesTest is Test {

    uint constant UNIT = 10**6;
    uint constant VALUE = 21_000_000 * UNIT;
    uint constant BASE = 2_100_000 * UNIT;
    uint constant EXTRA = 1_000_000 * UNIT;
    uint constant YEAR = 365 days;
    uint constant ANNUAL = 630_000 * UNIT;
    bytes32 constant DEED = keccak256("Atto");

    address alice = makeAddr("Alice");
    address bob;
    address treasury = makeAddr("Rothbit");
    address governanceUpgradeOwner = makeAddr("Governance Upgrade Owner");
    address pool;

    FeesUSDT usdt;
    Property property;
    TAGToken tag;
    PropertyFees fees;
    Governance governance;

    function setUp() public {

        vm.warp(100 days);
        bob = makeAddr("Bob");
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
        governance = deployGovernance(fees);
        fees.setGovernance(address(governance));
        property.setCustody(address(fees));
        BeneficiaryRegistry registry = new BeneficiaryRegistry(address(this));
        FeesPool(pool).setBeneficiaryRegistry(address(registry));
        registry.register(property);
        governance.registerInitialDesignation(alice);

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
            abi.encodeCall(PropertyFees.initialize, (address(property), address(usdt), treasury, owner))
        )));
    }



    function deployGovernance(PropertyFees custody) private returns(Governance) {

        return Governance(address(new TransparentUpgradeableProxy(
            address(new Governance()),
            governanceUpgradeOwner,
            abi.encodeCall(Governance.initialize, (address(property), DEED, "ipfs://atto", address(custody), address(this)))
        )));
    }



    function test_onlyCurrentOwnerCanLinkGovernanceOnce() public {

        PropertyFees unlinked = deployFees(alice);
        Governance candidate = deployGovernance(unlinked);

        vm.prank(alice);
        unlinked.transferOwnership(bob);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        unlinked.setGovernance(address(candidate));

        vm.prank(bob);
        unlinked.setGovernance(address(candidate));
        assertEq(unlinked.governance(), address(candidate));

        vm.prank(bob);
        vm.expectRevert("Invalid fee Governance");
        unlinked.setGovernance(address(candidate));
    }



    function test_onlyCurrentOwnerCanChangeTreasury() public {

        fees.transferOwnership(bob);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        fees.setTreasury(alice);

        vm.startPrank(bob);
        vm.expectRevert("Invalid treasury");
        fees.setTreasury(address(0));
        vm.expectRevert("Invalid treasury");
        fees.setTreasury(address(fees));
        assertEq(fees.treasury(), treasury);

        vm.expectEmit(true, true, false, false, address(fees));
        emit PropertyFees.TreasuryChanged(treasury, bob);
        fees.setTreasury(bob);
        assertEq(fees.treasury(), bob);
        vm.stopPrank();
    }



    function test_newTreasuryReceivesOnlyFuturePaymentsIncludingOutstandingDebt() public {

        fundAndInstall();
        skip(30 days);
        uint due = fees.position(alice).debtUSDT;
        assertGt(due, UNIT);

        vm.prank(alice);
        fees.pay(UNIT);
        fees.setTreasury(bob);
        vm.prank(alice);
        fees.pay(due);

        assertEq(usdt.balanceOf(treasury), UNIT);
        assertEq(usdt.balanceOf(bob), due - UNIT);
        assertEq(fees.position(alice).debtUSDT, 0);
    }



    function test_upgradePreservesMandateAndCustody() public {

        fundAndInstall();
        vm.warp(vm.getBlockTimestamp() + 30 days);
        uint debt = fees.position(alice).debtUSDT;
        assertGt(debt, 0);

        PropertyFees next = new PropertyFees();
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        next.initialize(address(property), address(usdt), treasury, alice);

        bytes32 adminSlot = bytes32(uint(keccak256("eip1967.proxy.admin")) - 1);
        ProxyAdmin admin = ProxyAdmin(address(uint160(uint(vm.load(address(fees), adminSlot)))));
        admin.upgradeAndCall(ITransparentUpgradeableProxy(address(fees)), address(next), "");

        vm.expectRevert(Initializable.InvalidInitialization.selector);
        fees.initialize(address(property), address(usdt), treasury, alice);

        assertEq(fees.owner(), address(this));
        assertEq(fees.governance(), address(governance));
        assertEq(address(fees.property()), address(property));
        assertEq(address(fees.tag()), address(tag));
        assertEq(address(fees.USDT()), address(usdt));
        assertEq(fees.treasury(), treasury);
        assertEq(fees.collateral(), BASE);
        assertEq(property.balanceOf(address(fees)), BASE);
        assertEq(fees.depositedBalance(alice), BASE);
        assertEq(fees.position(alice).debtUSDT, debt);
        assertTrue(fees.position(alice).active);
    }



    function test_GovernanceUpgradeAndFreezePreserveVacancyAndAllowClaim() public {

        fundAndInstall();
        vm.prank(alice);
        governance.resign(1, direct(alice));
        bytes32 domain = governance.domainSeparator();

        GovernanceV2 next = new GovernanceV2();
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        next.initialize(address(property), DEED, "ipfs://atto", address(fees), address(this));

        vm.expectRevert(Initializable.InvalidInitialization.selector);
        governance.initialize(address(property), DEED, "ipfs://atto", address(fees), address(this));

        bytes32 adminSlot = bytes32(uint(keccak256("eip1967.proxy.admin")) - 1);
        ProxyAdmin admin = ProxyAdmin(address(uint160(uint(vm.load(address(governance), adminSlot)))));
        ITransparentUpgradeableProxy proxy = ITransparentUpgradeableProxy(address(governance));
        assertEq(admin.owner(), governanceUpgradeOwner);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        admin.upgradeAndCall(proxy, address(next), "");

        vm.prank(governanceUpgradeOwner);
        admin.upgradeAndCall(proxy, address(next), "");

        assertEq(GovernanceV2(address(governance)).version(), 2);
        assertEq(governance.domainSeparator(), domain);
        assertEq(governance.activeMandate(), 0);
        assertEq(address(governance.fees()), address(fees));
        assertEq(fees.governance(), address(governance));
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.Vacant));

        vm.prank(governanceUpgradeOwner);
        admin.renounceOwnership();
        assertEq(admin.owner(), address(0));
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, governanceUpgradeOwner));
        vm.prank(governanceUpgradeOwner);
        admin.upgradeAndCall(proxy, address(next), "");

        vm.prank(alice);
        governance.claimMandate(DEED, direct(alice));
        assertEq(governance.activeMandate(), 2);
        assertTrue(fees.position(alice).active);
    }



    function test_requiresFullDepositAndIgnoresDirectTransfers() public {

        fund(alice, BASE - 1);

        vm.expectRevert("Mandate funding unavailable");
        vm.prank(alice);
        governance.acceptInitialMandate(1, DEED, direct(alice));

        vm.prank(alice);
        property.transfer(address(fees), 1);
        assertEq(fees.depositedBalance(alice), BASE - 1);

        fund(alice, 1);
        install();

        assertEq(property.balanceOf(address(fees)), BASE + 1);
        assertEq(fees.position(alice).available, BASE);
        assertEq(governance.activeMandate(), 1);
    }



    function test_lendingDiscountTracksAvailableCashWithoutIncreasingGuarantee() public {

        TagPriceFeed feed = new TagPriceFeed(address(this), "ITA03A / USD", 1e8);
        LendingStorage.RiskConfig memory risk = LendingStorage.RiskConfig(5000, 7000, 500, 10000, 200, 8000, 400, 5000);
        LendingPool lending = LendingPool(address(new TransparentUpgradeableProxy(
            address(new LendingPool()), address(this), abi.encodeCall(LendingPool.initialize, (
                address(usdt), address(tag), address(this), risk, risk, address(feed), 48 hours
            ))
        )));
        BeneficiaryRegistry registry = fees.registry();
        registry.linkLending(address(tag), IFeeLending(address(lending)));
        vm.expectRevert("Invalid lending");
        registry.linkLending(address(tag), IFeeLending(address(lending)));

        FeesPool(pool).issueTAG(alice, EXTRA, EXTRA);
        vm.startPrank(alice);
        tag.approve(address(lending), EXTRA);
        lending.lend(address(tag), EXTRA);
        vm.stopPrank();
        fundAndInstall();
        uint from = vm.getBlockTimestamp();
        vm.warp(from + 15 days);
        feed.setPrice(1e8);
        usdt.mint(bob, EXTRA);
        vm.startPrank(bob);
        usdt.approve(address(lending), EXTRA);
        lending.lend(address(usdt), EXTRA);
        lending.borrow(address(tag), EXTRA / 2);
        tag.transfer(makeAddr("Terzo"), EXTRA / 2);
        vm.stopPrank();

        vm.warp(from + 47 days);
        // Il prestito riduce lo sconto al quindicesimo giorno, anche senza aggiornamenti intermedi.
        uint expected = Math.ceilDiv((ANNUAL - 60_000 * UNIT) * 15 days + (ANNUAL - 30_000 * UNIT) * 32 days, YEAR);
        PropertyFees.Position memory position = fees.position(alice);
        assertEq(position.debtUSDT, expected);
        assertGt(position.locked, 0);
    }



    function test_onlyLinkedTAGInWalletCountsAtItsValue() public {

        uint amount = 1_000_000 * UNIT;
        FeesPool(pool).issueTAG(alice, amount, 2 * amount);

        TAGToken otherTAG = new TAGToken(address(this), "ITA03A");
        FeesPool otherPool = new FeesPool(address(otherTAG));
        otherTAG.setPool(address(otherPool));
        otherPool.issueTAG(alice, amount, 21 * amount);

        vm.startPrank(alice);
        otherTAG.transfer(address(fees), amount);

        vm.stopPrank();
        fundAndInstall();

        assertEq(address(fees.tag()), address(tag));
        vm.warp(vm.getBlockTimestamp() + YEAR);
        PropertyFees.Position memory position = fees.position(alice);
        assertEq(position.debtUSDT, ANNUAL - 120_000 * UNIT);
        assertEq(position.locked, position.debtUSDT);
    }



    function test_fixedCollateralExcludesTAGAndTopUps() public {

        vm.expectRevert("Fixed collateral");
        fund(alice, BASE + 1);
        fundAndInstall();
        vm.expectRevert("Fixed collateral");
        fund(alice, 1);
        vm.prank(alice);
        (bool accepted,) = address(fees).call(abi.encodeWithSignature("depositTAG(uint256)", UNIT));
        assertFalse(accepted);
        assertEq(fees.position(alice).collateralUSDT, BASE);
    }



    function test_TAGDiscountStopsAtZeroAndKeepsMinimumPropertyDeposit() public {

        FeesPool(pool).issueTAG(alice, VALUE, VALUE);
        fund(alice, BASE - 1);
        vm.expectRevert("Mandate funding unavailable");
        install();

        fund(alice, 1);
        install();
        vm.warp(vm.getBlockTimestamp() + YEAR);

        assertEq(fees.position(alice).debtUSDT, 0);
        assertEq(tag.balanceOf(alice), VALUE);
    }



    function test_discountSupportsFullRangeTAGBalances() public {

        FeesPool(pool).issueTAG(alice, type(uint).max, VALUE);
        fundAndInstall();

        skip(1 days);
        vm.prank(bob);
        fees.refreshTerms();
        assertEq(fees.position(alice).debtUSDT, 0);
    }



    function test_TAGValuationChangesDiscountAndCoverageImmediately() public {

        uint amount = 500_000 * UNIT;
        FeesPool(pool).issueTAG(alice, amount, 2 * amount);

        fundAndInstall();
        uint startsAt = vm.getBlockTimestamp();

        vm.warp(startsAt + YEAR);
        vm.prank(pool);
        tag.updateValue(amount);

        uint firstYear = ANNUAL - 60_000 * UNIT;
        assertEq(fees.position(alice).debtUSDT, firstYear);
        assertEq(fees.position(alice).locked, firstYear);

        uint snapshot = vm.snapshotState();
        fees.refreshTerms();
        vm.warp(startsAt + YEAR + 10 days);
        uint expected = firstYear + Math.ceilDiv((ANNUAL - 30_000 * UNIT) * 10 days, YEAR);
        assertEq(fees.position(alice).debtUSDT, expected);

        assertTrue(vm.revertToState(snapshot));
        vm.warp(startsAt + YEAR + 10 days);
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
        assertEq(position.deposited, BASE);
        assertEq(position.locked, ANNUAL);
    }



    function test_partialPaymentRenewsFiveYearsAndPreservesSuccessor() public {

        vm.warp(1709164800); // 29 febbraio 2024 UTC
        fundAndInstall();
        uint first = governance.mandateExpiration();
        vm.prank(alice);
        governance.setSuccessor(bob, direct(alice));
        vm.warp(1740787200); // 1 marzo 2025 UTC
        uint expiration = 1898553600; // 1 marzo 2030 UTC
        uint due = fees.position(alice).debtUSDT;

        vm.expectEmit(true, false, false, true, address(governance));
        emit Governance.MandateRenewed(1, expiration);
        vm.prank(alice);
        assertEq(fees.pay(1), 1);
        assertEq(usdt.balanceOf(treasury), 1);
        assertEq(fees.position(alice).debtUSDT, due - 1);
        assertEq(fees.position(alice).deposited, BASE);
        assertEq(governance.mandateExpiration(), expiration);
        assertEq(governance.successor(), bob);
        assertEq(governance.successionDeadline(), expiration + 90 days);
        assertEq(property.burnAt(), expiration + 90 days);

        vm.warp(first + 90 days);
        governance.syncGovernance();
        assertEq(governance.activeMandate(), 1);
        assertTrue(fees.position(alice).active);
        assertEq(fees.registry().activeCustody(keccak256("ITA03A"), alice), address(fees));
        assertEq(property.pendingBurn(), 0);
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.Liquidatable));
    }


    function test_onlySuccessfulPaymentRenewsAndGraceRequiresFullBalance() public {

        fundAndInstall();
        uint first = governance.mandateExpiration();
        vm.startPrank(alice);
        vm.expectRevert("Only fee custody");
        governance.renewAfterPayment(alice);
        vm.expectRevert("Nothing to pay");
        fees.pay(VALUE);
        skip(1 days);
        usdt.approve(address(fees), 0);
        vm.expectRevert();
        fees.pay(UNIT);
        assertEq(governance.mandateExpiration(), first);
        assertEq(property.burnAt(), first);
        usdt.approve(address(fees), VALUE);

        skip(Math.ceilDiv(BASE * YEAR, ANNUAL));
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.GracePeriod));
        vm.expectRevert("Full payment required");
        fees.pay(UNIT);
        assertEq(governance.mandateExpiration(), first);
        fees.pay(VALUE);
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.Active));
        assertGt(governance.mandateExpiration(), first);
        assertEq(property.burnAt(), governance.mandateExpiration());
        vm.stopPrank();
    }


    function test_paymentAtExpiryCannotReopenMandate() public {

        fundAndInstall();
        vm.prank(alice);
        governance.setSuccessor(bob, direct(alice));
        uint expiration = governance.mandateExpiration();
        vm.warp(expiration);
        vm.prank(alice);
        fees.pay(VALUE);
        assertEq(fees.position(alice).debtUSDT, 0);
        assertEq(governance.mandateExpiration(), expiration);
        assertEq(property.burnAt(), expiration + 90 days);
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.AwaitingSuccession));
        assertEq(fees.registry().activeCustody(keccak256("ITA03A"), alice), address(0));
    }


    function test_leapDayPaymentNeverShortensMandate() public {

        vm.warp(1709164800 - 2 days);
        fundAndInstall();
        vm.startPrank(alice);
        vm.warp(1709164800 - 1 hours);
        fees.pay(UNIT);
        uint first = governance.mandateExpiration();
        vm.warp(1709164800);
        fees.pay(UNIT);
        assertEq(governance.mandateExpiration(), first);
        vm.stopPrank();
    }


    function test_paymentReachesDestinationAndCancelsBurn() public {

        uint end = governance.destinationEnd();
        vm.warp(end - 6 * YEAR);
        fundAndInstall();
        assertGt(property.burnAt(), 0);
        skip(2 * YEAR);
        vm.prank(alice);
        fees.pay(UNIT);
        assertEq(governance.mandateExpiration(), end);
        assertEq(property.burnAt(), 0);
        vm.warp(end);
        governance.syncGovernance();
        assertEq(property.totalSupply(), VALUE);
    }



    function test_graceAndFullPaymentWithoutCheckpoint() public {

        fundAndInstall();
        uint first = governance.mandateExpiration();
        uint at = vm.getBlockTimestamp() + Math.ceilDiv(BASE * YEAR, ANNUAL);
        vm.warp(at - 1);
        assertEq(fees.position(alice).liquidatableAt, 0);
        vm.warp(at);
        assertEq(fees.position(alice).remainingUSDT, 0);
        assertEq(fees.position(alice).liquidatableAt, at + 30 days);
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.GracePeriod));
        vm.startPrank(alice);
        vm.expectRevert("Full payment required");
        fees.pay(UNIT);
        vm.expectRevert("Full payment required");
        governance.resign(1, direct(alice));
        vm.warp(at + 30 days - 1);
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.GracePeriod));
        vm.warp(at + 30 days);
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.Liquidatable));
        vm.expectEmit(true, false, false, true, address(fees));
        emit PropertyFees.Resumed(alice, at + 30 days);
        fees.pay(VALUE);
        vm.stopPrank();
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.Active));
        assertGt(governance.mandateExpiration(), first);
        assertEq(fees.position(alice).remainingUSDT, BASE);
        assertEq(fees.position(alice).liquidatableAt, 0);
        vm.expectRevert("Not liquidatable");
        vm.prank(bob);
        governance.liquidateMandate(1, BASE, DEED, direct(bob));
    }



    function test_liquidationReassignsOnlyCollateralAndCollectsCurrentPrice() public {

        fundAndInstall();
        vm.prank(alice);
        governance.setSuccessor(treasury, direct(alice));
        skip(2 * YEAR);
        vm.prank(pool);
        property.updateValue(VALUE / 2);
        uint at = vm.getBlockTimestamp();
        usdt.mint(bob, BASE);
        vm.startPrank(bob);
        usdt.approve(address(fees), BASE);
        vm.warp(at + 30 days - 1);
        vm.expectRevert("Not liquidatable");
        governance.liquidateMandate(1, BASE, DEED, direct(bob));

        vm.warp(at + 30 days);
        uint due = fees.position(alice).debtUSDT;
        uint price = fees.position(alice).collateralUSDT;
        assertEq(price, BASE / 2);
        vm.expectRevert("Price exceeds limit");
        governance.liquidateMandate(1, price - 1, DEED, direct(bob));
        vm.expectRevert("Deed mismatch");
        governance.liquidateMandate(1, price, bytes32(0), direct(bob));
        assertEq(governance.activeMandate(), 1);
        assertEq(governance.successor(), treasury);
        governance.liquidateMandate(1, price, DEED, direct(bob));
        vm.expectRevert("Mandate not active");
        governance.liquidateMandate(1, price, DEED, direct(bob));
        vm.stopPrank();

        assertEq(usdt.balanceOf(treasury), price);
        assertEq(usdt.balanceOf(bob), BASE - price);
        assertEq(fees.position(alice).debtUSDT, due - price);
        assertEq(fees.depositedBalance(alice), 0);
        assertEq(fees.position(bob).debtUSDT, 0);
        assertEq(fees.depositedBalance(bob), BASE);
        assertEq(property.balanceOf(address(fees)), BASE);
        assertEq(property.totalSupply(), VALUE);
        assertEq(governance.activeMandate(), 2);
        assertEq(governance.successor(), address(0));
        assertGe(governance.mandateExpiration(), vm.getBlockTimestamp() + 5 * YEAR);
        assertEq(fees.registry().activeCustody(keccak256("ITA03A"), alice), address(0));
        assertEq(fees.registry().activeCustody(keccak256("ITA03A"), bob), address(fees));
        assertFalse(fees.position(alice).active);
        uint expiration = governance.mandateExpiration();
        skip(1 days);
        vm.prank(alice);
        fees.pay(VALUE);
        assertEq(governance.mandateExpiration(), expiration);
        assertEq(property.burnAt(), expiration);
        assertEq(usdt.balanceOf(treasury), due);
    }



    function test_unpaidTakeoverRollsBackAndRefundsExistingDepositOnSuccess() public {

        fundAndInstall();
        fund(bob, BASE);
        skip(4 * YEAR);
        vm.prank(alice);
        vm.expectRevert("Same beneficiary");
        governance.liquidateMandate(1, BASE, DEED, direct(alice));
        vm.startPrank(bob);
        vm.expectRevert();
        governance.liquidateMandate(1, BASE, DEED, direct(bob));
        assertEq(governance.activeMandate(), 1);
        assertEq(fees.depositedBalance(alice), BASE);
        assertEq(fees.registry().activeCustody(keccak256("ITA03A"), alice), address(fees));
        usdt.mint(bob, BASE);
        usdt.approve(address(fees), BASE);
        governance.liquidateMandate(1, BASE, DEED, direct(bob));
        vm.stopPrank();
        assertEq(property.balanceOf(bob), VALUE / 2);
        assertEq(fees.depositedBalance(bob), BASE);
        assertEq(fees.position(alice).debtUSDT, 4 * ANNUAL - BASE);
    }



    function test_discountAppliesOnlyWhileHeldEvenWhenAnyoneRefreshesLate() public {

        uint amount = 3_000_000 * UNIT;
        FeesPool(pool).issueTAG(bob, 2 * amount, 2 * amount);
        fundAndInstall();
        uint start = vm.getBlockTimestamp();
        uint boundary = start + 27 days;

        vm.warp(start + 10 days);
        vm.prank(bob);
        tag.transfer(alice, amount);
        vm.prank(alice);
        property.transfer(bob, amount);

        vm.warp(start + 15 days);

        vm.warp(start + 20 days);
        vm.prank(bob);
        property.transfer(alice, amount);

        vm.warp(boundary - 1);
        vm.prank(bob);
        tag.transfer(alice, amount);
        vm.prank(alice);
        tag.transfer(bob, amount);

        vm.warp(boundary + 10 days);
        // Giorni 10–20: il TAG compensa la Property ceduta. Dal giorno 20 si sommano gli sconti.
        uint expected = Math.ceilDiv(ANNUAL * 20 days + (ANNUAL - 180_000 * UNIT) * 17 days, YEAR);
        assertEq(fees.position(alice).debtUSDT, expected);

        vm.prank(bob);
        fees.refreshTerms();
        assertEq(fees.position(alice).debtUSDT, expected);
    }



    function test_discountCannotCarryOverBeforeMandateOrBelowZero() public {

        FeesPool(pool).issueTAG(alice, VALUE, VALUE);
        skip(45 days);
        vm.prank(alice);
        tag.transfer(bob, VALUE);
        fundAndInstall();
        skip(7);
        vm.prank(bob);
        tag.transfer(alice, VALUE);
        skip(53 days);
        vm.prank(alice);
        tag.transfer(bob, VALUE);
        skip(11);
        assertEq(fees.position(alice).debtUSDT, Math.ceilDiv(ANNUAL * 18, YEAR));
    }



    function test_historicalGraceAfterRateChange() public {

        fundAndInstall();
        uint start = vm.getBlockTimestamp();
        vm.warp(start + YEAR);
        vm.prank(alice);
        property.transfer(bob, EXTRA);
        uint remaining = BASE - ANNUAL;
        uint at = start + YEAR + Math.ceilDiv(remaining * YEAR, ANNUAL + 60_000 * UNIT);
        vm.warp(at + 9 days);

        assertEq(fees.position(alice).liquidatableAt, at + 30 days);
        vm.expectEmit(true, false, false, true, address(fees));
        emit PropertyFees.GraceStarted(alice, at, at + 30 days);
        fees.refreshTerms();
        assertEq(fees.position(alice).liquidatableAt, at + 30 days);
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.GracePeriod));
    }



    function test_revaluationStartsGraceAtPriceChangeWithoutRepricingPastDebt() public {

        fundAndInstall();
        skip(2 * YEAR);
        uint at = vm.getBlockTimestamp();
        vm.prank(pool);
        property.updateValue(VALUE / 2);
        assertEq(fees.position(alice).debtUSDT, 2 * ANNUAL);
        assertEq(fees.position(alice).liquidatableAt, at + 30 days);
        skip(12 days);
        vm.expectEmit(true, false, false, true, address(fees));
        emit PropertyFees.GraceStarted(alice, at, at + 30 days);
        fees.refreshTerms();
        assertEq(fees.position(alice).liquidatableAt, at + 30 days);
    }



    function test_refreshManyChangesPreservesDebtAndLocks() public {

        fundAndInstall();
        uint from = vm.getBlockTimestamp();
        for (uint i = 1; i <= 130; i++) {

            vm.warp(from + i);
            if (i % 2 == 1) {
                vm.prank(alice);
                property.transfer(bob, EXTRA);
            } else {
                vm.prank(bob);
                property.transfer(alice, EXTRA);
            }
        }
        uint due = Math.ceilDiv((ANNUAL * 2 + 60_000 * UNIT) * 65, YEAR);
        assertEq(fees.position(alice).debtUSDT, due);
        // Il deposito e il ritiro di un altro portafoglio non devono elaborare lo storico di Alice.
        vm.startPrank(bob);
        fees.deposit(UNIT);
        fees.withdraw(UNIT);
        vm.stopPrank();
        vm.prank(alice);
        vm.expectRevert("Refresh pending fee changes");
        fees.pay(due);
        assertFalse(fees.refreshTerms());
        assertFalse(fees.refreshTerms());
        assertTrue(fees.refreshTerms());
        assertEq(fees.position(alice).debtUSDT, due);
        assertEq(fees.position(alice).locked, due);
        vm.prank(alice);
        assertEq(fees.pay(due), due);
    }



    function test_settlementPreservesFractionsAndFixedDeposit() public {

        fund(alice, BASE);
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
        assertEq(fees.position(alice).deposited, BASE);

        assertEq(fees.pay(due), 1);
        vm.expectRevert("Collateral unavailable");
        fees.withdraw(1);
        vm.stopPrank();

        assertEq(fees.position(alice).deposited, BASE);
        assertEq(usdt.balanceOf(treasury), due);
    }



    function test_claimAfterResignationRequiresFullDepositAndNoDebt() public {

        fundAndInstall();
        fund(bob, BASE - 1);
        vm.warp(vm.getBlockTimestamp() + 1 days);
        vm.prank(alice);
        governance.setSuccessor(bob, direct(alice));
        vm.prank(alice);
        governance.resign(1, direct(alice));
        governance.syncGovernance();
        assertEq(governance.successor(), address(0));
        assertGt(fees.position(alice).debtUSDT, 0);

        vm.expectRevert("Mandate funding unavailable");
        vm.prank(alice);
        governance.claimMandate(DEED, direct(alice));
        vm.expectRevert("Wallet not eligible");
        vm.prank(address(fees));
        governance.claimMandate(DEED, direct(address(fees)));
        vm.expectRevert("Mandate funding unavailable");
        vm.prank(bob);
        governance.claimMandate(DEED, direct(bob));

        fund(bob, 1);
        vm.prank(bob);
        governance.claimMandate(DEED, direct(bob));
        assertEq(governance.activeMandate(), 2);
        assertTrue(fees.position(bob).active);
        assertFalse(fees.position(alice).active);
        assertEq(property.totalSupply(), VALUE);
        assertEq(property.balanceOf(address(fees)), 2 * BASE);
    }



    function approveTakeover(address wallet) private {

        usdt.mint(wallet, VALUE);
        vm.prank(wallet);
        usdt.approve(address(fees), VALUE);
    }


    function test_expiredMandateChargesFullDepositAndReturnsExcess() public {

        fundAndInstall();
        // Alice conserva 6.300.000 Property nel wallet, oltre ai 2.100.000 depositati.
        vm.prank(alice);
        property.transfer(bob, 2_100_000 * UNIT);
        uint beforeBalance = property.balanceOf(bob);
        approveTakeover(bob);
        vm.warp(governance.mandateExpiration());
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.Expired));
        (uint price, uint retained, uint excess) = fees.takeoverQuote();
        assertEq(price, 3_000_000 * UNIT);
        assertEq(retained, 1_470_000 * UNIT);
        assertEq(excess, 630_000 * UNIT);
        uint debt = fees.position(alice).debtUSDT;

        vm.startPrank(bob);
        vm.expectRevert("Mandate unavailable");
        governance.claimMandate(DEED, direct(bob));
        vm.expectRevert("Price exceeds limit");
        governance.claimExpiredMandate(1, price - 1, DEED, direct(bob));
        assertEq(property.totalSupply(), VALUE);
        assertEq(property.balanceOf(alice), 6_300_000 * UNIT);
        assertEq(governance.mandateCount(), 1);
        governance.claimExpiredMandate(1, price, DEED, direct(bob));
        vm.expectRevert("Mandate unavailable");
        governance.claimExpiredMandate(1, price, DEED, direct(bob));
        vm.stopPrank();

        assertEq(property.totalSupply(), 14_700_000 * UNIT);
        assertEq(property.balanceOf(alice), 0);
        assertEq(usdt.balanceOf(treasury), price);
        assertEq(property.balanceOf(bob), beforeBalance + excess);
        assertEq(property.balanceOf(address(fees)), retained);
        assertEq(fees.depositedBalance(bob), retained);
        assertEq(fees.position(bob).debtUSDT, 0);
        assertEq(fees.depositedBalance(alice), 0);
        assertEq(fees.position(alice).debtUSDT, debt - price);
        assertEq(governance.activeMandate(), 2);
    }


    function test_syncBurnsOnceAndKeepsCollateralUntilPaid() public {

        fundAndInstall();
        fund(bob, BASE);
        vm.warp(governance.mandateExpiration());
        uint free = property.balanceOf(alice);
        vm.prank(alice);
        vm.expectRevert("Sync expired mandate");
        property.transfer(bob, 1);
        vm.prank(bob);
        vm.expectRevert("Sync expired mandate");
        property.transfer(alice, 1);
        governance.syncGovernance();
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.AwaitingPayment));
        assertEq(property.totalSupply(), VALUE - free);
        assertEq(property.balanceOf(address(fees)), BASE * 2);
        assertEq(fees.position(alice).withdrawable, 0);
        assertEq(fees.depositedBalance(alice), BASE);
        vm.startPrank(alice);
        fees.pay(VALUE);
        vm.expectRevert("Collateral unavailable");
        fees.withdraw(1);
        vm.stopPrank();
        vm.prank(bob);
        property.transfer(alice, UNIT);
        governance.syncGovernance();
        assertEq(property.balanceOf(alice), UNIT);

        vm.prank(bob);
        vm.expectRevert();
        governance.claimExpiredMandate(1, VALUE, DEED, direct(bob));
        assertEq(property.balanceOf(address(fees)), BASE * 2);
        approveTakeover(bob);
        uint beforeBalance = property.balanceOf(bob);
        (uint price, uint retained, uint excess) = fees.takeoverQuote();
        vm.prank(bob);
        governance.claimExpiredMandate(1, price, DEED, direct(bob));
        assertEq(property.balanceOf(bob), beforeBalance + BASE + excess);
        assertEq(property.balanceOf(address(fees)), retained);
        assertEq(property.balanceOf(alice), UNIT);
    }


    function test_claimOnlyAfterEntireSuccessionWindow() public {

        fundAndInstall();
        approveTakeover(bob);
        vm.prank(alice);
        governance.setSuccessor(treasury, direct(alice));
        uint deadline = governance.successionDeadline();
        assertEq(property.burnAt(), deadline);
        vm.warp(deadline - 1);
        vm.expectRevert("Mandate unavailable");
        vm.prank(bob);
        governance.claimExpiredMandate(1, VALUE, DEED, direct(bob));
        assertEq(property.totalSupply(), VALUE);
        assertEq(property.pendingBurn(), 0);

        vm.warp(deadline);
        uint free = property.balanceOf(alice);
        vm.prank(bob);
        governance.claimExpiredMandate(1, VALUE, DEED, direct(bob));
        assertEq(governance.activeMandate(), 2);
        assertEq(property.totalSupply(), VALUE - free);
        assertEq(governance.successor(), address(0));
        assertEq(property.expiringWallet(), bob);
    }


    function test_zeroFreeBalanceAndSecondExpiry() public {

        fundAndInstall();
        uint free = property.balanceOf(alice);
        vm.prank(alice);
        property.transfer(bob, free);
        vm.warp(governance.mandateExpiration());
        governance.syncGovernance();
        assertEq(property.totalSupply(), VALUE);
        (uint price, uint retained, uint excess) = fees.takeoverQuote();
        assertEq(price, BASE);
        assertEq(retained, BASE);
        assertEq(excess, 0);
        approveTakeover(bob);
        vm.prank(bob);
        governance.claimExpiredMandate(1, price, DEED, direct(bob));

        vm.warp(governance.mandateExpiration());
        governance.syncGovernance();
        assertEq(property.totalSupply(), BASE);
        assertEq(property.balanceOf(address(fees)), BASE);
        (price, retained, excess) = fees.takeoverQuote();
        assertEq(price, VALUE);
        assertEq(retained, BASE / 10);
        assertEq(excess, BASE - retained);
    }


    function testFuzz_postBurnRounding(uint64 amount) public {

        fundAndInstall();
        uint free = bound(amount, 0, property.balanceOf(alice));
        uint transferAmount = property.balanceOf(alice) - free;
        vm.prank(alice);
        property.transfer(bob, transferAmount);
        approveTakeover(bob);
        vm.warp(governance.mandateExpiration());
        (uint price, uint retained, uint excess) = fees.takeoverQuote();
        assertEq(price, Math.ceilDiv(VALUE * BASE, VALUE - free));
        assertEq(retained, Math.ceilDiv(VALUE - free, 10));
        assertEq(excess + retained, BASE);
        vm.prank(bob);
        governance.claimExpiredMandate(1, price, DEED, direct(bob));
        assertEq(property.totalSupply(), VALUE - free);
        assertEq(fees.depositedBalance(bob), retained);
        assertEq(property.balanceOf(bob), VALUE - free - retained);
        assertEq(usdt.balanceOf(treasury), price);
    }



    function test_inheritAtLastSecondAndPay() public {

        FeesPool(pool).issueTAG(alice, UNIT, UNIT);
        fundAndInstall();
        vm.prank(alice);
        governance.setSuccessor(bob, direct(alice));

        vm.expectRevert("Succession unavailable");
        vm.prank(bob);
        governance.acceptSuccession(DEED, direct(bob));

        skip(4 * YEAR);
        uint deadline = fees.position(alice).liquidatableAt;
        vm.warp(governance.mandateExpiration());
        governance.syncGovernance();
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.AwaitingSuccession));
        PropertyFees.Position memory previous = fees.position(alice);
        assertEq(previous.withdrawable, 0);
        vm.warp(governance.successionDeadline() - 1);
        assertEq(previous.debtUSDT, fees.position(alice).debtUSDT);
        vm.expectRevert("Mandate not active");
        vm.prank(alice);
        governance.renewMandate(VALUE, direct(alice));

        uint free = property.balanceOf(alice);
        vm.expectEmit(true, false, false, true, address(fees));
        emit PropertyFees.GraceInherited(bob, deadline);
        vm.prank(bob);
        governance.acceptSuccession(DEED, direct(bob));
        PropertyFees.Position memory current = fees.position(bob);
        assertEq(current.liquidatableAt, deadline);
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.Liquidatable));
        assertEq(current.debtUSDT, previous.debtUSDT);
        assertEq(current.locked, previous.locked);
        assertEq(fees.position(alice).deposited, 0);
        assertEq(fees.position(alice).debtUSDT, 0);
        assertEq(property.balanceOf(alice), free);
        assertEq(property.expiringWallet(), bob);
        assertEq(property.totalSupply(), VALUE);
        governance.syncGovernance();
        usdt.mint(bob, VALUE);
        vm.startPrank(bob);
        usdt.approve(address(fees), VALUE);
        fees.pay(VALUE);
        vm.stopPrank();
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.Active));
    }


    function test_renewalAndResignationCancelOldDeadline() public {

        fundAndInstall();
        uint first = governance.mandateExpiration();
        skip(YEAR);
        vm.startPrank(alice);
        governance.renewMandate(VALUE, direct(alice));
        assertEq(property.burnAt(), governance.mandateExpiration());
        assertGt(property.burnAt(), first);
        governance.setSuccessor(bob, direct(alice));
        governance.setSuccessor(address(0), direct(alice));
        assertEq(property.burnAt(), governance.mandateExpiration());
        governance.resign(1, direct(alice));
        vm.stopPrank();
        assertEq(property.burnAt(), 0);
        vm.warp(first + 2 * YEAR);
        governance.syncGovernance();
        assertEq(property.totalSupply(), VALUE);
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.Vacant));
    }


    function test_lateSyncAtDestinationHonorsEarlierExpiry() public {

        fundAndInstall();
        uint free = property.balanceOf(alice);
        vm.warp(governance.destinationEnd());
        governance.syncGovernance();
        governance.syncGovernance();
        assertEq(property.totalSupply(), VALUE - free);
        assertEq(property.balanceOf(alice), 0);
        assertEq(property.balanceOf(address(fees)), BASE);
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.Terminated));
    }


    function test_finalTermReleasesWithoutBurn() public {

        vm.warp(governance.destinationEnd() - YEAR);
        fundAndInstall();
        assertEq(governance.mandateExpiration(), governance.destinationEnd());
        vm.warp(governance.destinationEnd());
        governance.syncGovernance();
        governance.syncGovernance();
        assertEq(uint(governance.mandateStatus()), uint(Governance.Status.Terminated));
        assertEq(property.totalSupply(), VALUE);
        assertGt(fees.position(alice).withdrawable, 0);
    }


    function testFuzz_renewAndChangeSuccessor(uint32 elapsed) public {

        fundAndInstall();
        uint first = governance.mandateExpiration();
        vm.warp(vm.getBlockTimestamp() + bound(elapsed, 1, YEAR));
        vm.startPrank(alice);
        governance.setSuccessor(bob, direct(alice));
        governance.setSuccessor(address(4321), direct(alice));
        governance.setSuccessor(address(0), direct(alice));
        assertEq(governance.successor(), address(0));
        governance.setSuccessor(bob, direct(alice));
        vm.expectRevert("Fees outstanding");
        governance.renewMandate(0, direct(alice));
        governance.renewMandate(VALUE, direct(alice));
        uint renewed = governance.mandateExpiration();
        assertGt(renewed, first);
        governance.renewMandate(0, direct(alice));
        assertEq(governance.mandateExpiration(), renewed);
        assertEq(governance.successor(), bob);
        assertEq(fees.position(alice).debtUSDT, 0);
        vm.stopPrank();
    }


    function test_custodyIsPermanent() public {

        vm.expectRevert("Custody unavailable");
        property.setCustody(address(fees));
        vm.expectRevert("Only custody");
        property.burnExpiredBalance();
        vm.expectRevert("Only Governance");
        property.scheduleExpiry(alice, 1);
        vm.expectRevert("Only fee Governance");
        fees.expire(alice);
    }


    function fundAndInstall() private {

        fund(alice, BASE);
        install();
    }


    function install() private {

        vm.prank(alice);
        governance.acceptInitialMandate(1, DEED, direct(alice));
    }


    function fund(address wallet, uint amount) private {

        vm.prank(wallet);
        fees.deposit(amount);
    }


    function direct(address wallet) private pure returns(Governance.Authorization memory) {

        return Governance.Authorization(wallet, 0, "");
    }
}
