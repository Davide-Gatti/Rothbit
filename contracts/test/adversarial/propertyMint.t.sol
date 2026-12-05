// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {IPropertyMintCall} from "../helpers/PropertyMintCall.sol";

import {RealTokens} from "../helpers/RealTokens.sol";

contract PropertyMintAdversarialTest is RealTokens {

    function setUp() public {
        deployTokens();
        initialize();
        vm.prank(alice);
        pool.propertyToTAG(address(property), 1e12);
    }


    function testFuzz_mintNeverCallsTAGOrChangesCollateral(uint amount, uint64 elapsed, bool toPool) public {
        bytes32 before = snapshot(bob);
        vm.warp(property.deployedAt() + uint(elapsed));
        vm.mockCallRevert(address(tag), abi.encodeWithSignature("updateValue(uint256)"), "TAG failure");
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(toPool ? address(pool) : bob, amount);
        assertEq(snapshot(bob), before);
        assertEq(property.totalSupply(), 21_000_000 * 10**6);
    }


    function test_callbackRejectsUnchangedSupply() public {
        uint supply = property.totalSupply();
        vm.prank(address(property));
        vm.expectRevert("Invalid supply change");
        pool.onPropertyMint(supply);
    }
}
