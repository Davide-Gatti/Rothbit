// SPDX-License-Identifier: MIT
pragma solidity ^0.8.37;

contract Smoke {
    function test_valid(uint x) public pure {
        assert(x + 0 == x);
    }

    // Intentionally false for EVERY input. Must never run in the ordinary suite.
    function test_invalid(uint x) public pure {
        assert(x + 0 != x);
    }
}
