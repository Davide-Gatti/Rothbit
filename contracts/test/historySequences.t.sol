// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG} from "../src/Tokens/TAG.sol";
import {PropertyFees} from "../src/PropertyFees.sol";
import {BalanceHistory} from "../src/Tokens/BalanceHistory.sol";
import {FeesPool, FeesUSDT} from "./propertyFees.t.sol";


contract HistorySequencesTest is Test {

    Property public property;
    PropertyFees public fees;
    TAG tag;
    FeesPool pool;
    address alice = makeAddr("Alice");
    address bob = makeAddr("Bob");

    struct State {

        uint wallet;
        uint other;
        uint custody;
        uint value;
        uint walletArea;
        uint otherArea;
        uint custodyArea;
    }


    function suspension() external view returns(address) {

        return address(fees);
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
                address(property), address(new FeesUSDT()), bob, 1_000_000e6, address(this)
            ))
        )));
        fees.setDAO(address(this));
        vm.prank(alice);
        tag.approve(address(fees), type(uint).max);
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
            fees.depositTAG(amount);
            state.wallet -= amount;
            state.custody += amount;

        } else if (action == 3 && state.custody > 0) {

            amount = 1 + amount % state.custody;
            vm.prank(alice);
            fees.withdrawTAG(amount);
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


    function area(address wallet, uint timestamp) private view returns(uint) {

        BalanceHistory.Integral memory result = tag.balanceIntegral(wallet, 0, timestamp);
        assertEq(result.high, 0);
        return result.low;
    }


    function check(State memory state, uint timestamp) private view {

        uint supply = state.wallet + state.custody + state.other;
        assertEq(tag.totalSupply(), supply);
        assertEq(tag.balanceOf(alice), state.wallet);
        assertEq(tag.balanceOf(bob), state.other);
        assertEq(tag.balanceOf(address(fees)), state.custody);
        assertEq(fees.position(alice).depositedTAG, state.custody);
        assertEq(area(alice, timestamp), state.walletArea);
        assertEq(area(bob, timestamp), state.otherArea);
        assertEq(area(address(fees), timestamp), state.custodyArea);

        checkCustody(state, timestamp, alice, 18);
    }


    // Lettura indipendente dell'ultimo checkpoint privato nel proxy.
    function checkCustody(State memory state, uint timestamp, address owner, uint mappingSlot) private view {

        bytes32 slot = keccak256(abi.encode(owner, mappingSlot));
        uint count = uint(vm.load(address(fees), slot));
        if (count == 0) {

            assertEq(state.custody, 0);
            assertEq(state.custodyArea, 0);

        } else {

            uint point = uint(keccak256(abi.encode(slot))) + 3 * (count - 1);
            uint packed = uint(vm.load(address(fees), bytes32(point)));
            uint low = uint(vm.load(address(fees), bytes32(point + 1)));
            uint held = uint(vm.load(address(fees), bytes32(point + 2)));
            assertEq(uint48(packed >> 48), 0);
            assertEq(held, state.custody);
            assertEq(low + held * (timestamp - uint48(packed)), state.custodyArea);
        }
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
            state.walletArea += state.wallet * elapsed;
            state.otherArea += state.other * elapsed;
            state.custodyArea += state.custody * elapsed;
            if (elapsed != 0) {

                boundary = timestamp;
                value = state.value;
                supply = state.wallet + state.custody + state.other;
            }
            move(state, seed);
            check(state, timestamp);
            (uint oldValue, uint oldSupply) = tag.feeTermsBefore(boundary);
            assertEq(oldValue, value);
            assertEq(oldSupply, supply);
            (uint currentValue, uint currentSupply) = tag.feeTermsBefore(timestamp + 1);
            assertEq(currentValue, state.value);
            assertEq(currentSupply, tag.totalSupply());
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
            for (uint j; j < 2; j++) {

                users[j].walletArea += users[j].wallet * elapsed;
                users[j].custodyArea += users[j].custody * elapsed;
            }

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
                BalanceHistory.Integral memory result = property.balanceIntegral(wallet, 0, timestamp);
                assertEq(result.high, 0);
                assertEq(result.low, users[j].walletArea);
                checkCustody(users[j], timestamp, wallet, 17);
            }
            assertEq(property.balanceOf(address(fees)), users[0].custody + users[1].custody + excess);
        }
    }
}
