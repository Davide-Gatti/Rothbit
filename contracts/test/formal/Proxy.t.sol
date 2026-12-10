// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {deployPool, poolAdmin} from "../helpers/PoolProxy.sol";
import {Test} from "forge-std/Test.sol";
import {Property} from "../../src/Tokens/Property.sol";
import {TAG} from "../../src/Tokens/TAG.sol";
import {LiquidityPool} from "../../verification/legacy/liquidityPool.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {ITransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ProxyAdmin} from "@openzeppelin/contracts/proxy/transparent/ProxyAdmin.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @dev Verifica lo stato osservabile tramite il proxy realmente distribuito.
contract ProxyFormal is Test {
    Property internal quote;
    TAG internal tag;
    LiquidityPool internal logic;
    LiquidityPool internal pool;

    function setUp() public {
        vm.warp(1);
        quote = new Property("Quote", "Q", "ITA03A", address(this), address(this), 1);
        tag = new TAG(address(this), "ITA03A");
        logic = new LiquidityPool();
        pool = deployPool(logic, address(quote), address(tag), address(this));
    }

    function test_proxyInitializedAtomically() public view {
        assert(pool.owner() == address(this));
        assert(pool.USDT() == address(quote));
        assert(pool.TAG() == address(tag));
        assert(keccak256(bytes(pool.poolTAG())) == keccak256(bytes(tag.getTAG())));
        assert(pool.totalLiquidity() == 0);
        assert(logic.owner() == address(0));
        assert(logic.USDT() == address(0));
        assert(logic.TAG() == address(0));
    }

    function test_reinitializationRejected(address caller) public {
        vm.prank(caller);
        // ProxyAdmin itself is denied by the transparent proxy before the initializer runs.
        vm.expectRevert();
        pool.initialize(address(quote), address(tag), caller, "ITA03A");
        assert(pool.owner() == address(this));
        assert(pool.USDT() == address(quote) && pool.TAG() == address(tag));
    }

    function test_implementationInitializationRejected() public {
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        logic.initialize(address(quote), address(tag), address(this), "ITA03A");
        assert(logic.owner() == address(0));
        assert(logic.USDT() == address(0) && logic.TAG() == address(0));
    }

    function test_twoProxiesKeepIndependentWhitelist() public {
        LiquidityPool other = deployPool(logic, address(quote), address(tag), address(this));
        pool.addAllowedProperty(address(quote));
        assert(pool.allowedProperties(address(quote)));
        assert(!other.allowedProperties(address(quote)));
        other.addAllowedProperty(address(quote));
        assert(other.allowedProperties(address(quote)));
    }

    function test_nonOwnerCannotUpgrade(address caller) public {
        ProxyAdmin admin = poolAdmin(address(pool));
        vm.assume(caller != address(this));
        vm.prank(caller);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, caller));
        admin.upgradeAndCall(ITransparentUpgradeableProxy(address(pool)), address(logic), "");
        assert(pool.owner() == address(this));
        assert(pool.USDT() == address(quote) && pool.TAG() == address(tag));
        assert(pool.totalLiquidity() == 0);
    }
}
