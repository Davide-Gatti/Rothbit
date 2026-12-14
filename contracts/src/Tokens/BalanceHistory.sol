// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";


library BalanceHistory {


    struct Checkpoint {

        uint48 timestamp;
        uint balance;
    }

    struct Trace {

        Checkpoint[] checkpoints;
    }




    /// @notice Salva il nuovo saldo e l'ora da cui vale.
    /// @dev Se il saldo cambia più volte nello stesso secondo, salva solo l'ultimo.
    /// @param self Storico del saldo.
    /// @param balance Nuovo saldo in unità minime del token.
    function record(Trace storage self, uint balance) internal {

        uint48 timestamp = SafeCast.toUint48(block.timestamp);
        uint length = self.checkpoints.length;
        if (length == 0) {

            if (balance == 0) return;

        } else {

            Checkpoint storage previous = self.checkpoints[length - 1];
            if (timestamp == previous.timestamp) {

                previous.balance = balance;
                return;
            }
            if (balance == previous.balance) return;
        }

        Checkpoint storage point = self.checkpoints.push();
        point.timestamp = timestamp;
        point.balance = balance;
    }



    /// @notice Saldo efficace al secondo indicato e primo istante successivo in cui cambia.
    function balanceAt(Trace storage self, uint timestamp) internal view returns(uint balance, uint until) {

        uint next = upperBound(self, timestamp);
        if (next != 0) balance = self.checkpoints[next - 1].balance;
        until = next == self.checkpoints.length ? type(uint).max : self.checkpoints[next].timestamp;
    }



    function upperBound(Trace storage self, uint timestamp) private view returns(uint low) {

        uint high = self.checkpoints.length;

        while (low < high) {

            uint middle = Math.average(low, high);
            
            if (self.checkpoints[middle].timestamp > timestamp) high = middle;
            else low = middle + 1;
        }
    }
}
