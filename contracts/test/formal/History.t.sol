// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {BalanceHistory} from "../../src/Tokens/BalanceHistory.sol";
import {ITokenFeeHistory} from "../../src/Tokens/TokenFeeHistory.sol";
import {Property} from "../../src/Tokens/Property.sol";
import {TAG} from "../../src/Tokens/TAG.sol";
import {ConversionPool} from "../../src/ConversionPool.sol";
import {deployConversionPool} from "../helpers/PoolProxy.sol";



contract BalanceHistoryFormal is Test {

    using BalanceHistory for BalanceHistory.Trace;

    BalanceHistory.Trace internal trace;
    uint internal constant MAX = type(uint).max;


    function record(uint timestamp, uint balance) internal {

        vm.warp(timestamp);
        trace.record(balance);
    }


    function check(uint from, uint to, uint high, uint low) internal view {

        BalanceHistory.Integral memory total = trace.integral(from, to);
        assert(total.high == high && total.low == low);
    }


    function test_emptyTraceAndInitialZero(uint32 end) public {

        record(1, 0);
        assert(trace.checkpoints.length == 0);
        check(0, end, 0, 0);
    }


    function test_beforeFirstRecord(uint96 balance) public {

        vm.assume(balance > 0);
        record(100, balance);
        check(0, 99, 0, 0);
        check(0, 100, 0, 0);
        check(100, 101, 0, balance);
    }


    function test_sameSecondKeepsOnlyLastBalance(uint96 last) public {

        record(10, 5);
        record(10, 0);
        record(10, last);
        assert(trace.checkpoints.length == 1);
        assert(trace.checkpoints[0].balance == last);
        check(10, 13, 0, 3 * uint(last));
    }


    function test_unchangedBalanceSkipsCheckpoint(uint96 balance) public {

        vm.assume(balance > 0);
        record(4, balance);
        record(8, balance);
        assert(trace.checkpoints.length == 1 && trace.checkpoints[0].timestamp == 4);
        check(4, 12, 0, 8 * uint(balance));
    }


    function test_zeroDurationAtCheckpoint() public {

        record(3, MAX);
        record(9, 0);
        check(9, 9, 0, 0);
    }


    function test_checkpointPreservesPreviousArea(uint96 balance) public {

        vm.assume(balance > 0);
        record(2, balance);
        record(6, 0);
        record(6, 11);
        assert(trace.checkpoints.length == 2);
        assert(trace.checkpoints[1].low == 4 * uint(balance));
        check(1, 8, 0, 4 * uint(balance) + 22);
    }


    function test_partialWindowAcrossChanges(uint64 balance) public {

        vm.assume(balance > 0);
        record(10, balance);
        record(16, 0);
        record(18, 30);
        check(12, 20, 0, 4 * uint(balance) + 60);
    }


    function test_binarySearchFindsLastAtOrBefore(uint8 end) public {

        record(5, 3);
        record(10, 7);
        record(20, 0);
        record(30, 2);
        vm.warp(255);
        uint expected;
        if (end > 30) expected = 85 + (uint(end) - 30) * 2;
        else if (end >= 20) expected = 85;
        else if (end > 10) expected = 15 + (uint(end) - 10) * 7;
        else if (end > 5) expected = (uint(end) - 5) * 3;
        check(0, end, 0, expected);
    }


    function test_additivityAcrossBoundary(uint64 a, uint64 b) public {

        vm.assume(a > 0 && b > a);
        record(1, a);
        record(4, b);
        BalanceHistory.Integral memory left = trace.integral(1, 3);
        BalanceHistory.Integral memory right = trace.integral(3, 8);
        assert(left.high == 0 && right.high == 0);
        assert(left.low == 2 * uint(a) && right.low == uint(a) + 4 * uint(b));
        check(1, 8, 0, left.low + right.low);
    }


    function test_futureRecordsPreserveClosedInterval(uint96 next) public {

        record(10, 8);
        record(15, 3);
        check(12, 18, 0, 33);
        record(18, next);
        record(20, 0);
        check(12, 18, 0, 33);
    }


    function test_lowWordCarryAtCheckpoint() public {

        record(1, MAX);
        record(2, 1);
        record(3, 0);
        assert(trace.checkpoints[2].high == 1 && trace.checkpoints[2].low == 0);
        check(1, 3, 1, 0);
        check(2, 3, 0, 1);
    }


    function test_borrowAcrossWords() public {

        record(1, MAX);
        record(6, 0);
        check(2, 6, 3, MAX - 3);
        check(4, 5, 0, MAX);
    }


    function test_maximumTimestampAndBalance() public {

        uint end = type(uint48).max;
        record(0, MAX);
        record(end, 0);
        assert(trace.checkpoints[1].high == end - 1);
        check(0, end, end - 1, MAX - end + 1);
    }


    function writeBalance(uint balance) external {

        trace.record(balance);
    }


    function test_timestampOverflowRevertsAtomically() public {

        record(1, 5);
        uint invalid = uint(type(uint48).max) + 1;
        vm.warp(invalid);
        vm.expectRevert(abi.encodeWithSignature("SafeCastOverflowedUintDowncast(uint8,uint256)", uint8(48), invalid));
        this.writeBalance(10);
        assert(trace.checkpoints.length == 1 && trace.checkpoints[0].balance == 5);
    }
}



contract HistoryAverageFormal is Test {

    using BalanceHistory for BalanceHistory.Trace;

    BalanceHistory.Trace internal wallet;
    BalanceHistory.Trace internal custody;
    uint internal constant MAX = type(uint).max;
    uint48 internal constant PERIOD = 30 days;


    function mean(uint high, uint low, uint held, uint48 duration) internal pure returns(uint) {

        return BalanceHistory.average(BalanceHistory.Integral(high, low), BalanceHistory.Integral(0, held), duration);
    }


    function test_oneSecondIdentity(uint balance) public pure {

        assert(mean(0, balance, 0, 1) == balance);
    }


    function test_floorAfterCombining(uint64 a, uint64 b) public pure {

        assert(mean(0, a, b, 7) == (uint(a) + b) / 7);
    }


    function test_fractionalPartsCombine() public pure {

        assert(mean(0, PERIOD - 1, 1, PERIOD) == 1);
        assert(mean(0, PERIOD - 2, 1, PERIOD) == 0);
    }


    function test_carryFromCustody() public pure {

        assert(mean(0, MAX, 1, 2) == uint(1) << 255);
        assert(mean(0, MAX, MAX, 2) == MAX);
    }


    function test_fullRangeMonthlyAverage() public pure {

        assert(mean(PERIOD - 1, MAX - PERIOD + 1, 0, PERIOD) == MAX);
        assert(mean(PERIOD - 1, MAX - PERIOD, 0, PERIOD) == MAX - 1);
    }


    function test_fullRangeDuration() public pure {

        uint48 duration = type(uint48).max;
        assert(mean(duration - 1, MAX - duration + 1, 0, duration) == MAX);
    }


    function test_twoHighWordsAndCarry() public pure {

        BalanceHistory.Integral memory a = BalanceHistory.Integral(1, MAX - 1);
        BalanceHistory.Integral memory b = BalanceHistory.Integral(2, MAX - 2);
        assert(BalanceHistory.average(a, b, 5) == MAX);
        assert(BalanceHistory.average(b, a, 5) == MAX);
    }


    function test_depositAndWithdrawalPreserveAverage(uint64 moved) public {

        uint total = type(uint64).max;
        vm.assume(moved > 0);
        vm.warp(1);
        wallet.record(total);
        vm.warp(5);
        wallet.record(total - moved);
        custody.record(moved);
        vm.warp(12);
        wallet.record(total);
        custody.record(0);
        vm.warp(16);
        BalanceHistory.Integral memory a = wallet.integral(1, 16);
        BalanceHistory.Integral memory b = custody.integral(1, 16);
        assert(b.low == uint(moved) * 7 && b.high == 0);
        assert(a.low == total * 15 - b.low && a.high == 0);
        assert(BalanceHistory.average(a, b, 15) == total);
    }


    function test_lateEntryUsesWholeMonth() public {

        vm.warp(1 + 20 days);
        custody.record(100);
        vm.warp(1 + PERIOD);
        assert(BalanceHistory.average(wallet.integral(1, 1 + PERIOD), custody.integral(1, 1 + PERIOD), PERIOD) == 33);
    }


    function averageExternal(uint low, uint held, uint48 duration) external pure returns(uint) {

        return mean(0, low, held, duration);
    }


    function test_zeroDurationRejected() public {

        vm.expectRevert(abi.encodeWithSignature("Panic(uint256)", 0x12));
        this.averageExternal(1, 0, 0);
    }


    function test_unrepresentableAverageCannotWrap() public {

        vm.expectRevert(abi.encodeWithSignature("Panic(uint256)", 0x11));
        this.averageExternal(MAX, 1, 1);
    }
}



contract TokenFeeHistoryFormal is Test {

    TAG internal tag;
    Property internal property;
    ConversionPool internal pool;
    address internal constant USER = address(0xB0B);
    uint internal constant SUPPLY = 21_000_000 * 10**6;


    function setUp() public {

        vm.warp(10);
        tag = new TAG(address(this), "ITA03A");
        pool = deployConversionPool(address(tag), address(this), "ITA03A");
        tag.setPool(address(pool));
        property = new Property("Property", "PROP", "ITA03A", address(this), address(this), SUPPLY);
        pool.addAllowedProperty(address(property));
        property.setPool(address(pool));
        property.approve(address(pool), SUPPLY);
    }


    function terms(ITokenFeeHistory token, uint timestamp, uint value, uint supply) internal view {

        (uint savedValue, uint savedSupply) = token.feeTermsBefore(timestamp);
        assert(savedValue == value && savedSupply == supply);
    }


    function check(ITokenFeeHistory token, address user, uint from, uint to, uint amount) internal view {

        BalanceHistory.Integral memory total = token.balanceIntegral(user, from, to);
        assert(total.high == 0 && total.low == amount);
    }


    function test_beforeDeploymentAndExclusiveBoundary() public view {

        terms(property, 0, 0, 0);
        terms(property, 10, 0, 0);
        terms(property, 11, SUPPLY, SUPPLY);
        terms(tag, 11, 0, 0);
        check(property, address(this), 0, 10, 0);
    }


    function test_invalidIntervals() public {

        vm.expectRevert("Invalid balance interval");
        tag.balanceIntegral(USER, 8, 7);
        vm.expectRevert("Invalid balance interval");
        property.balanceIntegral(USER, 5, 11);
        check(property, USER, 10, 10, 0);
    }


    function test_transferConservesTimeWeightedSupply(uint32 amount) public {

        vm.assume(amount > 0);
        vm.warp(12);
        property.transfer(USER, amount);
        vm.warp(17);
        check(property, USER, 10, 17, uint(amount) * 5);
        check(property, address(this), 10, 17, SUPPLY * 7 - uint(amount) * 5);
        terms(property, 18, SUPPLY, SUPPLY);
    }


    function test_selfTransferAndZeroAreNeutral(uint32 amount) public {

        vm.warp(14);
        property.transfer(address(this), amount);
        property.transfer(USER, 0);
        vm.warp(20);
        check(property, address(this), 10, 20, SUPPLY * 10);
        check(property, USER, 10, 20, 0);
    }


    function test_sameSecondTransferAndReturn(uint32 amount) public {

        vm.assume(amount > 0);
        vm.warp(20);
        property.transfer(USER, amount);
        vm.prank(USER);
        property.transfer(address(this), amount);
        vm.warp(30);
        check(property, USER, 10, 30, 0);
        check(property, address(this), 10, 30, SUPPLY * 20);
    }


    function test_allowanceTransferRecordsBothOwners(uint32 amount) public {

        vm.assume(amount > 0);
        property.approve(USER, amount);
        vm.warp(14);
        vm.prank(USER);
        property.transferFrom(address(this), USER, amount);
        vm.warp(20);
        check(property, USER, 12, 20, uint(amount) * 6);
        check(property, address(this), 12, 20, SUPPLY * 8 - uint(amount) * 6);
    }


    function test_failedTransferCannotRewriteHistory() public {

        vm.warp(15);
        vm.expectRevert(abi.encodeWithSignature("ERC20InsufficientBalance(address,uint256,uint256)", USER, 0, 1));
        vm.prank(USER);
        property.transfer(address(this), 1);
        vm.warp(20);
        check(property, address(this), 10, 20, SUPPLY * 10);
        check(property, USER, 10, 20, 0);
    }


    function test_mintAndBurnThroughPool() public {

        vm.warp(12);
        pool.propertyToTAG(address(property), 100, 100);
        vm.warp(17);
        pool.TAGtoProperty(address(property), 40, 40);
        vm.warp(20);
        terms(tag, 12, 0, 0);
        terms(tag, 13, 100, 100);
        terms(tag, 17, 100, 100);
        terms(tag, 18, 60, 60);
        check(tag, address(this), 10, 20, 680);
        check(property, address(pool), 10, 20, 680);
    }


    function test_sameSecondMintAndBurnKeepLastTerms() public {

        vm.warp(11);
        pool.propertyToTAG(address(property), 100, 100);
        pool.TAGtoProperty(address(property), 30, 30);
        vm.warp(16);
        terms(tag, 11, 0, 0);
        terms(tag, 12, 70, 70);
        check(tag, address(this), 10, 16, 350);
    }


    function test_fullExitAndRestart() public {

        pool.propertyToTAG(address(property), 20, 20);
        vm.warp(12);
        pool.TAGtoProperty(address(property), 20, 20);
        vm.warp(16);
        pool.propertyToTAG(address(property), 5, 5);
        vm.warp(20);
        terms(tag, 13, 0, 0);
        terms(tag, 17, 5, 5);
        check(tag, address(this), 10, 20, 60);
        check(tag, address(this), 12, 16, 0);
    }


    function test_historicalPriceAndSupplyUseSeparateClocks() public {

        pool.propertyToTAG(address(property), 100, 100);
        uint annual = 10 + 365 days;
        vm.warp(annual);
        pool.updatePropertyValue(address(property), 2 * SUPPLY);
        vm.warp(annual + 1);
        terms(property, annual, SUPPLY, SUPPLY);
        terms(property, annual + 1, 2 * SUPPLY, SUPPLY);
        terms(tag, annual, 100, 100);
        terms(tag, annual + 1, 200, 100);
        check(tag, address(this), 10, annual, 100 * 365 days);
    }


    function test_longHistoryLooksUpOldAndRecentTerms() public {

        // Isola gli hook di TAG dal costo di una sequenza di conversioni.
        vm.startPrank(address(pool));
        for (uint i = 1; i <= 8; i++) {

            vm.warp(10 + i);
            tag.mint(USER, 1);
            tag.updateValue(i * 3);
        }
        vm.stopPrank();
        terms(tag, 11, 0, 0);
        terms(tag, 13, 6, 2);
        terms(tag, 18, 21, 7);
        terms(tag, 19, 24, 8);
        check(tag, USER, 11, 18, 28);
    }


    function test_tagTransferHistorySurvivesBurn() public {

        vm.warp(12);
        pool.propertyToTAG(address(property), 50, 50);
        vm.warp(13);
        tag.transfer(USER, 20);
        vm.warp(15);
        vm.prank(USER);
        pool.TAGtoProperty(address(property), 20, 20);
        vm.warp(18);
        check(tag, USER, 10, 18, 40);
        check(tag, address(this), 10, 18, 50 * 1 + 30 * 5);
        terms(tag, 15, 50, 50);
        terms(tag, 16, 30, 30);
    }


    function test_maximumTAGBalanceAndFullBurn() public {

        uint max = type(uint).max;
        vm.prank(address(pool));
        tag.mint(USER, max);
        vm.warp(13);
        vm.prank(address(pool));
        tag.burn(USER, max);
        vm.warp(15);
        BalanceHistory.Integral memory total = tag.balanceIntegral(USER, 10, 15);
        assert(total.high == 2 && total.low == max - 2);
        terms(tag, 13, 0, max);
        terms(tag, 14, 0, 0);
        check(tag, USER, 13, 15, 0);
    }


    function test_mintAtPeriodEndCannotChangePast() public {

        uint end = 10 + 30 days;
        vm.warp(end);
        pool.propertyToTAG(address(property), 75, 75);
        check(tag, address(this), 10, end, 0);
        check(property, address(this), 10, end, SUPPLY * 30 days);
        terms(tag, end, 0, 0);
        terms(tag, end + 1, 75, 75);
    }
}
