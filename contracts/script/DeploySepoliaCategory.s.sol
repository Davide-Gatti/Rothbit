// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ProxyAdmin} from "@openzeppelin/contracts/proxy/transparent/ProxyAdmin.sol";
import {TAG} from "../src/Tokens/TAG.sol";
import {LiquidityPool} from "../src/liquidityPool.sol";


contract DeploySepoliaCategory is Script {

    function run() external returns(TAG tag, LiquidityPool pool) {

        require(block.chainid == 11155111, "Sepolia required");
        address usdt = vm.envAddress("SEPOLIA_DEPLOY_USDT");
        address owner = vm.envAddress("SEPOLIA_DEPLOY_OWNER");
        string memory tagCode = vm.envString("SEPOLIA_DEPLOY_CATEGORY");
        require(owner != address(0), "Owner must not be zero");
        require(bytes(tagCode).length > 0, "TAG code must not be empty");
        require(usdt.code.length > 0, "USDT must be contract");
        require(IERC20Metadata(usdt).decimals() == 6, "USDT decimals must be six");

        vm.startBroadcast(owner);

        tag = new TAG(owner, tagCode);
        LiquidityPool implementation = new LiquidityPool();
        TransparentUpgradeableProxy proxy = new TransparentUpgradeableProxy(
            address(implementation),
            owner,
            abi.encodeCall(LiquidityPool.initialize, (usdt, address(tag), owner, tagCode))
        );
        pool = LiquidityPool(address(proxy));
        tag.setPool(address(pool));

        vm.stopBroadcast();

        address admin = address(uint160(uint(vm.load(address(proxy),
            bytes32(uint(keccak256("eip1967.proxy.admin")) - 1)
        ))));
        require(tag.owner() == owner && pool.owner() == owner, "Unexpected owner");
        require(ProxyAdmin(admin).owner() == owner, "Unexpected admin owner");
        require(tag.pool() == address(pool) && pool.TAG() == address(tag), "Unexpected token link");
        require(pool.USDT() == usdt, "Unexpected USDT");
        require(keccak256(bytes(pool.poolTAG())) == keccak256(bytes(tagCode)), "Unexpected category");
        require(tag.totalSupply() == 0 && tag.getValue() == 0, "Unexpected TAG issuance");
        require(pool.totalLiquidity() == 0, "Unexpected liquidity");

        console2.log("TAG", address(tag));
        console2.log("LiquidityPool implementation", address(implementation));
        console2.log("LiquidityPool proxy", address(pool));
        console2.log("ProxyAdmin", admin);
        console2.log("Owner", owner);
        console2.log("Category", tagCode);
    }
}
