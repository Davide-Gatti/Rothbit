// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {ProxyAdmin} from "@openzeppelin/contracts/proxy/transparent/ProxyAdmin.sol";
import {TransparentUpgradeableProxy, ITransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {LendingPool} from "../../src/Lending/LendingPool.sol";
import {LendingStorage} from "../../src/Lending/LendingStorage.sol";
import {TagPriceFeed} from "../../src/Lending/TagPriceFeed.sol";
import {poolAdmin} from "../helpers/PoolProxy.sol";


contract LendingFormalToken is ERC20 {

    address public pool;
    string public constant poolTAG = "ITA03A";
    address public immutable TAG;
    bool private inexact;
    address private callback;
    bytes private callbackData;


    constructor(address tag, address first, address second) ERC20("Lending test token", "TEST") {

        TAG = tag;
        _mint(first, 10_000e6);
        _mint(second, 10_000e6);
    }


    function decimals() public pure override returns(uint8) { return 6; }
    function getTAG() external pure returns(string memory) { return "ITA03A"; }
    function setPool(address backing) external { pool = backing; }
    function setInexact(bool state) external { inexact = state; }

    function setCallback(address target, bytes calldata data) external {

        callback = target;
        callbackData = data;
    }


    function _update(address from, address to, uint amount) internal override {

        super._update(from, to, amount);
        if (inexact && from != address(0) && to != address(0) && amount != 0) {

            super._update(to, address(0), 1);
        }
        if (callback != address(0)) {

            (bool success, bytes memory result) = callback.call(callbackData);
            if (!success) {
                assembly ("memory-safe") { revert(add(result, 32), mload(result)) }
            }
        }
    }
}


contract LendingFormalPrice {

    uint80 public immutable round;
    int public immutable price;
    uint public immutable updated;
    uint8 public immutable decimals;


    constructor(uint80 _round, int _price, uint _updated, uint8 _decimals) {

        round = _round;
        price = _price;
        updated = _updated;
        decimals = _decimals;
    }


    function latestRoundData() external view returns(uint80, int, uint, uint, uint80) {

        return (round, price, updated, updated, round);
    }
}


abstract contract LendingFormalFixture is Test {

    LendingPool internal pool;
    LendingFormalToken internal usdt;
    LendingFormalToken internal tag;
    TagPriceFeed internal feed;
    address internal constant LENDER = address(0xA11CE);
    address internal constant SECOND_LENDER = address(0xCA401);
    address internal constant BORROWER = address(0xB0B);
    uint internal constant FUNDING = 1000e6;
    uint internal constant DEBT = 400e6;
    uint internal constant MAX_AGE = 2 days;


    function setUp() public virtual {

        vm.warp(1);
        tag = new LendingFormalToken(address(0), LENDER, BORROWER);
        usdt = new LendingFormalToken(address(tag), LENDER, BORROWER);
        tag.setPool(address(usdt));
        feed = new TagPriceFeed(address(this), "ITA03A / USD", 1e8);
        LendingStorage.RiskConfig memory risk = LendingStorage.RiskConfig(5000, 7000, 500, 5000, 200, 8000, 400, 5000);
        pool = LendingPool(address(new TransparentUpgradeableProxy(
            address(new LendingPool()),
            address(this),
            abi.encodeCall(LendingPool.initialize, (address(usdt), address(tag), address(this), risk, risk, address(feed), MAX_AGE))
        )));
        approve(LENDER);
        approve(BORROWER);
    }


    function approve(address user) internal {

        vm.startPrank(user);
        tag.approve(address(pool), type(uint).max);
        usdt.approve(address(pool), type(uint).max);
        vm.stopPrank();
    }


    function open(bool tagDebt, uint amount) internal returns(address debtAsset, address collateralAsset) {

        debtAsset = tagDebt ? address(tag) : address(usdt);
        collateralAsset = tagDebt ? address(usdt) : address(tag);
        vm.prank(LENDER);
        pool.lend(debtAsset, FUNDING);
        vm.startPrank(BORROWER);
        pool.lend(collateralAsset, FUNDING);
        pool.borrow(debtAsset, amount);
        vm.stopPrank();
    }


    function checkReserve(address asset) internal view {

        LendingStorage.Reserve memory reserve = pool.getReserve(asset);
        assert(reserve.lent == reserve.cash + reserve.borrowed + reserve.deficit);
        assert(reserve.cash <= ERC20(asset).balanceOf(address(pool)));
        assert(reserve.debtShares == pool.userDebtShares(LENDER, asset) + pool.userDebtShares(BORROWER, asset));
        assert(reserve.lendShares == pool.userLendShares(LENDER, asset)
            + pool.userLendShares(SECOND_LENDER, asset) + pool.userLendShares(BORROWER, asset)
            + pool.userLendShares(address(pool), asset));
    }
}


contract LendingFormal is LendingFormalFixture {

    function snapshot() internal view returns(bytes32) {

        return keccak256(abi.encode(
            position(address(usdt)), position(address(tag)),
            pool.tagPriceFeed(), pool.tagPriceMaxAge()
        ));
    }


    function position(address asset) internal view returns(bytes32) {

        return keccak256(abi.encode(
            pool.getReserve(asset),
            pool.userLendShares(LENDER, asset), pool.userLendShares(BORROWER, asset),
            pool.userDebtShares(LENDER, asset), pool.userDebtShares(BORROWER, asset),
            ERC20(asset).balanceOf(address(pool)), ERC20(asset).balanceOf(LENDER), ERC20(asset).balanceOf(BORROWER),
            ERC20(asset).allowance(LENDER, address(pool)), ERC20(asset).allowance(BORROWER, address(pool))
        ));
    }


    function test_supplyWithdrawConservesCashAndShares(bool useTAG, uint amount, uint withdrawal) public {

        vm.assume(amount > 1 && amount <= FUNDING && withdrawal > 0 && withdrawal < amount);
        address asset = useTAG ? address(tag) : address(usdt);
        uint initial = ERC20(asset).balanceOf(LENDER);
        vm.startPrank(LENDER);
        pool.lend(asset, amount);
        pool.withdraw(asset, withdrawal);
        assert(pool.depositBalance(LENDER, asset) == amount - withdrawal);
        assert(pool.userLendShares(LENDER, asset) == amount - withdrawal);
        checkReserve(asset);
        pool.withdraw(asset, type(uint).max);
        vm.stopPrank();
        assert(pool.getReserve(asset).cash == 0 && pool.getReserve(asset).lendShares == 0);
        assert(ERC20(asset).balanceOf(LENDER) == initial);
        checkReserve(asset);
    }


    function test_donationDoesNotBuyClaimsOrLiquidity(bool useTAG, uint amount) public {

        vm.assume(amount > 0 && amount <= FUNDING);
        address asset = useTAG ? address(tag) : address(usdt);
        vm.prank(LENDER);
        pool.lend(asset, FUNDING);
        vm.prank(BORROWER);
        ERC20(asset).transfer(address(pool), amount);
        assert(pool.depositBalance(BORROWER, asset) == 0);
        assert(pool.depositBalance(LENDER, asset) == FUNDING);
        assert(pool.getReserve(asset).cash == FUNDING);
        vm.prank(LENDER);
        pool.withdraw(asset, type(uint).max);
        assert(ERC20(asset).balanceOf(address(pool)) == amount);
        checkReserve(asset);
    }


    function test_openTAGLoan(uint amount) public {

        checkOpening(true, amount);
    }


    function test_openUSDTLoan(uint amount) public {

        checkOpening(false, amount);
    }


    function checkOpening(bool tagDebt, uint amount) internal {

        vm.assume(amount > 0 && amount <= FUNDING / 2);
        (address asset, address collateral) = open(tagDebt, amount);
        assert(pool.debtBalance(BORROWER, asset) == amount);
        assert(pool.getReserve(asset).cash == FUNDING - amount);

        (uint capacity, uint debt, uint health) = pool.accountData(BORROWER);
        assert(capacity == FUNDING / 2 && debt == amount && health >= 1e18);
        checkReserve(asset);
        checkReserve(collateral);
    }


    function test_riskAndLiquidityRejectionsAreAtomic(bool tagDebt) public {

        (address asset, address collateral) = open(tagDebt, FUNDING / 2);
        bytes32 before = snapshot();
        vm.startPrank(BORROWER);
        vm.expectRevert("Insufficient collateral");
        pool.borrow(asset, 1);
        vm.expectRevert("Insufficient collateral");
        pool.withdraw(collateral, 1);
        vm.expectRevert("Insufficient liquidity");
        pool.borrow(asset, FUNDING / 2 + 1);
        vm.stopPrank();
        vm.prank(LENDER);
        vm.expectRevert("Invalid withdrawal");
        pool.withdraw(asset, type(uint).max);
        assert(snapshot() == before);
    }


    function test_interestMatchesDebtAndLenderCredit(bool tagDebt, uint elapsed) public {

        vm.assume(elapsed > 0 && elapsed <= 365 days);
        (address asset,) = open(tagDebt, DEBT);
        // Utilizzo 40%, sotto la soglia dell'80%: 200 + 400 * 40/80 = 400 bps.
        assert(pool.borrowRate(asset) == 400);
        vm.warp(1 + elapsed);
        uint interest = DEBT * 400 * elapsed / (10_000 * 365 days);
        assert(pool.debtBalance(BORROWER, asset) == DEBT + interest);
        assert(pool.depositBalance(LENDER, asset) == FUNDING + interest);
        assert(pool.getReserve(asset).cash == FUNDING - DEBT);
        checkReserve(asset);
        vm.prank(BORROWER);
        pool.repay(asset, type(uint).max);
        assert(pool.getReserve(asset).cash == FUNDING + interest);
        assert(pool.getReserve(asset).borrowed == 0);
        checkReserve(asset);
    }


    function test_fractionalInterestSurvivesIntermediateUpdates(bool tagDebt) public {

        (address asset, address other) = open(tagDebt, DEBT);
        // A un secondo l'interesse è minore di un'unità. A due secondi supera un'unità.
        vm.warp(2);
        assert(pool.debtBalance(BORROWER, asset) == DEBT);
        vm.prank(LENDER);
        pool.lend(other, 1);
        vm.warp(3);
        assert(pool.debtBalance(BORROWER, asset) == DEBT + 1);
        assert(pool.depositBalance(LENDER, asset) == FUNDING + 1);
        checkReserve(asset);
        checkReserve(other);
    }


    function test_repaymentRoundsWithoutExceedingMaximum(bool tagDebt, uint maximum) public {

        vm.assume(maximum > 1 && maximum < DEBT);
        (address asset,) = open(tagDebt, DEBT);
        vm.warp(1 + 365 days);
        uint debt = DEBT * 104 / 100;
        uint burned = maximum * DEBT / debt;
        uint paid = (burned * debt + DEBT - 1) / DEBT;
        uint wallet = ERC20(asset).balanceOf(BORROWER);
        vm.prank(BORROWER);
        pool.repay(asset, maximum);
        assert(paid > 0 && paid <= maximum);
        assert(wallet - ERC20(asset).balanceOf(BORROWER) == paid);
        assert(pool.userDebtShares(BORROWER, asset) == DEBT - burned);
        assert(pool.debtBalance(BORROWER, asset) == debt - paid);
        checkReserve(asset);
    }


    function test_supplyAndWithdrawalRoundConservatively(bool tagDebt, uint deposit, uint withdrawal) public {

        vm.assume(deposit >= 2 && deposit <= FUNDING / 4 && withdrawal > 0 && withdrawal < FUNDING / 4);
        (address asset,) = open(tagDebt, DEBT);
        vm.warp(1 + 365 days);
        uint assets = FUNDING + DEBT * 4 / 100;
        uint minted = deposit * FUNDING / assets;
        vm.prank(BORROWER);
        pool.lend(asset, deposit);
        assert(pool.userLendShares(BORROWER, asset) == minted);
        assert(pool.depositBalance(BORROWER, asset) <= deposit);
        assert(pool.depositBalance(LENDER, asset) >= assets);

        uint shares = FUNDING + minted;
        assets += deposit;
        uint burned = (withdrawal * shares + assets - 1) / assets;
        vm.prank(LENDER);
        pool.withdraw(asset, withdrawal);
        assert(pool.userLendShares(LENDER, asset) == FUNDING - burned);
        checkReserve(asset);
    }


    function test_multipleBorrowersAndHighUtilization() public {

        (address asset, address collateral) = open(false, DEBT);
        vm.startPrank(LENDER);
        pool.lend(collateral, 1200e6);
        pool.borrow(asset, 500e6);
        vm.stopPrank();
        // Utilizzo 90%: oltre la soglia dell'80% si applica metà del secondo slope.
        assert(pool.borrowRate(asset) == 3100);
        vm.warp(1 + 365 days);
        uint totalDebt = 900e6 * 131 / 100;
        assert(pool.getReserve(asset).borrowed == totalDebt);
        vm.prank(BORROWER);
        pool.repay(asset, type(uint).max);
        assert(pool.debtBalance(BORROWER, asset) == 0);
        assert(pool.debtBalance(LENDER, asset) == 500e6 * 131 / 100);
        checkReserve(asset);
        checkReserve(collateral);
    }


    function test_liquidationCloseFactorAndShareConservation(bool tagDebt, uint maximum) public {

        vm.assume(maximum > 0 && maximum <= DEBT);
        (address asset, address collateral) = open(tagDebt, DEBT);
        feed.setPrice(tagDebt ? int(2e8) : int(0.5e8));
        (,, uint health) = pool.accountData(BORROWER);
        assert(health < 1e18);
        uint paid = maximum <= DEBT / 2 ? maximum : DEBT / 2;
        uint usd = tagDebt ? paid * 2 : paid;
        uint seized = (usd * 105 + 99) / 100;
        if (!tagDebt) seized *= 2;

        vm.prank(LENDER);
        pool.liquidate(BORROWER, asset, collateral, maximum, seized);
        assert(pool.debtBalance(BORROWER, asset) == DEBT - paid);
        assert(pool.userLendShares(LENDER, collateral) == seized);
        assert(pool.userLendShares(BORROWER, collateral) == FUNDING - seized);
        assert(pool.getReserve(collateral).lendShares == FUNDING);
        assert(pool.getReserve(asset).cash == FUNDING - DEBT + paid);
        checkReserve(asset);
        checkReserve(collateral);
    }


    function test_liquidationGuardsAreAtomic() public {

        (address asset, address collateral) = open(false, DEBT);
        bytes32 before = snapshot();
        vm.prank(LENDER);
        vm.expectRevert("Healthy position");
        pool.liquidate(BORROWER, asset, collateral, DEBT, 0);
        assert(snapshot() == before);

        feed.setPrice(0.5e8);
        vm.prank(BORROWER);
        vm.expectRevert("Self liquidation");
        pool.liquidate(BORROWER, asset, collateral, DEBT, 0);
        vm.prank(LENDER);
        vm.expectRevert("Invalid seizure");
        pool.liquidate(BORROWER, asset, collateral, DEBT, FUNDING);
        assert(snapshot() == before);
    }


    function test_badDebtBlocksRiskAndCoverageRestoresCreditProRata(uint contribution) public {

        (address asset, address collateral) = open(false, DEBT);
        vm.prank(LENDER);
        usdt.transfer(SECOND_LENDER, FUNDING);
        vm.startPrank(SECOND_LENDER);
        usdt.approve(address(pool), FUNDING);
        pool.lend(asset, FUNDING);
        vm.stopPrank();
        feed.setPrice(0.1e8);
        vm.prank(LENDER);
        pool.liquidate(BORROWER, asset, collateral, type(uint).max, FUNDING);
        uint paid = FUNDING / 10 * 100 / 105;
        uint deficit = DEBT - paid;
        vm.assume(contribution > 0 && contribution < deficit);
        assert(pool.getReserve(asset).deficit == deficit);
        assert(pool.getReserve(asset).borrowed == 0 && pool.debtBalance(BORROWER, asset) == 0);
        assert(pool.userLendShares(BORROWER, collateral) == 0);
        checkReserve(asset);

        vm.startPrank(LENDER);
        vm.expectRevert("Invalid supply");
        pool.lend(asset, 1);
        vm.expectRevert("Uncovered deficit");
        pool.borrow(asset, 1);
        pool.coverDeficit(asset, contribution);
        assert(pool.getReserve(asset).deficit == deficit - contribution);
        uint lenderCredit = (2 * FUNDING - deficit + contribution) / 2;
        assert(pool.depositBalance(LENDER, asset) == lenderCredit);
        assert(pool.depositBalance(SECOND_LENDER, asset) == lenderCredit);
        pool.coverDeficit(asset, type(uint).max);
        vm.stopPrank();
        assert(pool.getReserve(asset).deficit == 0 && pool.getReserve(asset).cash == 2 * FUNDING);
        checkReserve(asset);
        checkReserve(collateral);
    }


    function test_closeInsolventRejectsSolventAndLiquidatablePositions() public {

        (address asset, address collateral) = open(false, DEBT);
        vm.expectRevert("Position solvent");
        pool.closeInsolventPosition(BORROWER);
        feed.setPrice(0.1e8);
        vm.expectRevert("Repayment available");
        pool.closeInsolventPosition(BORROWER);

        checkReserve(asset);
        checkReserve(collateral);
    }


    function test_residualCollateralAndDeficitWriteOff() public {

        (address asset, address collateral) = open(false, 20);
        // Un prezzo estremamente basso fa arrotondare la garanzia a zero.
        pool.setTagPriceFeed(address(new LendingFormalPrice(1, 1, block.timestamp, 18)), MAX_AGE);
        vm.prank(LENDER);
        pool.closeInsolventPosition(BORROWER);
        assert(pool.getReserve(asset).deficit == 20);
        assert(pool.userLendShares(address(pool), collateral) == FUNDING);
        assert(pool.userLendShares(LENDER, collateral) == 0);
        assert(pool.userLendShares(BORROWER, collateral) == 0);
        vm.prank(LENDER);
        pool.withdraw(asset, type(uint).max);
        assert(pool.getReserve(asset).deficit == 0);
        assert(pool.getReserve(asset).lent == 0 && pool.getReserve(asset).lendShares == 0);
        checkReserve(asset);
        checkReserve(collateral);
    }


    function test_expiredOracleBlocksRiskButAllowsDebtReduction(bool tagDebt) public {

        (address asset, address collateral) = open(tagDebt, DEBT);
        vm.warp(1 + MAX_AGE);
        pool.accountData(BORROWER);
        vm.warp(2 + MAX_AGE);
        bytes32 before = snapshot();
        vm.startPrank(BORROWER);
        vm.expectRevert("Stale TAG price");
        pool.borrow(asset, 1);
        vm.expectRevert("Stale TAG price");
        pool.withdraw(collateral, 1);
        vm.stopPrank();
        vm.prank(LENDER);
        vm.expectRevert("Stale TAG price");
        pool.liquidate(BORROWER, asset, collateral, DEBT, 0);
        assert(snapshot() == before);
        vm.startPrank(BORROWER);
        pool.repay(asset, type(uint).max);
        pool.withdraw(collateral, type(uint).max);
        vm.stopPrank();
        assert(pool.debtBalance(BORROWER, asset) == 0);
        checkReserve(asset);
        checkReserve(collateral);
    }


    function test_invalidOracleAndUnauthorizedReplacement(uint8 kind) public {

        vm.assume(kind < 6);
        uint80 round = kind == 0 ? 0 : 1;
        int price = kind == 1 ? int(0) : kind == 2 ? int(-1) : int(1e8);
        uint updated = kind == 3 ? 0 : kind == 4 ? block.timestamp + 1 : block.timestamp;
        uint8 decimals = kind == 5 ? 78 : 8;
        LendingFormalPrice replacement = new LendingFormalPrice(round, price, updated, decimals);
        vm.prank(BORROWER);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, BORROWER));
        pool.setTagPriceFeed(address(replacement), MAX_AGE);
        vm.expectRevert(kind == 5 ? bytes("Invalid feed decimals") : bytes("Invalid TAG price"));
        pool.setTagPriceFeed(address(replacement), MAX_AGE);
        assert(pool.tagPriceFeed() == address(feed) && pool.tagPriceMaxAge() == MAX_AGE);
    }


    function test_oracleRoundsCollateralDownAndDebtUp(bool tagDebt) public {

        open(tagDebt, DEBT + 1);
        pool.setTagPriceFeed(address(new LendingFormalPrice(1, 3, block.timestamp, 1)), MAX_AGE);
        (uint capacity, uint debt,) = pool.accountData(BORROWER);
        assert(capacity == (tagDebt ? FUNDING / 2 : FUNDING * 3 / 20));
        assert(debt == (tagDebt ? (3 * (DEBT + 1) + 9) / 10 : DEBT + 1));
    }


    function test_inexactTransfersRollBackLendingOperations(uint8 operation) public {

        vm.assume(operation < 5);
        (address asset, address collateral) = open(false, DEBT);
        if (operation == 4) feed.setPrice(0.5e8);
        vm.prank(LENDER);
        usdt.approve(address(pool), 10);
        vm.prank(BORROWER);
        usdt.approve(address(pool), 10);
        usdt.setInexact(true);
        bytes32 before = snapshot();
        if (operation == 0) {
            vm.prank(LENDER);
            vm.expectRevert("Invalid transfer amount");
            pool.lend(asset, 10);
        } else if (operation == 1) {
            vm.prank(LENDER);
            vm.expectRevert("Invalid transfer amount");
            pool.withdraw(asset, 10);
        } else if (operation == 2) {
            vm.prank(BORROWER);
            vm.expectRevert("Invalid transfer amount");
            pool.borrow(asset, 10);
        } else if (operation == 3) {
            vm.prank(BORROWER);
            vm.expectRevert("Invalid transfer amount");
            pool.repay(asset, 10);
        } else {
            vm.prank(LENDER);
            vm.expectRevert("Invalid transfer amount");
            pool.liquidate(BORROWER, asset, collateral, 10, 0);
        }
        assert(snapshot() == before);
        checkReserve(asset);
        checkReserve(collateral);
    }


    function test_tokenCallbackCannotReenter(bool onWithdrawal) public {

        (address asset,) = open(false, DEBT);
        usdt.setCallback(address(pool), abi.encodeCall(LendingPool.lend, (asset, 1)));
        bytes32 before = snapshot();
        vm.prank(LENDER);
        vm.expectRevert(abi.encodeWithSignature("ReentrancyGuardReentrantCall()"));
        if (onWithdrawal) pool.withdraw(asset, 10);
        else pool.lend(asset, 10);
        assert(snapshot() == before);
    }


    function test_unknownAssetsAndInvalidAmounts() public {

        address asset = address(usdt);
        bytes32 before = snapshot();
        vm.startPrank(LENDER);
        vm.expectRevert("Unsupported asset");
        pool.lend(address(feed), 1);
        vm.expectRevert("Invalid supply");
        pool.lend(asset, 0);
        vm.expectRevert("Invalid withdrawal");
        pool.withdraw(asset, 0);
        vm.expectRevert("Insufficient liquidity");
        pool.borrow(asset, 0);
        vm.expectRevert("Invalid repayment");
        pool.repay(asset, 1);
        vm.expectRevert("No deficit to cover");
        pool.coverDeficit(asset, 1);
        vm.stopPrank();
        assert(snapshot() == before);
    }


    function test_proxyRejectsReinitializationAndUnauthorizedUpgrade() public {

        (address asset,) = open(false, DEBT);
        bytes32 before = snapshot();
        ProxyAdmin admin = poolAdmin(address(pool));
        LendingPool replacement = new LendingPool();
        vm.prank(BORROWER);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, BORROWER));
        admin.upgradeAndCall(ITransparentUpgradeableProxy(address(pool)), address(replacement), "");
        LendingStorage.RiskConfig memory risk;
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        pool.initialize(address(usdt), address(tag), BORROWER, risk, risk, address(feed), MAX_AGE);
        assert(pool.owner() == address(this) && pool.debtBalance(BORROWER, asset) == DEBT);
        assert(snapshot() == before);
    }
}


abstract contract LendingRepaymentFormal is LendingFormalFixture {

    address internal debtAsset;
    address internal collateralAsset;
    uint internal walletAfterBorrow;
    uint internal walletAfterPledge;


    function prepareRepayment(bool tagDebt) internal {

        super.setUp();
        (debtAsset, collateralAsset) = open(tagDebt, DEBT);
        walletAfterBorrow = ERC20(debtAsset).balanceOf(BORROWER);
        walletAfterPledge = ERC20(collateralAsset).balanceOf(BORROWER);
    }


    function test_partialRepaymentReducesDebt(uint32 repayment) public {

        vm.assume(repayment > 0 && repayment < DEBT);
        vm.prank(BORROWER);
        pool.repay(debtAsset, repayment);

        uint remaining = DEBT - repayment;
        LendingStorage.Reserve memory reserve = pool.getReserve(debtAsset);
        assert(pool.debtBalance(BORROWER, debtAsset) == remaining);
        assert(pool.userDebtShares(BORROWER, debtAsset) == remaining);
        assert(reserve.borrowed == remaining && reserve.debtShares == remaining);
        assert(reserve.cash == FUNDING - remaining && reserve.lent == FUNDING && reserve.deficit == 0);
        assert(ERC20(debtAsset).balanceOf(BORROWER) == walletAfterBorrow - repayment);
        assert(ERC20(debtAsset).balanceOf(address(pool)) == reserve.cash);
        assert(pool.userLendShares(BORROWER, collateralAsset) == FUNDING);
    }


    function test_fullRepaymentReleasesCollateral() public {

        vm.startPrank(BORROWER);
        pool.repay(debtAsset, type(uint).max);
        pool.withdraw(collateralAsset, type(uint).max);
        vm.stopPrank();

        LendingStorage.Reserve memory reserve = pool.getReserve(debtAsset);
        assert(pool.debtBalance(BORROWER, debtAsset) == 0);
        assert(pool.userDebtShares(BORROWER, debtAsset) == 0);
        assert(reserve.borrowed == 0 && reserve.debtShares == 0 && reserve.deficit == 0);
        assert(reserve.cash == FUNDING && reserve.lent == FUNDING);
        assert(ERC20(debtAsset).balanceOf(BORROWER) == walletAfterBorrow - DEBT);
        assert(ERC20(debtAsset).balanceOf(address(pool)) == reserve.cash);

        reserve = pool.getReserve(collateralAsset);
        assert(pool.userLendShares(BORROWER, collateralAsset) == 0);
        assert(reserve.cash == 0 && reserve.lent == 0 && reserve.lendShares == 0);
        assert(ERC20(collateralAsset).balanceOf(BORROWER) == walletAfterPledge + FUNDING);
        assert(ERC20(collateralAsset).balanceOf(address(pool)) == 0);
    }
}


contract LendingTAGRepaymentFormal is LendingRepaymentFormal {

    function setUp() public override {

        prepareRepayment(true);
    }
}


contract LendingUSDTRepaymentFormal is LendingRepaymentFormal {

    function setUp() public override {

        prepareRepayment(false);
    }
}


/// @dev Mantiene la prova del blocco dell'implementazione indipendente dal setup dei prestiti.
contract LendingImplementationFormal is Test {

    function test_implementationCannotInitialize(address caller) public {

        LendingPool implementation = new LendingPool();
        LendingStorage.RiskConfig memory risk;
        vm.prank(caller);
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        implementation.initialize(address(0), address(0), caller, risk, risk, address(0), 0);
        assert(implementation.owner() == address(0));
    }


    function test_invalidRiskConfiguration(uint8 kind) public {

        vm.assume(kind < 5);
        LendingFormalToken tag = new LendingFormalToken(address(0), address(this), address(this));
        LendingFormalToken usdt = new LendingFormalToken(address(tag), address(this), address(this));
        tag.setPool(address(usdt));
        LendingPool implementation = new LendingPool();
        TagPriceFeed feed = new TagPriceFeed(address(this), "ITA03A / USD", 1e8);
        LendingStorage.RiskConfig memory risk = LendingStorage.RiskConfig(5000, 7000, 500, 5000, 200, 8000, 400, 5000);
        bytes memory expected;
        if (kind == 0) {
            risk.ltv = risk.threshold;
            expected = "Invalid collateral limits";
        } else if (kind == 1) {
            risk.bonus = 5000;
            expected = "Invalid bonus";
        } else if (kind == 2) {
            risk.closeFactor = 0;
            expected = "Invalid close factor";
        } else if (kind == 3) {
            risk.optimalUsage = 10_000;
            expected = "Invalid utilization";
        } else {
            risk.baseRate = 10_001;
            expected = "Invalid rate";
        }
        vm.expectRevert(expected);
        new TransparentUpgradeableProxy(
            address(implementation), address(this),
            abi.encodeCall(LendingPool.initialize, (address(usdt), address(tag), address(this), risk, risk, address(feed), 1 days))
        );
    }


    function test_invalidTokenPairCannotInitialize(uint8 kind) public {

        vm.assume(kind < 4);
        LendingFormalToken tag = new LendingFormalToken(address(0), address(this), address(this));
        LendingFormalToken usdt = new LendingFormalToken(address(tag), address(this), address(this));
        TagPriceFeed feed = new TagPriceFeed(address(this), "ITA03A / USD", 1e8);
        LendingPool implementation = new LendingPool();
        LendingStorage.RiskConfig memory risk = LendingStorage.RiskConfig(5000, 7000, 500, 5000, 200, 8000, 400, 5000);
        address quote = address(usdt);
        bytes memory expected = "Invalid backing pool";
        if (kind == 0) {
            quote = address(tag);
            expected = "Invalid tokens";
        } else if (kind == 1) {
            quote = address(feed);
            expected = "Invalid decimals";
        } else if (kind == 3) {
            tag.setPool(address(tag));
        }

        vm.expectRevert(expected);
        new TransparentUpgradeableProxy(
            address(implementation), address(this),
            abi.encodeCall(LendingPool.initialize, (quote, address(tag), address(this), risk, risk, address(feed), 1 days))
        );
    }
}
