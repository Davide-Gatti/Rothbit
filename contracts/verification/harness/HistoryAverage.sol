// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {BalanceHistory} from "../../src/Tokens/BalanceHistory.sol";


contract HistoryAverage {


    function average(uint a, uint b, uint c, uint d, uint48 duration) external pure returns(uint) {

        return BalanceHistory.average(BalanceHistory.Integral(a, b), BalanceHistory.Integral(c, d), duration);
    }
}
