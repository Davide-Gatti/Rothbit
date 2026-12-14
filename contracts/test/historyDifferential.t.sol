// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {BalanceHistory} from "../src/Tokens/BalanceHistory.sol";
import {ITokenFeeHistory} from "../src/Tokens/TokenFeeHistory.sol";
import {TAG} from "../src/Tokens/TAG.sol";
import {deployConversionPool} from "./helpers/PoolProxy.sol";



contract HistoryDifferentialTest is Test {

    using BalanceHistory for BalanceHistory.Trace;

    BalanceHistory.Trace internal wallet;
    uint internal constant STEPS = 24;


    function testFuzz_balanceAgainstLinearScan(uint seed, uint16 when) public {

        uint query = when % 400;
        uint timestamp;
        uint expected;
        uint until = type(uint).max;
        uint previous;

        for (uint i; i < STEPS; i++) {

            seed = uint(keccak256(abi.encode(seed, i)));
            timestamp += 1 + seed % 32;
            uint balance = i % 5 == 0 ? 0 : i % 3 == 0 ? previous : seed;
            vm.warp(timestamp);
            wallet.record(balance);

            if (timestamp <= query) expected = balance;
            else if (balance != previous && timestamp < until) until = timestamp;
            previous = balance;
        }

        (uint actual, uint end) = wallet.balanceAt(query);
        assertEq(actual, expected);
        assertEq(end, until);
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
        uint until = type(uint).max;

        vm.startPrank(pool);
        for (uint i; i < STEPS; i++) {

            seed = uint(keccak256(abi.encode(i, seed)));
            timestamp += seed % 12;
            vm.warp(timestamp);
            if (timestamp > query && timestamp < until) until = timestamp;
            if (i % 3 != 0) {

                tag.updateValue(seed);
                if (timestamp <= query) value = seed;
            }
            if (i % 3 != 1) {

                if (i % 4 == 0 && current > 0) {

                    tag.burn(address(this), 1);
                    current--;
                } else {

                    tag.mint(address(this), 2);
                    current += 2;
                }
                if (timestamp <= query) supply = current;
            }
        }
        vm.stopPrank();
        if (query > timestamp) vm.warp(query);
        ITokenFeeHistory.Terms memory saved = tag.feeTermsAt(address(this), query);
        assert(saved.value == value && saved.supply == supply);
        assert(saved.balance == supply && saved.until == until);
    }
}
