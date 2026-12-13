// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {BalanceHistory} from "../src/Tokens/BalanceHistory.sol";
import {TAG} from "../src/Tokens/TAG.sol";
import {deployConversionPool} from "./helpers/PoolProxy.sol";



contract HistoryDifferentialTest is Test {

    using BalanceHistory for BalanceHistory.Trace;

    BalanceHistory.Trace internal wallet;
    BalanceHistory.Trace internal custody;

    // Oracolo indipendente in base 2^128. Nessuna chiamata a Math.mul512 o Math.add512.
    struct Area {

        uint upper;
        uint lower;
    }

    uint internal constant BASE = 1 << 128;
    uint internal constant STEPS = 24;


    function add(Area memory area, uint balance, uint secondsHeld) internal pure {

        uint low = area.lower + (balance % BASE) * secondsHeld;
        area.upper += (balance / BASE) * secondsHeld + low / BASE;
        area.lower = low % BASE;
    }


    function compare(Area memory expected, BalanceHistory.Integral memory actual) internal pure {

        assert(actual.high == expected.upper / BASE);
        assert(actual.low == (expected.upper % BASE) * BASE + expected.lower);
    }


    function divide(Area memory area, uint duration) internal pure returns(uint) {

        uint upper = area.upper / duration;
        uint lower = ((area.upper % duration) * BASE + area.lower) / duration;
        return upper * BASE + lower;
    }


    function testFuzz_fullRangeAverage(uint a, uint b, uint48 duration, uint48 split) public {

        vm.assume(duration > 0);
        uint first = uint(split) % (uint(duration) + 1);
        vm.warp(0);
        wallet.record(a);
        vm.warp(first);
        wallet.record(0);
        custody.record(b);
        vm.warp(duration);

        Area memory expected;
        add(expected, a, first);
        add(expected, b, duration - first);
        uint actual = BalanceHistory.average(wallet.integral(0, duration), custody.integral(0, duration), duration);
        assert(actual == divide(expected, duration));
    }


    function testFuzz_walletAndCustodyAgainstLinearScan(uint seed, uint16 start, uint16 length) public {

        uint from = start % 300;
        uint to = from + 1 + length % 300;
        uint timestamp = 1;
        Area memory held;
        Area memory deposited;
        Area memory combined;

        for (uint i; i < STEPS; i++) {

            seed = uint(keccak256(abi.encode(seed, i)));
            // Distribuzione tra wallet e custodia senza superare la supply massima.
            uint total = i % 5 == 0 ? type(uint).max : uint(keccak256(abi.encode(seed)));
            uint balance = i % 7 == 0 ? 0 : seed & total;
            vm.warp(timestamp);
            wallet.record(balance);
            custody.record(total - balance);

            uint next = i + 1 == STEPS ? 1000 : timestamp + seed % 32;
            uint left = timestamp > from ? timestamp : from;
            uint right = next < to ? next : to;
            if (right > left) {

                add(held, balance, right - left);
                add(deposited, total - balance, right - left);
                add(combined, total, right - left);
            }
            timestamp = next;
        }
        vm.warp(timestamp);
        BalanceHistory.Integral memory a = wallet.integral(from, to);
        BalanceHistory.Integral memory b = custody.integral(from, to);
        compare(held, a);
        compare(deposited, b);
        assert(BalanceHistory.average(a, b, uint48(to - from)) == divide(combined, to - from));
    }


    function testFuzz_independentValueAndSupplyLookups(uint seed, uint16 when) public {

        vm.warp(1);
        TAG tag = new TAG(address(this), "ITA03A");
        address pool = address(deployConversionPool(address(tag), address(this), "ITA03A"));
        tag.setPool(pool);
        uint query = when % 200;
        uint timestamp = 1;
        uint value;
        uint supply;
        uint current;

        vm.startPrank(pool);
        for (uint i; i < STEPS; i++) {

            seed = uint(keccak256(abi.encode(i, seed)));
            timestamp += seed % 12;
            vm.warp(timestamp);
            if (i % 3 != 0) {

                tag.updateValue(seed);
                if (timestamp < query) value = seed;
            }
            if (i % 3 != 1) {

                if (i % 4 == 0 && current > 0) {

                    tag.burn(address(this), 1);
                    current--;
                } else {

                    tag.mint(address(this), 2);
                    current += 2;
                }
                if (timestamp < query) supply = current;
            }
        }
        vm.stopPrank();
        (uint savedValue, uint savedSupply) = tag.feeTermsBefore(query);
        assert(savedValue == value && savedSupply == supply);
    }
}
