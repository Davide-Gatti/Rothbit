// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {DeployLiquidityPool} from "../verification/legacy/DeployLiquidityPool.s.sol";
import {LiquidityPool} from "../verification/legacy/liquidityPool.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG} from "../src/Tokens/TAG.sol";
import {poolAdmin} from "./helpers/PoolProxy.sol";


contract LiquidityDeploymentTest is Test {

    /// @notice Esegue lo script locale e collega i token al proxy restituito.
    function test_deploymentScriptAndTokenLinks() public {
        Property quote = new Property("Quote", "Q", "ITA03A", address(this), address(this), 1e12);
        Property property = new Property("Property", "P", "ITA03A", address(this), address(this), 1e12);
        TAG tag = new TAG(address(this), "ITA03A");
        vm.setEnv("USDT_ADDRESS", vm.toString(address(quote)));
        vm.setEnv("TAG_ADDRESS", vm.toString(address(tag)));
        vm.setEnv("POOL_OWNER", vm.toString(address(this)));

        vm.setEnv("TAG_CODE", "ITA03A");

        LiquidityPool pool = new DeployLiquidityPool().run();
        assertEq(pool.owner(), address(this));
        assertEq(poolAdmin(address(pool)).owner(), address(this));
        assertEq(pool.USDT(), address(quote));
        assertEq(pool.TAG(), address(tag));
        tag.setPool(address(pool));
        pool.addAllowedProperty(address(property));
        property.setPool(address(pool));
        property.approve(address(pool), 1e6);
        pool.propertyToTAG(address(property), 1e6);
        assertGt(tag.balanceOf(address(this)), 0);
        assertEq(tag.pool(), address(pool));
        assertEq(property.pool(), address(pool));
    }
}
