// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ConversionPool} from "../../src/ConversionPool.sol";
import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ProxyAdmin} from "@openzeppelin/contracts/proxy/transparent/ProxyAdmin.sol";
import {Vm} from "forge-std/Vm.sol";


function deployConversionPool(address tag, address owner, string memory category) returns(ConversionPool) {

    return deployConversionPool(new ConversionPool(), tag, owner, category);
}


function deployConversionPool(ConversionPool implementation, address tag, address owner, string memory category) returns(ConversionPool) {

    return ConversionPool(address(new TransparentUpgradeableProxy(
        address(implementation),
        owner,
        abi.encodeCall(ConversionPool.initialize, (tag, owner, category))
    )));
}


function poolAdmin(address pool) view returns(ProxyAdmin) {

    Vm vm = Vm(address(uint160(uint(keccak256("hevm cheat code")))));
    return ProxyAdmin(address(uint160(uint(vm.load(pool,
        bytes32(uint(keccak256("eip1967.proxy.admin")) - 1)
    )))));
}
