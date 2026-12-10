// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Checkpoints} from "@openzeppelin/contracts/utils/structs/Checkpoints.sol";
import {BalanceHistory} from "./BalanceHistory.sol";


interface ITokenFeeHistory {

    function balanceIntegral(address wallet, uint from, uint to) external view returns(BalanceHistory.Integral memory);
    function feeTermsBefore(uint timestamp) external view returns(uint value, uint supply);
}


abstract contract TokenFeeHistory is ERC20, ITokenFeeHistory {


    using BalanceHistory for BalanceHistory.Trace;
    using Checkpoints for Checkpoints.Trace256;

    mapping(address => BalanceHistory.Trace) private balances;
    Checkpoints.Trace256 private values;
    Checkpoints.Trace256 private supplies;





    /// @notice Somma il saldo del wallet moltiplicato per i secondi in cui è rimasto uguale nel periodo.
    /// @param wallet Wallet di cui leggere il saldo.
    /// @param from Inizio del periodo.
    /// @param to Fine del periodo, tra `from` e l'ora corrente.
    /// @return Totale di saldo per secondi, diviso in due parti per contenere numeri grandi.
    function balanceIntegral(address wallet, uint from, uint to) external view returns(BalanceHistory.Integral memory) {

        require(from <= to && to <= block.timestamp, "Invalid balance interval");
        return balances[wallet].integral(from, to);
    }




    /// @notice Legge il valore totale e la quantità di token in circolazione prima dell'ora richiesta.
    /// @param timestamp Ora da cui risalire al dato precedente.
    /// @return value Ultimo valore totale salvato prima di quell'ora.
    /// @return supply Ultima quantità di token in circolazione salvata prima di quell'ora, in unità minime.
    /// @dev Restituisce zero per ogni dato per cui non ci sono ancora valori salvati.
    function feeTermsBefore(uint timestamp) external view returns(uint value, uint supply) {

        if (timestamp == 0) return (0, 0);
        return (values.upperLookupRecent(timestamp - 1), supplies.upperLookupRecent(timestamp - 1));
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

        if (from != address(0)) balances[from].record(balanceOf(from));
        if (to != address(0)) balances[to].record(balanceOf(to));
        if (from == address(0) || to == address(0)) supplies.push(block.timestamp, totalSupply());
    }
}
