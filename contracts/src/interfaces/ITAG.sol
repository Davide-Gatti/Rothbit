// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

interface ITAG {
    function getTAG() external view returns(string memory);

    /// @notice Returns the total supply value in the USD scale used by the pool.
    function getValue() external view returns (uint256);

    function updateValue(uint256 value) external;

    function mint(address to, uint256 amount) external;

    function burn(address from, uint256 amount) external;
}
