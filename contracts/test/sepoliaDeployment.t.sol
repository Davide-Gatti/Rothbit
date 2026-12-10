// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {DeploySepoliaCategory} from "../script/DeploySepoliaCategory.s.sol";
import {TAG} from "../src/Tokens/TAG.sol";
import {ConversionPool} from "../src/ConversionPool.sol";
import {poolAdmin} from "./helpers/PoolProxy.sol";


contract SepoliaDeploymentTest is Test {

    address internal owner = address(0xA11CE);
    DeploySepoliaCategory internal deployment;

    function setUp() public {

        vm.chainId(11155111);
        vm.setEnv("SEPOLIA_DEPLOY_OWNER", vm.toString(owner));
        vm.setEnv("SEPOLIA_DEPLOY_CATEGORY", "ITA03A");
        deployment = new DeploySepoliaCategory();
    }

    function test_deploysEmptyCategoryWithPermanentLink() public {

        (TAG tag, ConversionPool pool) = deployment.run();
        assertEq(tag.owner(), owner);
        assertEq(pool.owner(), owner);
        assertEq(poolAdmin(address(pool)).owner(), owner);
        assertEq(tag.getTAG(), "ITA03A");
        assertEq(pool.poolTAG(), "ITA03A");
        assertEq(tag.pool(), address(pool));
        assertEq(pool.TAG(), address(tag));
        assertEq(tag.totalSupply(), 0);
        assertEq(tag.getValue(), 0);
        vm.prank(owner);
        vm.expectRevert("Pool already set");
        tag.setPool(address(pool));
    }

    function test_rejectsMainnet() public {

        vm.chainId(1);
        vm.expectRevert("Sepolia required");
        deployment.run();
    }

    function test_preservesCategoryCase() public {

        vm.setEnv("SEPOLIA_DEPLOY_CATEGORY", "ita03a");
        (TAG tag, ConversionPool pool) = deployment.run();
        assertEq(tag.getTAG(), "ita03a");
        assertEq(pool.poolTAG(), "ita03a");
    }
}
