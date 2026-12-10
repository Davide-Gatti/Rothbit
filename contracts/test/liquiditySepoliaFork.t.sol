// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {LiquidityPool} from "../verification/legacy/liquidityPool.sol";


contract LiquiditySepoliaForkTest is Test {

    // Deployment e blocco reali. Tutte le scritture avvengono soltanto sulla fork locale.
    LiquidityPool constant pool = LiquidityPool(0xb0a5F23C7C748A973203578bF56543751279dd15);
    IERC20 constant usdt = IERC20(0xd077A400968890Eacc75cdc901F0356c943e4fDb);
    IERC20 constant tag = IERC20(0x2c576091649dc83ea0c62F0e13967ea3b53112fB);


    function test_sepoliaDepositPartialAndFullWithdrawal() public {

        string memory rpc = vm.envOr("LIQUIDITY_FORK_RPC", string(""));
        if (bytes(rpc).length == 0) { vm.skip(true); return; }
        vm.createSelectFork(rpc, 11921546);

        assertEq(block.chainid, 11155111);
        assertEq(pool.TAG(), address(tag));
        assertEq(pool.USDT(), address(usdt));
        assertEq(pool.poolTAG(), "ITA03A");
        assertEq(pool.totalLiquidity(), 0);
        uint initialTAG = pool.reserveTAG();
        assertEq(initialTAG, 11741379);

        // Finanzia soltanto questo account di prova, senza alterare le riserve della pool.
        deal(address(usdt), address(this), 1000e6);
        deal(address(tag), address(this), 1000e6);
        assertTrue(usdt.approve(address(pool), 100e6));
        assertTrue(tag.approve(address(pool), 100e6));

        (uint usedUSDT, uint usedTAG, uint shares) = pool.addLiquidity(100e6, 100e6, 99499005);
        assertEq(usedUSDT, 100e6);
        assertEq(usedTAG, 100e6);
        assertEq(shares, 99999000);
        assertEq(pool.liquidity(address(this)), shares);
        assertEq(pool.liquidity(address(0)), 1000);
        assertEq(pool.reserveTAG(), initialTAG + 100e6);

        uint half = shares * 5000 / 10000;
        uint expectedUSDT = half * pool.reserveUSDT() / pool.totalLiquidity();
        uint expectedTAG = half * pool.reserveTAG() / pool.totalLiquidity();
        (uint receivedUSDT, uint receivedTAG) = pool.removeLiquidity(half, expectedUSDT * 995 / 1000, expectedTAG * 995 / 1000);
        assertEq(receivedUSDT, expectedUSDT);
        assertEq(receivedTAG, expectedTAG);

        uint rest = pool.liquidity(address(this));
        expectedUSDT = rest * pool.reserveUSDT() / pool.totalLiquidity();
        expectedTAG = rest * pool.reserveTAG() / pool.totalLiquidity();
        (receivedUSDT, receivedTAG) = pool.removeLiquidity(rest, expectedUSDT * 995 / 1000, expectedTAG * 995 / 1000);
        assertEq(receivedUSDT, expectedUSDT);
        assertEq(receivedTAG, expectedTAG);
        assertEq(pool.liquidity(address(this)), 0);
        assertEq(pool.totalLiquidity(), 1000);
        assertEq(usdt.balanceOf(address(pool)), pool.reserveUSDT());
        assertEq(tag.balanceOf(address(pool)), pool.reserveTAG());
    }
}
