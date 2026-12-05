// SPDX-License-Identifier: MIT
pragma solidity ^0.8.37;

contract Smoke {
    function test_valid(uint x) public pure {
        assert((x ^ x) == 0);
    }

    // Intentionally false for EVERY input. Must never run in the ordinary suite.
    function test_invalid(uint x) public pure {
        assert((x ^ x) == 1);
    }
}
