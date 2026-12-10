// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {LiquidityPool} from "../../verification/legacy/liquidityPool.sol";
import {ERC1967Utils} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Utils.sol";


/// @dev Solo fixture: il nuovo campo viene aggiunto dopo tutto lo storage V1.
/// @custom:oz-upgrades-from LiquidityPool
/// @custom:oz-upgrades-unsafe-allow missing-initializer
contract LiquidityPoolV2 is LiquidityPool {

    uint public upgradeMarker;


    /// @dev Eseguito atomicamente da ProxyAdmin durante upgradeAndCall.
    function initializeV2(uint marker) external reinitializer(2) {

        require(msg.sender == ERC1967Utils.getAdmin(), "Caller must be proxy admin");
        upgradeMarker = marker;
        require(marker > 0, "Marker must be > 0");
    }
}
