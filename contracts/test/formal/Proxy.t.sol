// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {deployConversionPool, poolAdmin} from "../helpers/PoolProxy.sol";
import {Test} from "forge-std/Test.sol";
import {Property} from "../../src/Tokens/Property.sol";
import {TAG} from "../../src/Tokens/TAG.sol";
import {ConversionPool} from "../../src/ConversionPool.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {ITransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ProxyAdmin} from "@openzeppelin/contracts/proxy/transparent/ProxyAdmin.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @dev Verifica lo stato osservabile tramite il proxy realmente distribuito.
contract ProxyFormal is Test {
    Property internal property;
    TAG internal tag;
    ConversionPool internal logic;
    ConversionPool internal pool;

    function setUp() public {
        vm.warp(1);
        property = new Property("Property", "PROP", "ITA03A", address(this), address(this), 1);
        tag = new TAG(address(this), "ITA03A");
        logic = new ConversionPool();
        pool = deployConversionPool(logic, address(tag), address(this), "ITA03A");
    }

    function test_proxyInitializedAtomically() public view {
        assert(pool.owner() == address(this));
        assert(pool.TAG() == address(tag));
        assert(keccak256(bytes(pool.poolTAG())) == keccak256(bytes(tag.getTAG())));
        assert(logic.owner() == address(0));
        assert(logic.TAG() == address(0));
    }

    function test_reinitializationRejected(address caller) public {
        vm.prank(caller);
        // ProxyAdmin itself is denied by the transparent proxy before the initializer runs.
        vm.expectRevert();
        pool.initialize(address(tag), caller, "ITA03A");
        assert(pool.owner() == address(this));
        assert(pool.TAG() == address(tag));
    }

    function test_implementationInitializationRejected() public {
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        logic.initialize(address(tag), address(this), "ITA03A");
        assert(logic.owner() == address(0));
    }

    function test_twoProxiesKeepIndependentWhitelist() public {
        ConversionPool other = deployConversionPool(logic, address(tag), address(this), "ITA03A");
        pool.addAllowedProperty(address(property));
        assert(pool.allowedProperties(address(property)));
        assert(!other.allowedProperties(address(property)));
        other.addAllowedProperty(address(property));
        assert(other.allowedProperties(address(property)));
    }

    function test_nonOwnerCannotUpgrade(address caller) public {
        ProxyAdmin admin = poolAdmin(address(pool));
        vm.assume(caller != address(this));
        vm.prank(caller);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, caller));
        admin.upgradeAndCall(ITransparentUpgradeableProxy(address(pool)), address(logic), "");
        assert(pool.owner() == address(this));
        assert(pool.TAG() == address(tag));
    }
}
