// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";


library BalanceHistory {


    struct Integral {

        uint high;
        uint low;
    }

    struct Checkpoint {

        uint48 timestamp;
        uint48 high;
        uint low;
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

            if (balance != 0) self.checkpoints.push(Checkpoint(timestamp, 0, 0, balance));
            return;
        }


        Checkpoint storage previous = self.checkpoints[length - 1];
        if (timestamp == previous.timestamp) {

            previous.balance = balance;

        } else if (balance != previous.balance) {

            Integral memory total = extend(previous, timestamp);
            self.checkpoints.push(Checkpoint(timestamp, SafeCast.toUint48(total.high), total.low, balance));
        }
    }


    /// @notice Moltiplica ogni saldo per i secondi in cui è rimasto uguale e somma i risultati.
    /// @param self Storico del saldo.
    /// @param from Inizio del periodo, al più uguale a `to`.
    /// @param to Fine del periodo.
    /// @return result Totale del periodo, diviso in due parti per contenere numeri grandi.
    function integral(Trace storage self, uint from, uint to) internal view returns(Integral memory result) {

        Integral memory end = cumulativeAt(self, to);
        Integral memory start = cumulativeAt(self, from);
        result.high = end.high - start.high - (end.low < start.low ? 1 : 0);
        unchecked { result.low = end.low - start.low; }
    }


    /// @notice Calcola il saldo medio contando sia il wallet sia la custodia.
    /// @dev Somma i due totali e poi divide per i secondi del periodo.
    /// @param wallet Totale di saldo per secondi nel wallet.
    /// @param custody Totale di saldo per secondi in custodia nello stesso periodo.
    /// @param duration Numero di secondi del periodo, maggiore di zero.
    /// @return Saldo medio in unità minime del token, arrotondato per difetto.
    function average(Integral memory wallet, Integral memory custody, uint48 duration) internal pure returns(uint) {

        (uint carry, uint low) = Math.add512(wallet.low, custody.low);
        uint high = wallet.high + custody.high + carry;
        uint max = type(uint).max;
        // Usa il risultato e il resto della divisione per gestire anche numeri oltre 256 bit.
        return high * (max / duration) + low / duration + (high * (max % duration + 1) + low % duration) / duration;
    }


    /// @notice Somma saldo per secondi dall'inizio dello storico fino all'ora richiesta.
    /// @dev Parte dall'ultimo saldo salvato entro quell'ora. Prima del primo saldo salvato il totale è zero.
    /// @param self Storico del saldo.
    /// @param timestamp Ora fino a cui fare il calcolo.
    /// @return Totale fino all'ora richiesta.
    function cumulativeAt(Trace storage self, uint timestamp) private view returns(Integral memory) {

        uint low;
        uint high = self.checkpoints.length;

        while (low < high) {

            uint middle = Math.average(low, high);
            
            if (self.checkpoints[middle].timestamp > timestamp) high = middle;
            else low = middle + 1;
        }

        if (low == 0) return Integral(0, 0);
        return extend(self.checkpoints[low - 1], timestamp);
    }


    /// @notice Aggiunge al totale salvato il saldo moltiplicato per i secondi trascorsi.
    /// @param point Saldo e totale salvati da cui partire.
    /// @param timestamp Ora di arrivo, uguale o successiva a quella del saldo salvato.
    /// @return Totale fino all'ora di arrivo.
    function extend(Checkpoint storage point, uint timestamp) private view returns(Integral memory) {

        (uint high, uint low) = Math.mul512(point.balance, timestamp - point.timestamp);
        (uint carry, uint sum) = Math.add512(point.low, low);
        return Integral(uint(point.high) + high + carry, sum);
    }
}
