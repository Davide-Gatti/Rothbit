// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {IPropertyMintCall} from "../helpers/PropertyMintCall.sol";

import {deployPool} from "../helpers/PoolProxy.sol";

import {Test} from "forge-std/Test.sol";
import {Property} from "../../src/Tokens/Property.sol";
import {TAG} from "../../src/Tokens/TAG.sol";
import {LiquidityPool} from "../../verification/legacy/liquidityPool.sol";

import {BackedTAG} from "../helpers/BackedTAG.sol";

/// @dev Prove dal deploy e sequenze finite. Nessuna scrittura arbitraria nello storage.
contract PropertyFormal is Test, BackedTAG {
    Property internal token;
    LiquidityPool internal pool;
    address internal constant recipient = address(0xA11CE);
    uint internal constant supply = 21_000_000 * 10**6;

    function setUp() public {
        vm.warp(1);
        token = new Property("Property", "PROP", "ITA03A", address(this), recipient, supply);
        TAG tag = new TAG(address(this), "ITA03A");
        pool = deployPool(address(token), address(tag), address(this));
        tag.setPool(address(pool));
        pool.addAllowedProperty(address(token));
        token.setPool(address(pool));
    }

    function test_initialState() public view {
        assert(token.totalSupply() == supply);
        assert(token.balanceOf(recipient) == supply);
        assert(token.getValue() == supply);
        assert(token.owner() == address(this));
    }


    function test_fixedSupplyForEveryAmountAndTime(uint amount, uint64 elapsed) public {
        vm.warp(1 + uint(elapsed));
        vm.expectRevert();
        IPropertyMintCall(address(token)).mint(recipient, amount);
        assert(token.totalSupply() == supply);
        assert(token.balanceOf(recipient) == supply);
    }

    function test_valuationIndependent(uint value) public {
        vm.assume(value >= supply / 2 && value <= supply * 2);
        revalueProperty(pool, token, value);
        assert(token.getValue() == value);
        assert(token.totalSupply() == supply);
    }

    function test_unauthorized(address caller, uint amount) public {
        vm.assume(caller != address(this) && caller != address(pool));
        vm.startPrank(caller);
        vm.expectRevert();
        IPropertyMintCall(address(token)).mint(recipient, amount);
        vm.expectRevert();
        token.updateValue(amount);
        vm.stopPrank();
        assert(token.totalSupply() == supply && token.getValue() == supply);
    }

    function test_twoStepOwnership() public {
        token.transferOwnership(recipient);
        assert(token.owner() == address(this));
        vm.prank(recipient);
        vm.expectRevert();
        token.updateValue(2);
        vm.prank(recipient);
        token.acceptOwnership();
        vm.expectRevert();
        token.updateValue(2);
        vm.prank(recipient);
        vm.expectRevert("Caller must be pool");
        token.updateValue(2);
        // One permitted annual step suffices to verify that ownership transfer
        // does not change the pool's authority to update the valuation.
        revalueProperty(pool, token, supply / 2);
        assert(token.owner() == recipient && token.getValue() == supply / 2);
    }

    function test_transferAndAllowance(uint amount, uint allowance) public {
        vm.assume(amount <= supply && allowance >= amount);
        vm.prank(recipient);
        token.approve(address(this), allowance);
        token.transferFrom(recipient, address(0xB0B), amount);
        assert(token.balanceOf(recipient) == supply - amount);
        assert(token.balanceOf(address(0xB0B)) == amount);
        assert(token.totalSupply() == supply);
        assert(token.allowance(recipient, address(this)) ==
            (allowance == type(uint).max ? allowance : allowance - amount));
    }
}

contract TAGFormal is Test {
    TAG internal token;
    LiquidityPool internal pool;
    address internal constant recipient = address(0xA11CE);

    function setUp() public {
        vm.warp(1);
        token = new TAG(address(this), "ITA03A");
        assert(keccak256(bytes(token.getTAG())) == keccak256(bytes("ITA03A")));
        Property quote = new Property("Quote", "Q", "ITA03A", address(this), recipient, 1);
        pool = deployPool(address(quote), address(token), address(this));
    }

    function test_linkOnce() public {
        token.setPool(address(pool));
        vm.expectRevert("Pool already set");
        token.setPool(address(pool));
        assert(token.pool() == address(pool));
    }

    function test_linkUnauthorized(address caller) public {
        vm.assume(caller != address(this));
        vm.prank(caller);
        vm.expectRevert();
        token.setPool(address(pool));
        assert(token.pool() == address(0));
    }

    function test_poolPermissions(address caller, uint amount) public {
        token.setPool(address(pool));
        vm.assume(caller != address(pool));
        vm.startPrank(caller);
        vm.expectRevert("Caller must be pool");
        token.mint(recipient, amount);
        vm.expectRevert("Caller must be pool");
        token.burn(recipient, amount);
        vm.expectRevert("Caller must be pool");
        token.updateValue(amount);
        vm.stopPrank();
        assert(token.totalSupply() == 0 && token.getValue() == 0);
    }

    function test_mintBurnExact(uint amount, uint value) public {
        vm.assume(amount < type(uint).max);
        token.setPool(address(pool));
        vm.startPrank(address(pool));
        token.mint(recipient, amount);
        assert(token.balanceOf(recipient) == amount);
        assert(token.totalSupply() == amount);
        token.updateValue(value);
        token.burn(recipient, amount);
        vm.stopPrank();
        assert(token.balanceOf(recipient) == 0 && token.totalSupply() == 0);
        assert(token.getValue() == value);
        assert(token.allowance(recipient, address(pool)) == 0);
    }

    function test_supplyOverflowRollback() public {
        token.setPool(address(pool));
        vm.prank(address(pool));
        token.mint(recipient, 1);
        vm.prank(address(pool));
        vm.expectRevert(abi.encodeWithSignature("Panic(uint256)", 0x11));
        token.mint(recipient, type(uint).max);
        assert(token.totalSupply() == 1 && token.balanceOf(recipient) == 1);
    }

    function test_twoStepOwnershipPreservesPool() public {
        token.setPool(address(pool));
        token.transferOwnership(recipient);
        assert(token.owner() == address(this));
        vm.prank(recipient);
        token.acceptOwnership();
        assert(token.owner() == recipient && token.pool() == address(pool));
        vm.prank(recipient);
        vm.expectRevert("Caller must be pool");
        token.mint(recipient, 1);
        vm.prank(address(pool));
        token.mint(recipient, 1);
        assert(token.totalSupply() == 1);
    }
}

/// @dev Il deploy non assegna TAG; le prove ERC20 partono da collaterale reale.
contract TAGDeployFormal is Test, BackedTAG {
    function deployBacked(uint supply) internal returns(TAG token) {
        token = new TAG(address(this), "ITA03A");
        assert(keccak256(bytes(token.getTAG())) == keccak256(bytes("ITA03A")));
        assert(token.totalSupply() == 0 && token.getValue() == 0);
        Property quote = new Property("Quote", "Q", "ITA03A", address(this), address(this), 1);
        LiquidityPool pool = deployPool(address(quote), address(token), address(this));
        token.setPool(address(pool));
        fundTAG(token, pool, supply, supply, address(this));
    }

    function test_initialSupplyAndTransfer(uint supply, uint amount) public {
        vm.assume(supply > 0 && amount <= supply);
        TAG token = deployBacked(supply);
        assert(token.totalSupply() == supply && token.balanceOf(address(this)) == supply);
        token.transfer(address(0xA11CE), amount);
        assert(token.balanceOf(address(this)) == supply - amount);
        assert(token.balanceOf(address(0xA11CE)) == amount);
        assert(token.totalSupply() == supply && token.getValue() == supply);
    }

    function test_allowance(uint supply, uint amount, uint allowance) public {
        vm.assume(supply > 0 && amount <= supply && allowance >= amount);
        TAG token = deployBacked(supply);
        token.approve(address(0xB0B), allowance);
        vm.prank(address(0xB0B));
        token.transferFrom(address(this), address(0xA11CE), amount);
        assert(token.balanceOf(address(this)) == supply - amount);
        assert(token.balanceOf(address(0xA11CE)) == amount);
        assert(token.totalSupply() == supply);
        assert(token.allowance(address(this), address(0xB0B)) ==
            (allowance == type(uint).max ? allowance : allowance - amount));
    }
}
