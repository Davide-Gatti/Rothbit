// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG} from "../src/Tokens/TAG.sol";
import {PropertyFees} from "../src/PropertyFees.sol";
import {FeesPool, FeesUSDT} from "./propertyFees.t.sol";


contract HistorySequencesTest is Test {

    Property public property;
    PropertyFees public fees;
    TAG tag;
    FeesPool pool;
    address alice = makeAddr("Alice");
    address bob = makeAddr("Bob");
    address third = makeAddr("Third");

    struct State {

        uint wallet;
        uint other;
        uint custody;
        uint value;
    }


    function setUp() public {

        vm.warp(1);
        tag = new TAG(address(this), "ITA03A");
        pool = new FeesPool(address(tag));
        tag.setPool(address(pool));
        property = new Property("Property", "PROP", "ITA03A", address(this), alice, 21_000_000e6);
        pool.allow(address(property));
        property.setPool(address(pool));
        fees = PropertyFees(address(new TransparentUpgradeableProxy(
            address(new PropertyFees()), address(this),
            abi.encodeCall(PropertyFees.initialize, (
                address(property), address(new FeesUSDT()), bob, address(this)
            ))
        )));
        fees.setGovernance(address(this));
        vm.prank(bob);
        tag.approve(alice, type(uint).max);
    }


    function move(State memory state, uint seed) private {

        uint amount = (seed >> 8) % 1e15;
        uint action = seed % 9;
        if (action == 0) {

            vm.prank(address(pool));
            tag.updateValue(seed);
            state.value = seed;

        } else if (action == 1) {

            amount %= state.wallet + 1;
            vm.prank(address(pool));
            tag.burn(alice, amount);
            state.wallet -= amount;

        } else if (action == 2 && state.wallet > 0) {

            amount = 1 + amount % state.wallet;
            vm.prank(alice);
            tag.transfer(third, amount);
            state.wallet -= amount;
            state.custody += amount;

        } else if (action == 3 && state.custody > 0) {

            amount = 1 + amount % state.custody;
            vm.prank(third);
            tag.transfer(alice, amount);
            state.wallet += amount;
            state.custody -= amount;

        } else if (action == 4) {

            amount %= state.wallet + 1;
            vm.prank(alice);
            tag.transfer(bob, amount);
            state.wallet -= amount;
            state.other += amount;

        } else if (action == 5) {

            amount %= state.other + 1;
            vm.prank(alice);
            tag.transferFrom(bob, alice, amount);
            state.wallet += amount;
            state.other -= amount;

        } else if (action == 6) {

            vm.prank(alice);
            tag.transfer(alice, amount % (state.wallet + 1));

        } else if (action == 7) {

            vm.expectRevert();
            vm.prank(alice);
            tag.transfer(bob, state.wallet + 1);

        } else {

            vm.prank(address(pool));
            tag.mint(alice, amount);
            state.wallet += amount;
        }
    }


    function check(State memory state, uint timestamp) private view {

        uint supply = state.wallet + state.custody + state.other;
        assertEq(tag.totalSupply(), supply);
        assertEq(tag.balanceOf(alice), state.wallet);
        assertEq(tag.balanceOf(bob), state.other);
        assertEq(tag.balanceOf(third), state.custody);
        assertEq(tag.feeTermsAt(alice, timestamp).balance, state.wallet);
        assertEq(tag.feeTermsAt(bob, timestamp).balance, state.other);
        assertEq(tag.feeTermsAt(third, timestamp).balance, state.custody);
        assertEq(tag.feeTermsAt(alice, timestamp).value, state.value);
        assertEq(tag.feeTermsAt(alice, timestamp).supply, supply);
    }


    /// forge-config: default.fuzz.runs = 32
    function testFuzz_longHistory(uint seed) public {

        State memory state;
        uint timestamp = 1;
        uint boundary;
        uint value;
        uint supply;
        for (uint i; i < 512; i++) {

            seed = uint(keccak256(abi.encode(seed, i)));
            uint elapsed = i % 4 == 0 ? 0 : 1 + (seed >> 128) % 1 days;
            timestamp += elapsed;
            vm.warp(timestamp);
            if (elapsed != 0) {

                boundary = timestamp - 1;
                value = state.value;
                supply = state.wallet + state.custody + state.other;
            }
            move(state, seed);
            check(state, timestamp);
            assertEq(tag.feeTermsAt(alice, boundary).value, value);
            assertEq(tag.feeTermsAt(alice, boundary).supply, supply);
        }
    }


    /// forge-config: default.fuzz.runs = 32
    function testFuzz_sharedCustody(uint seed) public {

        State[2] memory users;
        uint half = property.totalSupply() / 2;
        uint timestamp = 1;
        uint excess;
        vm.prank(alice);
        property.transfer(bob, half);
        for (uint i; i < 2; i++) {

            users[i].wallet = half;
            vm.prank(i == 0 ? alice : bob);
            property.approve(address(fees), type(uint).max);
        }
        for (uint i; i < 512; i++) {

            seed = uint(keccak256(abi.encode(seed, i)));
            uint elapsed = seed % 16;
            timestamp += elapsed;
            vm.warp(timestamp);
            vm.roll(block.number + 1);
            uint index = (seed >> 8) % 2;
            address owner = index == 0 ? alice : bob;
            State memory user = users[index];
            uint amount = 1 + (seed >> 16) % 1e9;
            vm.prank(owner);
            if (i % 7 == 0) {

                property.transfer(address(fees), amount);
                excess += amount;
                user.wallet -= amount;

            } else if (seed % 2 == 0 && user.custody >= amount) {

                fees.withdraw(amount);
                user.wallet += amount;
                user.custody -= amount;

            } else {

                fees.deposit(amount);
                user.wallet -= amount;
                user.custody += amount;
            }

            for (uint j; j < 2; j++) {

                address wallet = j == 0 ? alice : bob;
                assertEq(property.balanceOf(wallet), users[j].wallet);
                assertEq(fees.depositedBalance(wallet), users[j].custody);
                assertEq(property.feeTermsAt(wallet, timestamp).balance, users[j].wallet);
            }
            assertEq(property.balanceOf(address(fees)), users[0].custody + users[1].custody + excess);
        }
    }
}
