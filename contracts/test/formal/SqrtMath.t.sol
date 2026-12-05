// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @dev Isolates the OpenZeppelin square root used by the pool's first deposit.
contract SqrtMathFormal is Test {
    uint internal constant supply = 21_000_000 * 10 ** 6;

    function test_sqrtAboveMinimum(uint product) public pure {
        vm.assume(product >= 1001 ** 2 && product <= supply * supply);
        uint root = Math.sqrt(product);
        assert(root > 1000);
        assert(root * root <= product);
        assert((root + 1) * (root + 1) > product);
    }
}
