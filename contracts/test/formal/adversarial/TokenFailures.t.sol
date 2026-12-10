// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {deployPool} from "../../helpers/PoolProxy.sol";
import {Test} from "forge-std/Test.sol";
import {LiquidityToken} from "../../adversarial/liquidityOperations.t.sol";
import {LiquidityPool} from "../../../verification/legacy/liquidityPool.sol";

/// @dev Modelli malevoli preesistenti, separati dalle prove con token reali.
contract TokenFailuresFormal is Test {
    LiquidityToken internal quote;
    LiquidityToken internal tag;
    LiquidityPool internal pool;

    function setUp() public {
        quote = new LiquidityToken(6);
        tag = new LiquidityToken(6);
        pool = deployPool(address(quote), address(tag), address(this));
        quote.mint(address(this), 10000);
        tag.mint(address(this), 10000);
        quote.approve(address(pool), 10000);
        tag.approve(address(pool), 10000);
    }

    function unchanged() internal view {
        assert(pool.totalLiquidity() == 0);
        assert(pool.reserveUSDT() == 0 && pool.reserveTAG() == 0);
        assert(quote.balanceOf(address(this)) == 10000);
        assert(tag.balanceOf(address(this)) == 10000);
        assert(quote.balanceOf(address(pool)) == 0 && tag.balanceOf(address(pool)) == 0);
        assert(quote.allowance(address(this), address(pool)) == 10000);
        assert(tag.allowance(address(this), address(pool)) == 10000);
    }

    function test_transferRollback(uint mode, bool second) public {
        vm.assume(mode >= 1 && mode <= 4);
        (second ? tag : quote).setModes(mode, 0);
        vm.expectRevert();
        pool.addLiquidity(2000, 2000, 1);
        unchanged();
    }

    function test_emptyReturn(bool second) public {
        (second ? tag : quote).setModes(5, 0);
        pool.addLiquidity(2000, 2000, 1);
        assert(pool.totalLiquidity() == 2000);
        assert(quote.balanceOf(address(pool)) == 2000 && tag.balanceOf(address(pool)) == 2000);
    }

    function test_reentrantRollback(bool second, uint operation) public {
        vm.assume(operation <= 4);
        bytes memory data;
        if (operation == 0) data = abi.encodeCall(pool.addLiquidity, (1, 1, 1));
        if (operation == 1) data = abi.encodeCall(pool.removeLiquidity, (1, 0, 0));
        if (operation == 2) data = abi.encodeCall(pool.swap, (1, true, 0));
        if (operation == 3) data = abi.encodeCall(pool.propertyToTAG, (address(quote), 1));
        if (operation == 4) data = abi.encodeCall(pool.TAGtoProperty, (address(quote), 1, 0));
        (second ? tag : quote).setCallback(address(pool), data);
        vm.expectRevert(abi.encodeWithSignature("ReentrancyGuardReentrantCall()"));
        pool.addLiquidity(2000, 2000, 1);
        unchanged();
    }
}
