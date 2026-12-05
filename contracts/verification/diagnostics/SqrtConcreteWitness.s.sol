// SPDX-License-Identifier: MIT
pragma solidity ^0.8.37;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @dev Concrete witness for the spurious Kontrol path in PoolFormal.test_initialLiquidity.
contract SqrtConcreteWitness {
    function run() external pure {
        uint a = 2;
        uint b = 1;
        uint result = Math.sqrt(a * b);
        require(result == 1, "incorrect square root");
        require(((a * b + 1) >> 1) == 1, "incorrect right shift");

        // This pair satisfies the roundTrip preconditions and the small-product
        // branches of the reported symbolic path.
        uint c = 1001;
        require(Math.sqrt(c * c) == c, "incorrect round-trip square root");
        require((((c * c) / 384 + 384) >> 1) > 0, "incorrect Newton step");
    }
}
