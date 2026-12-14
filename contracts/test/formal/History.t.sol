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


    function check(uint timestamp, uint balance, uint until) internal view {

        (uint actual, uint end) = trace.balanceAt(timestamp);
        assert(actual == balance && end == until);
    }


    function test_emptyTraceAndInitialZero(uint32 end) public {

        record(1, 0);
        assert(trace.checkpoints.length == 0);
        check(end, 0, MAX);
    }


    function test_sameSecondKeepsOnlyLastBalance(uint last) public {

        record(2, 1);
        record(2, last);
        assert(trace.checkpoints.length == 1);
        check(1, 0, 2);
        check(2, last, MAX);
    }


    function test_unchangedBalanceSkipsCheckpoint() public {

        record(1, 5);
        record(3, 5);
        record(6, 0);
        assert(trace.checkpoints.length == 2);
        check(1, 5, 6);
        check(6, 0, MAX);
    }


    function test_binarySearchFindsLastAtOrBefore(uint8 at) public {

        record(2, 7);
        record(5, 3);
        record(8, 0);
        if (at < 2) check(at, 0, 2);
        else if (at < 5) check(at, 7, 5);
        else if (at < 8) check(at, 3, 8);
        else check(at, 0, MAX);
    }


    function test_maximumTimestampAndBalance() public {

        record(1, MAX);
        record(type(uint48).max, 0);
        check(type(uint48).max - 1, MAX, type(uint48).max);
        check(type(uint48).max, 0, MAX);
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


    function terms(ITokenFeeHistory token, uint before, uint value, uint supply) internal view {

        uint timestamp = before == 0 ? 0 : before - 1;
        ITokenFeeHistory.Terms memory saved = token.feeTermsAt(address(this), timestamp);
        assert(saved.value == value && saved.supply == supply);
    }


    function check(ITokenFeeHistory token, address user, uint from, uint to, uint amount) internal view {

        uint total;
        while (from < to) {

            ITokenFeeHistory.Terms memory saved = token.feeTermsAt(user, from);
            assert(saved.until > from);
            uint end = saved.until < to ? saved.until : to;
            total += saved.balance * (end - from);
            from = end;
        }
        assert(total == amount);
    }


    function test_beforeDeploymentAndExclusiveBoundary() public view {

        terms(property, 0, 0, 0);
        terms(property, 10, 0, 0);
        terms(property, 11, SUPPLY, SUPPLY);
        terms(tag, 11, 0, 0);
        ITokenFeeHistory.Terms memory initial = property.feeTermsAt(address(this), 0);
        assert(initial.balance == 0 && initial.until == 10);
    }


    function test_futureTermsRevert() public {

        vm.expectRevert("Future fee terms");
        tag.feeTermsAt(USER, 11);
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
        ITokenFeeHistory.Terms memory saved = tag.feeTermsAt(USER, 10);
        assert(saved.balance == max && saved.until == 13);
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
