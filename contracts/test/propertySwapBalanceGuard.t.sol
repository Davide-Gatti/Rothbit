// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {PropertySwapBalanceGuard} from "../verification/legacy/PropertySwapBalanceGuard.sol";


contract GuardTestToken is ERC20 {

    constructor() ERC20("TAG test", "TAG") {}
    function mint(address account, uint amount) external { _mint(account, amount); }
}


contract PropertySwapBalanceGuardTest is Test {

    PropertySwapBalanceGuard internal guard = new PropertySwapBalanceGuard();
    GuardTestToken internal token = new GuardTestToken();


    function test_existingTAGCannotSatisfyMinimumIncrease() public {

        token.mint(address(this), 1000000);
        guard.checkpoint(address(token));
        token.mint(address(this), 99);
        vm.expectRevert("Insufficient new TAG");
        guard.requireIncrease(address(token), 100);
        token.mint(address(this), 1);
        guard.requireIncrease(address(token), 100);
        assertEq(token.balanceOf(address(this)), 1000100);
        assertEq(token.balanceOf(address(guard)), 0);
        vm.expectRevert("Checkpoint mismatch");
        guard.requireIncrease(address(token), 1);
    }


    function test_checkpointsCannotBeConsumedOrOverwrittenByAnotherAccount() public {

        guard.checkpoint(address(token));
        vm.prank(address(0xB0B));
        guard.checkpoint(address(token));
        token.mint(address(this), 100);
        vm.prank(address(0xB0B));
        vm.expectRevert("Insufficient new TAG");
        guard.requireIncrease(address(token), 100);
        guard.requireIncrease(address(token), 100);
    }


    function test_rejectsMissingCheckpointWrongTokenEmptyCodeAndZeroMinimum() public {

        vm.expectRevert("Checkpoint mismatch");
        guard.requireIncrease(address(token), 1);
        vm.expectRevert("Token must be contract");
        guard.checkpoint(address(0));
        guard.checkpoint(address(token));
        address otherToken = address(new GuardTestToken());
        vm.expectRevert("Checkpoint mismatch");
        guard.requireIncrease(otherToken, 1);
        vm.expectRevert("Minimum increase must be > 0");
        guard.requireIncrease(address(token), 0);
    }


    function testFuzz_onlyNewTAGCounts(uint96 previous, uint96 minted, uint96 minimum) public {

        vm.assume(minimum > 0);
        token.mint(address(this), previous);
        guard.checkpoint(address(token));
        token.mint(address(this), minted);
        if (minted < minimum) vm.expectRevert("Insufficient new TAG");
        guard.requireIncrease(address(token), minimum);
        assertEq(token.balanceOf(address(guard)), 0);
    }
}
