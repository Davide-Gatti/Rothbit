// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Script, console2} from "forge-std/Script.sol";
import {LiquidityPool} from "../src/liquidityPool.sol";
import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ProxyAdmin} from "@openzeppelin/contracts/proxy/transparent/ProxyAdmin.sol";


contract DeployLiquidityPool is Script {

    function run() external returns(LiquidityPool pool) {

        address usdt = vm.envAddress("USDT_ADDRESS");
        address tag = vm.envAddress("TAG_ADDRESS");
        address owner = vm.envAddress("POOL_OWNER");
        require(owner != address(0), "Owner must not be zero");

        string memory tagCode = vm.envString("TAG_CODE");

        vm.startBroadcast();

        LiquidityPool implementation = new LiquidityPool();
        TransparentUpgradeableProxy proxy = new TransparentUpgradeableProxy(
            address(implementation),
            owner,
            abi.encodeCall(LiquidityPool.initialize, (usdt, tag, owner, tagCode))
        );

        vm.stopBroadcast();

        pool = LiquidityPool(address(proxy));
        address admin = address(uint160(uint(vm.load(address(proxy),
            bytes32(uint(keccak256("eip1967.proxy.admin")) - 1)
        ))));

        require(pool.owner() == owner && ProxyAdmin(admin).owner() == owner, "Unexpected owner");
        require(pool.USDT() == usdt && pool.TAG() == tag, "Unexpected tokens");

        console2.log("LiquidityPool implementation", address(implementation));
        console2.log("LiquidityPool proxy", address(proxy));
        console2.log("ProxyAdmin", admin);
        require(keccak256(bytes(pool.poolTAG())) == keccak256(bytes(tagCode)), "Unexpected category");
        console2.log("Owner", owner);
        console2.log("Category", tagCode);
    }
}
