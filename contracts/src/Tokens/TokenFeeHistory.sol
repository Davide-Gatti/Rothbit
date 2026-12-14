// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Checkpoints} from "@openzeppelin/contracts/utils/structs/Checkpoints.sol";


interface ITokenFeeHistory {

    struct Terms {

        uint balance;
        uint value;
        uint supply;
        uint until;
    }

    function feeTermsAt(address wallet, uint timestamp) external view returns(Terms memory);
}


abstract contract TokenFeeHistory is ERC20, ITokenFeeHistory {


    using Checkpoints for Checkpoints.Trace256;

    mapping(address => Checkpoints.Trace256) private balances;
    Checkpoints.Trace256 private values;
    Checkpoints.Trace256 private supplies;





    /// @notice Condizioni da applicare da timestamp incluso fino alla prima variazione esclusa.
    function feeTermsAt(address wallet, uint timestamp) external view returns(Terms memory terms) {

        require(timestamp <= block.timestamp, "Future fee terms");
        (terms.balance, terms.until) = readAt(balances[wallet], timestamp, type(uint).max);
        (terms.value, terms.until) = readAt(values, timestamp, terms.until);
        (terms.supply, terms.until) = readAt(supplies, timestamp, terms.until);
    }



    function readAt(Checkpoints.Trace256 storage history, uint timestamp, uint until) private view returns(uint value, uint end) {

        uint low;
        uint high = history.length();
        while (low < high) {

            uint middle = low + (high - low) / 2;
            if (history._checkpoints[middle]._key > timestamp) high = middle;
            else low = middle + 1;
        }

        if (low != 0) value = history._checkpoints[low - 1]._value;
        end = until;
        if (low < history.length() && history._checkpoints[low]._key < end) end = history._checkpoints[low]._key;
    }



    /// @notice Salva il valore totale dei token e l'ora a cui è stato aggiornato.
    /// @param value Valore totale in dollari, con 6 decimali.
    function recordFeeValue(uint value) internal {

        values.push(block.timestamp, value);
    }




    /// @notice Aggiorna i saldi e salva quelli che sono cambiati.
    /// @dev Quando crea o brucia token, salva anche la nuova quantità in circolazione.
    /// @param from Indirizzo di origine, zero in caso di emissione.
    /// @param to Indirizzo di destinazione, zero in caso di bruciatura.
    /// @param amount Importo in unità minime del token.
    function _update(address from, address to, uint amount) internal virtual override {

        super._update(from, to, amount);
        if (amount == 0 || from == to) return;

        if (from != address(0)) balances[from].push(block.timestamp, balanceOf(from));
        if (to != address(0)) balances[to].push(block.timestamp, balanceOf(to));
        if (from == address(0) || to == address(0)) supplies.push(block.timestamp, totalSupply());
    }
}
