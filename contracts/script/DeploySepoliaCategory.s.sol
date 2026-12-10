// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Script, console2} from "forge-std/Script.sol";
import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ProxyAdmin} from "@openzeppelin/contracts/proxy/transparent/ProxyAdmin.sol";
import {TAG} from "../src/Tokens/TAG.sol";
import {ConversionPool} from "../src/ConversionPool.sol";


contract DeploySepoliaCategory is Script {

    function run() external returns(TAG tag, ConversionPool pool) {

        require(block.chainid == 11155111, "Sepolia required");
        address owner = vm.envAddress("SEPOLIA_DEPLOY_OWNER");
        string memory tagCode = vm.envString("SEPOLIA_DEPLOY_CATEGORY");
        require(owner != address(0), "Owner must not be zero");
        require(bytes(tagCode).length > 0, "TAG code must not be empty");

        vm.startBroadcast(owner);

        tag = new TAG(owner, tagCode);
        ConversionPool implementation = new ConversionPool();
        TransparentUpgradeableProxy proxy = new TransparentUpgradeableProxy(
            address(implementation),
            owner,
            abi.encodeCall(ConversionPool.initialize, (address(tag), owner, tagCode))
        );
        pool = ConversionPool(address(proxy));
        tag.setPool(address(pool));

        vm.stopBroadcast();

        address admin = address(uint160(uint(vm.load(address(proxy),
            bytes32(uint(keccak256("eip1967.proxy.admin")) - 1)
        ))));
        require(tag.owner() == owner && pool.owner() == owner, "Unexpected owner");
        require(ProxyAdmin(admin).owner() == owner, "Unexpected admin owner");
        require(tag.pool() == address(pool) && pool.TAG() == address(tag), "Unexpected token link");
        require(keccak256(bytes(pool.poolTAG())) == keccak256(bytes(tagCode)), "Unexpected category");
        require(tag.totalSupply() == 0 && tag.getValue() == 0, "Unexpected TAG issuance");

        console2.log("TAG", address(tag));
        console2.log("ConversionPool implementation", address(implementation));
        console2.log("ConversionPool proxy", address(pool));
        console2.log("ProxyAdmin", admin);
        console2.log("Owner", owner);
        console2.log("Category", tagCode);
    }
}
