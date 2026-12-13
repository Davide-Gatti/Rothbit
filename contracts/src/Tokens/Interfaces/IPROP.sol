// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

interface IPROP {
    function pool() external view returns(address);

    /// @notice Returns the total supply value in the USD scale used by the pool.
    function getValue() external view returns(uint256);

    function updateValue(uint _value) external;

    function getTAG() external view returns(string memory);

    
}
