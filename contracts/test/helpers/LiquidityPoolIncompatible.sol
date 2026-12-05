// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {OwnableUpgradeable} from "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";


/// @dev Fixture negativa per il validatore: USDT cambia tipo e distrugge il layout V1.
contract LiquidityPoolIncompatible is OwnableUpgradeable {

    uint public USDT;
    address public TAG;
    uint public reserveUSDT;
    uint public reserveTAG;
    mapping(address => uint) public liquidity;
    mapping(address => bool) public allowedProperties;
    mapping(address => uint) public depositedProperties;
    uint public totalLiquidity;
    string public poolTAG;

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() { _disableInitializers(); }

    function initialize(address owner) external initializer { __Ownable_init(owner); }
}
