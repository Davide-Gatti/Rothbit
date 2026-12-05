// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

// Include proxy e admin nel build TRON senza compilare gli script Foundry.
import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ProxyAdmin} from "@openzeppelin/contracts/proxy/transparent/ProxyAdmin.sol";
