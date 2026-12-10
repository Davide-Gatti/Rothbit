// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {IPropertyMintCall} from "../helpers/PropertyMintCall.sol";

import {deployPool} from "../helpers/PoolProxy.sol";

import {Test} from "forge-std/Test.sol";
import {Property} from "../../src/Tokens/Property.sol";
import {TAG} from "../../src/Tokens/TAG.sol";
import {LiquidityPool} from "../../verification/legacy/liquidityPool.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

import {BackedTAG} from "../helpers/BackedTAG.sol";

contract PoolFormal is Test, BackedTAG {
    Property internal quote;
    Property internal property;
    Property internal backing;
    TAG internal tag;
    LiquidityPool internal pool;
    uint internal constant supply = 21_000_000 * 10**6;
    address internal constant trader = address(0xB0B);

    function setUp() public {
        vm.warp(1);
        quote = new Property("Quote", "Q", "ITA03A", address(this), address(this), supply);
        property = new Property("Property", "P", "ITA03A", address(this), address(this), supply);
        tag = new TAG(address(this), "ITA03A");
        pool = deployPool(address(quote), address(tag), address(this));
        tag.setPool(address(pool));
        backing = fundTAG(tag, pool, supply, supply, address(this));
        pool.addAllowedProperty(address(property));
        property.setPool(address(pool));
        quote.approve(address(pool), type(uint).max);
        tag.approve(address(pool), type(uint).max);
        property.approve(address(pool), type(uint).max);
    }

    function covered() internal view {
        assert(quote.balanceOf(address(pool)) >= pool.reserveUSDT());
        assert(tag.balanceOf(address(pool)) >= pool.reserveTAG());
        assert(property.balanceOf(address(pool)) >= pool.depositedProperties(address(property)));
    }

    function test_initialLiquidity(uint a, uint b) public {
        vm.assume(a > 0 && a <= supply && b > 0 && b <= supply);
        // For uint inputs whose product cannot overflow, floor(sqrt(a*b)) > 1000
        // iff a*b >= 1001**2. This avoids executing sqrt in the harness.
        vm.assume(a * b >= 1001 ** 2);
        (uint usedA, uint usedB, uint shares) = pool.addLiquidity(a, b, 1);
        assert(usedA == a && usedB == b);
        // Independent floor-sqrt characterization, not only the same formula.
        assert((shares + 1000) ** 2 <= a * b);
        assert((shares + 1001) ** 2 > a * b);
        assert(pool.liquidity(address(0)) == 1000);
        assert(pool.totalLiquidity() == shares + 1000);
        assert(pool.liquidity(address(this)) == shares);
        assert(pool.reserveUSDT() == a && pool.reserveTAG() == b);
        covered();
    }

    function test_initialMinimumRollback(uint minimum) public {
        vm.assume(minimum > 1000);
        vm.expectRevert("Insufficient liquidity minted");
        pool.addLiquidity(2000, 2000, minimum);
        assert(pool.totalLiquidity() == 0 && pool.reserveTAG() == 0);
        assert(quote.balanceOf(address(this)) == supply);
        assert(tag.balanceOf(address(this)) == supply);
    }

    function test_initialProductOverflow(uint a, uint b) public {
        vm.assume(b > 0 && a > type(uint).max / b);
        vm.expectRevert(abi.encodeWithSignature("Panic(uint256)", 0x11));
        pool.addLiquidity(a, b, 1);
        assert(pool.totalLiquidity() == 0 && pool.reserveUSDT() == 0);
    }

    function test_roundTrip(uint a, uint b, uint maxA, uint maxB) public {
        vm.assume(a > 1000 && a < supply && b > 1000 && b < supply);
        vm.assume(maxA > 0 && maxA <= supply - a && maxB > 0 && maxB <= supply - b);
        pool.addLiquidity(a, b, 1);
        uint oldTotal = pool.totalLiquidity();
        uint shares = Math.min(maxA * oldTotal / a, maxB * oldTotal / b);
        vm.assume(shares > 0);
        quote.transfer(trader, maxA);
        tag.transfer(trader, maxB);
        vm.startPrank(trader);
        quote.approve(address(pool), maxA);
        tag.approve(address(pool), maxB);
        (uint usedA, uint usedB, uint minted) = pool.addLiquidity(maxA, maxB, 1);
        assert(minted == shares && usedA <= maxA && usedB <= maxB);
        assert(usedA * oldTotal >= minted * a && usedB * oldTotal >= minted * b);
        assert((usedA - 1) * oldTotal < minted * a);
        assert((usedB - 1) * oldTotal < minted * b);
        uint expectedA = minted * pool.reserveUSDT() / pool.totalLiquidity();
        uint expectedB = minted * pool.reserveTAG() / pool.totalLiquidity();
        if (expectedA == 0 || expectedB == 0) {
            vm.expectRevert("Amounts must be > 0");
            pool.removeLiquidity(minted, 0, 0);
            vm.stopPrank();
            assert(pool.liquidity(trader) == minted);
            assert(quote.balanceOf(trader) == maxA - usedA);
            assert(tag.balanceOf(trader) == maxB - usedB);
            covered();
            return;
        }
        (uint outA, uint outB) = pool.removeLiquidity(minted, 0, 0);
        vm.stopPrank();
        assert(outA <= usedA && outB <= usedB);
        assert(quote.balanceOf(trader) <= maxA && tag.balanceOf(trader) <= maxB);
        assert(pool.totalLiquidity() == oldTotal && pool.liquidity(trader) == 0);
        assert(pool.liquidity(address(0)) == 1000);
        covered();
    }

    function test_withdrawal(uint shares) public {
        pool.addLiquidity(1_000_000, 2_000_000, 1);
        uint total = pool.totalLiquidity();
        vm.assume(shares > 1 && shares <= pool.liquidity(address(this)));
        (uint a, uint b) = pool.removeLiquidity(shares, 0, 0);
        assert(a == shares * 1_000_000 / total);
        assert(b == shares * 2_000_000 / total);
        assert(pool.totalLiquidity() == total - shares);
        assert(pool.liquidity(address(0)) == 1000);
        covered();
    }

    function test_donationSeparated(uint a, uint b) public {
        vm.assume(a <= supply - 2000 && b <= supply - 2000);
        quote.transfer(address(pool), a);
        tag.transfer(address(pool), b);
        pool.addLiquidity(2000, 2000, 1000);
        pool.removeLiquidity(1000, 1000, 1000);
        assert(pool.reserveUSDT() == 1000 && pool.reserveTAG() == 1000);
        assert(quote.balanceOf(address(pool)) == a + 1000);
        assert(tag.balanceOf(address(pool)) == b + 1000);
    }

    function test_swap(uint a, uint b, uint amount, bool isQuote) public {
        vm.assume(a > 1000 && a < supply && b > 1000 && b < supply);
        vm.assume(amount > 0 && amount <= supply - (isQuote ? a : b));
        pool.addLiquidity(a, b, 1);
        uint inReserve = isQuote ? a : b;
        uint outReserve = isQuote ? b : a;
        uint numerator = amount * 995 * outReserve;
        uint denominator = inReserve * 1000 + amount * 995;
        uint expected = numerator / denominator;
        uint beforeA = quote.balanceOf(address(this));
        uint beforeB = tag.balanceOf(address(this));
        pool.swap(amount, isQuote, expected);
        assert(expected * denominator <= numerator);
        assert((expected + 1) * denominator > numerator);
        assert(pool.reserveUSDT() == (isQuote ? a + amount : a - expected));
        assert(pool.reserveTAG() == (isQuote ? b - expected : b + amount));
        assert(quote.balanceOf(address(this)) == (isQuote ? beforeA - amount : beforeA + expected));
        assert(tag.balanceOf(address(this)) == (isQuote ? beforeB + expected : beforeB - amount));
        assert(pool.reserveUSDT() * pool.reserveTAG() >= a * b);
        assert(quote.totalSupply() == supply && tag.totalSupply() == supply);
        covered();
    }

    function test_swapMinimumRollback(uint amount, bool direction) public {
        vm.assume(amount > 0 && amount <= supply - 2000);
        pool.addLiquidity(2000, 2000, 1000);
        uint expected = amount * 995 * 2000 / (2000 * 1000 + amount * 995);
        vm.expectRevert("Insufficient output amount");
        pool.swap(amount, direction, expected + 1);
        assert(pool.reserveUSDT() == 2000 && pool.reserveTAG() == 2000);
        assert(quote.balanceOf(address(this)) == supply - 2000);
        assert(tag.balanceOf(address(this)) == supply - 2000);
    }

    function test_conversionDeposit(uint amount) public {
        vm.assume(amount > 0 && amount <= supply);
        pool.propertyToTAG(address(property), amount);
        uint fee = amount * 2 / 1000;
        assert(pool.depositedProperties(address(property)) == amount);
        assert(property.balanceOf(address(pool)) == amount);
        assert(tag.totalSupply() == supply + amount);
        assert(tag.getValue() == supply + amount);
        assert(tag.balanceOf(address(this)) == supply + amount - fee);
        assert(pool.reserveTAG() == fee);
        covered();
    }

    function test_conversionRedeem(uint deposit, uint amount) public {
        vm.assume(deposit > 0 && deposit <= supply);
        vm.assume(amount > 0 && amount <= deposit);
        pool.propertyToTAG(address(property), deposit);
        uint fee = amount * 2 / 1000;
        uint burned = amount - fee;
        pool.TAGtoProperty(address(property), amount, burned);
        assert(pool.depositedProperties(address(property)) == deposit - burned);
        assert(property.balanceOf(address(pool)) == deposit - burned);
        assert(tag.totalSupply() == supply + deposit - burned);
        assert(tag.getValue() == supply + deposit - burned);
        assert(pool.reserveTAG() == deposit * 2 / 1000 + fee);
        covered();
    }

    function test_depositAfterValuationZero(uint value) public {
        // Given value >= supply/2 and amount > 0, collateral is zero exactly
        // when amount == 1 and value < supply. The positive test covers the
        // complement, so the pair covers every input of the original test.
        vm.assume(value >= supply / 2 && value < supply);
        // In this range the helper always performs exactly one annual update.
        vm.warp(property.lastValueUpdate() + property.YEAR());
        pool.updatePropertyValue(address(property), value);
        vm.expectRevert("TAG amount must be > 0");
        pool.propertyToTAG(address(property), 1);
        assert(pool.depositedProperties(address(property)) == 0);
        assert(tag.totalSupply() == supply);
    }

    function test_depositAfterValuationPositive(uint value, uint amount) public {
        vm.assume(value >= supply / 2 && value <= supply * 2);
        vm.assume(amount > 0 && amount <= supply);
        // The admitted bounds make amount * value < 2**256, so this is
        // exactly the same floor quotient as Math.mulDiv in the pool.
        uint collateral = amount * value / supply;
        vm.assume(collateral > 0);
        vm.warp(property.lastValueUpdate() + property.YEAR());
        pool.updatePropertyValue(address(property), value);
        pool.propertyToTAG(address(property), amount);
        uint fee = collateral * 2 / 1000;
        assert(tag.totalSupply() == supply + collateral);
        assert(tag.getValue() == supply + collateral);
        assert(tag.balanceOf(address(this)) == supply + collateral - fee);
        assert(pool.reserveTAG() == fee);
        assert(pool.depositedProperties(address(property)) == amount);
        covered();
    }

    function test_splitDepositsTrackAggregateCollateral() public {
        revalueProperty(pool, property, supply * 3 / 2);
        pool.propertyToTAG(address(property), 1);
        pool.propertyToTAG(address(property), 1);
        assert(tag.totalSupply() == supply + 2);
        assert(tag.getValue() == supply + 3);
        assert(pool.depositedProperties(address(property)) == 2);

        revalueProperty(pool, property, supply * 3 / 4);
        assert(tag.totalSupply() == supply + 2);
        assert(tag.getValue() == supply + 1);
        assert(tag.getValue() == supply + Math.mulDiv(2, property.getValue(), property.totalSupply()));
        covered();
    }

    function test_rejectedMintPreservesRegisteredCollateral(uint amount) public {
        pool.propertyToTAG(address(property), 1000);
        uint oldValue = tag.getValue();
        uint oldSupply = tag.totalSupply();
        vm.warp(block.timestamp + property.YEAR());
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(address(this), amount);
        assert(property.totalSupply() == supply);
        assert(pool.depositedProperties(address(property)) == 1000);
        assert(tag.getValue() == oldValue);
        assert(tag.totalSupply() == oldSupply);
        covered();
    }

    function test_twoPropertiesKeepIndependentCollateralValues() public {
        pool.propertyToTAG(address(property), 1000);
        revalueProperty(pool, backing, supply * 2);
        revalueProperty(pool, property, supply / 2);

        uint backingValue = Math.mulDiv(
            pool.depositedProperties(address(backing)), backing.getValue(), backing.totalSupply()
        );
        uint propertyValue = Math.mulDiv(
            pool.depositedProperties(address(property)), property.getValue(), property.totalSupply()
        );
        assert(backingValue == supply * 2);
        assert(propertyValue == 500);
        assert(tag.getValue() == backingValue + propertyValue);
        assert(tag.totalSupply() == supply + 1000);
        covered();
    }

    function test_fullRedemptionCannotSeizeOtherProperty() public {
        pool.propertyToTAG(address(property), 1000);
        uint oldValue = tag.getValue();
        uint oldSupply = tag.totalSupply();

        vm.expectRevert("Insufficient deposited property");
        pool.TAGtoProperty(address(property), oldSupply, 0);

        assert(tag.getValue() == oldValue);
        assert(tag.totalSupply() == oldSupply);
        assert(pool.depositedProperties(address(backing)) == supply);
        assert(pool.depositedProperties(address(property)) == 1000);
        covered();
    }

    function test_redeemAfterValuation(uint value) public {
        vm.assume(value >= supply / 2 && value <= supply * 2);
        pool.propertyToTAG(address(property), 1000);
        revalueProperty(pool, property, value);
        uint revaluedTAG = tag.getValue();
        uint redeemedValue = Math.mulDiv(998, revaluedTAG, tag.totalSupply());
        uint released = Math.mulDiv(redeemedValue, supply, value);
        if (released == 0 || released > 1000) {
            vm.expectRevert();
            pool.TAGtoProperty(address(property), 1000, 0);
            assert(tag.totalSupply() == supply + 1000);
            assert(pool.depositedProperties(address(property)) == 1000);
        } else {
            pool.TAGtoProperty(address(property), 1000, released);
            assert(tag.totalSupply() == supply + 2);
            assert(tag.getValue() == supply + Math.mulDiv(1000 - released, value, supply));
            assert(revaluedTAG - tag.getValue() <= redeemedValue);
            assert(pool.depositedProperties(address(property)) == 1000 - released);
            assert(property.balanceOf(address(pool)) == 1000 - released);
            assert(pool.reserveTAG() == 4);
        }
        covered();
    }

    function test_redemptionBeyondDeposit(uint amount) public {
        // 1002 TAG spendono 2 di fee e riscattano esattamente il deposito di 1000.
        vm.assume(amount > 1002 && amount <= supply);
        pool.propertyToTAG(address(property), 1000);
        vm.expectRevert("Insufficient deposited property");
        pool.TAGtoProperty(address(property), amount, 0);
        assert(pool.depositedProperties(address(property)) == 1000);
        assert(tag.totalSupply() == supply + 1000);
    }

    function test_redemptionMinimumRollback(uint minimum) public {
        vm.assume(minimum > 998);
        pool.propertyToTAG(address(property), 1000);
        vm.expectRevert("Insufficient output amount");
        pool.TAGtoProperty(address(property), 1000, minimum);
        assert(pool.depositedProperties(address(property)) == 1000);
        assert(tag.totalSupply() == supply + 1000 && pool.reserveTAG() == 2);
    }

    function test_feeBeforeLiquidity() public {
        pool.propertyToTAG(address(property), 500);
        assert(pool.reserveTAG() == 1 && pool.totalLiquidity() == 0);
        pool.addLiquidity(2000, 2000, 1);
        assert(pool.totalLiquidity() == 2000);
        assert(pool.liquidity(address(this)) == 1000);
        assert(pool.reserveUSDT() == 2000 && pool.reserveTAG() == 2001);
        covered();
    }

    function test_zeroOutputSwap() public {
        pool.addLiquidity(2000, 2000, 1000);
        pool.swap(1, true, 0);
        assert(pool.reserveUSDT() == 2001 && pool.reserveTAG() == 2000);
    }

    function test_emptyWithdrawalDivisionByZero() public {
        vm.expectRevert();
        pool.removeLiquidity(1, 0, 0);
        assert(pool.totalLiquidity() == 0);
    }

    function test_whitelistUnauthorized(address caller, address candidate) public {
        vm.assume(caller != address(this));
        bool previouslyAllowed = pool.allowedProperties(candidate);
        vm.prank(caller);
        // ProxyAdmin is denied by the transparent proxy; other callers reach Ownable.
        vm.expectRevert();
        pool.addAllowedProperty(candidate);
        assert(pool.allowedProperties(candidate) == previouslyAllowed);
    }

    function test_whitelistUnauthorizedPreservesBothStates() public {
        assert(pool.allowedProperties(address(property)));
        assert(!pool.allowedProperties(address(quote)));
        test_whitelistUnauthorized(trader, address(property));
        test_whitelistUnauthorized(trader, address(quote));
    }
}
