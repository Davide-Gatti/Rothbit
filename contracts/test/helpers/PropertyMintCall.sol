// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

/// @dev Solo test negativi: tenta il vecchio selettore, assente dalla nuova Property.
interface IPropertyMintCall {
    function mint(address to, uint amount) external;
}
