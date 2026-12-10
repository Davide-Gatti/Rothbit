// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {LiquidityPool} from "../../verification/legacy/liquidityPool.sol";
import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ProxyAdmin} from "@openzeppelin/contracts/proxy/transparent/ProxyAdmin.sol";
import {Vm} from "forge-std/Vm.sol";


/// @dev Stessa inizializzazione atomica dello script di distribuzione.
function deployPool(address usdt, address tag, address owner) returns(LiquidityPool) {

    return deployPool(new LiquidityPool(), usdt, tag, owner);
}


function deployPool(LiquidityPool implementation, address usdt, address tag, address owner) returns(LiquidityPool) {

    return deployPool(implementation, usdt, tag, owner, "ITA03A");
}


function deployPool(LiquidityPool implementation, address usdt, address tag, address owner, string memory tagCode) returns(LiquidityPool) {

    return LiquidityPool(address(new TransparentUpgradeableProxy(
        address(implementation),
        owner,
        abi.encodeCall(LiquidityPool.initialize, (usdt, tag, owner, tagCode))
    )));
}


function poolAdmin(address pool) view returns(ProxyAdmin) {

    Vm vm = Vm(address(uint160(uint(keccak256("hevm cheat code")))));
    return ProxyAdmin(address(uint160(uint(vm.load(pool,
        bytes32(uint(keccak256("eip1967.proxy.admin")) - 1)
    )))));
}
