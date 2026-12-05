// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {DeploySepoliaCategory} from "../script/DeploySepoliaCategory.s.sol";
import {TAG} from "../src/Tokens/TAG.sol";
import {LiquidityPool} from "../src/liquidityPool.sol";
import {poolAdmin} from "./helpers/PoolProxy.sol";


contract DeploymentQuote is ERC20 {

    constructor() ERC20("Test quote", "TEST") {}

    function decimals() public pure override returns(uint8) {
        return 6;
    }
}


contract WrongDeploymentQuote is ERC20 {

    constructor() ERC20("Wrong quote", "WRONG") {}
}


contract SepoliaDeploymentTest is Test {

    address internal owner = address(0xA11CE);
    DeploySepoliaCategory internal deployment;

    function setUp() public {

        vm.chainId(11155111);
        vm.setEnv("SEPOLIA_DEPLOY_USDT", vm.toString(address(new DeploymentQuote())));
        vm.setEnv("SEPOLIA_DEPLOY_OWNER", vm.toString(owner));
        vm.setEnv("SEPOLIA_DEPLOY_CATEGORY", "ITA03A");
        deployment = new DeploySepoliaCategory();
    }

    function test_deploysEmptyCategoryWithPermanentLink() public {

        (TAG tag, LiquidityPool pool) = deployment.run();
        assertEq(tag.owner(), owner);
        assertEq(pool.owner(), owner);
        assertEq(poolAdmin(address(pool)).owner(), owner);
        assertEq(tag.getTAG(), "ITA03A");
        assertEq(pool.poolTAG(), "ITA03A");
        assertEq(tag.pool(), address(pool));
        assertEq(pool.TAG(), address(tag));
        assertEq(tag.totalSupply(), 0);
        assertEq(tag.getValue(), 0);
        assertEq(pool.totalLiquidity(), 0);
        assertEq(pool.reserveTAG(), 0);
        assertEq(pool.reserveUSDT(), 0);
        vm.prank(owner);
        vm.expectRevert("Pool already set");
        tag.setPool(address(pool));
    }

    function test_rejectsMainnet() public {

        vm.chainId(1);
        vm.expectRevert("Sepolia required");
        deployment.run();
    }

    function test_rejectsWrongDecimals() public {

        address quote = vm.envAddress("SEPOLIA_DEPLOY_USDT");
        vm.setEnv("SEPOLIA_DEPLOY_USDT", vm.toString(address(new WrongDeploymentQuote())));
        vm.expectRevert("USDT decimals must be six");
        deployment.run();
        vm.setEnv("SEPOLIA_DEPLOY_USDT", vm.toString(quote));
    }

    function test_preservesCategoryCase() public {

        vm.setEnv("SEPOLIA_DEPLOY_CATEGORY", "ita03a");
        (TAG tag, LiquidityPool pool) = deployment.run();
        assertEq(tag.getTAG(), "ita03a");
        assertEq(pool.poolTAG(), "ita03a");
    }
}
