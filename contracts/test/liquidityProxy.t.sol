// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {IPropertyMintCall} from "./helpers/PropertyMintCall.sol";

import {RealTokens} from "./helpers/RealTokens.sol";
import {deployPool, poolAdmin} from "./helpers/PoolProxy.sol";
import {LiquidityPoolV2} from "./helpers/LiquidityPoolV2.sol";
import {LiquidityPool} from "../verification/legacy/liquidityPool.sol";
import {FakeSwapToken} from "./adversarial/liquidityPool.t.sol";
import {TransparentUpgradeableProxy, ITransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ProxyAdmin} from "@openzeppelin/contracts/proxy/transparent/ProxyAdmin.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {ERC1967Utils} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Utils.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";


contract LiquidityProxyTest is RealTokens {

    bytes32 constant IMPLEMENTATION_SLOT = bytes32(uint(keccak256("eip1967.proxy.implementation")) - 1);
    ProxyAdmin admin;
    LiquidityPoolV2 next;

    event Upgraded(address indexed implementation);


    function setUp() public {
        deployTokens();
        admin = poolAdmin(address(pool));
        next = new LiquidityPoolV2();
    }


    function upgrade(bytes memory data) internal {
        admin.upgradeAndCall(ITransparentUpgradeableProxy(address(pool)), address(next), data);
    }


    function implementation() internal view returns(address) {
        return address(uint160(uint(vm.load(address(pool), IMPLEMENTATION_SLOT))));
    }


    function test_atomicInitializationAndExplicitOwner() public {
        LiquidityPool target = deployPool(address(quote), address(tag), alice);
        assertEq(target.owner(), alice);
        assertEq(poolAdmin(address(target)).owner(), alice);
        assertEq(target.USDT(), address(quote));
        assertEq(target.TAG(), address(tag));
        assertEq(target.poolTAG(), tag.getTAG());
        assertEq(target.totalLiquidity(), 0);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        target.addAllowedProperty(address(quote));
        vm.prank(alice);
        target.addAllowedProperty(address(quote));
        assertTrue(target.allowedProperties(address(quote)));
    }


    function test_zeroOwnerRejectsDeployment() public {
        LiquidityPool logic = new LiquidityPool();
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableInvalidOwner.selector, address(0)));
        deployPool(logic, address(quote), address(tag), address(0));
    }


    function test_emptyInitializationRejected() public {
        address logic = implementation();
        vm.expectRevert(ERC1967Proxy.ERC1967ProxyUninitialized.selector);
        new TransparentUpgradeableProxy(logic, address(this), "");
    }


    function test_initializersLockedBeforeAndAfterUpgrade() public {
        address[2] memory implementations = [implementation(), address(next)];
        for (uint i; i < implementations.length; i++) {
            vm.expectRevert(Initializable.InvalidInitialization.selector);
            LiquidityPool(implementations[i]).initialize(address(quote), address(tag), alice, "ITA03A");
            assertEq(LiquidityPool(implementations[i]).owner(), address(0));
        }
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        next.initializeV2(1);

        for (uint i; i < 2; i++) {
            vm.prank(alice);
            vm.expectRevert(Initializable.InvalidInitialization.selector);
            pool.initialize(address(quote), address(tag), alice, "ITA03A");
            vm.expectRevert(Initializable.InvalidInitialization.selector);
            pool.initialize(address(quote), address(tag), address(this), "ITA03A");
            if (i == 0) upgrade(abi.encodeCall(LiquidityPoolV2.initializeV2, (1)));
        }
        assertEq(pool.owner(), address(this));
    }


    function testFuzz_unauthorizedUpgrade(address caller) public {
        vm.assume(caller != address(this) && caller != address(admin));
        address previous = implementation();
        vm.prank(caller);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, caller));
        admin.upgradeAndCall(ITransparentUpgradeableProxy(address(pool)), address(next), "");
        vm.prank(caller);
        vm.expectRevert();
        ITransparentUpgradeableProxy(address(pool)).upgradeToAndCall(address(next), "");
        assertEq(implementation(), previous);
    }


    function test_transparentAdminCannotUsePoolAndOwnerCannotUpgradeDirectly() public {
        vm.prank(address(admin));
        vm.expectRevert(TransparentUpgradeableProxy.ProxyDeniedAdminAccess.selector);
        pool.getReserves();
        vm.prank(address(admin));
        vm.expectRevert(TransparentUpgradeableProxy.ProxyDeniedAdminAccess.selector);
        pool.addAllowedProperty(address(quote));
        vm.expectRevert();
        ITransparentUpgradeableProxy(address(pool)).upgradeToAndCall(address(next), "");
        pool.addAllowedProperty(address(quote));
        assertTrue(pool.allowedProperties(address(quote)));
    }


    function test_ownershipTransfersAreIndependent() public {
        pool.transferOwnership(alice);
        assertEq(admin.owner(), address(this));
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        pool.addAllowedProperty(address(quote));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        admin.upgradeAndCall(ITransparentUpgradeableProxy(address(pool)), address(next), "");

        admin.transferOwnership(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        upgrade("");
        vm.prank(alice);
        upgrade("");
        vm.prank(alice);
        pool.addAllowedProperty(address(quote));
        assertEq(implementation(), address(next));
        assertEq(pool.owner(), alice);
        assertEq(admin.owner(), alice);
    }


    function test_renouncingPoolOwnershipDoesNotRenounceUpgradeAuthority() public {
        pool.renounceOwnership();
        upgrade("");
        assertEq(pool.owner(), address(0));
        assertEq(admin.owner(), address(this));
        assertEq(implementation(), address(next));
    }


    function testFuzz_upgradePreservesLiveState(uint amount) public {
        amount = bound(amount, 10000, 1e9);
        initialize();
        vm.startPrank(bob);
        pool.addLiquidity(amount, amount, 1);
        pool.propertyToTAG(address(property), amount);
        pool.swap(amount, true, 1);
        pool.TAGtoProperty(address(property), amount / 2, 1);
        vm.stopPrank();
        // Donazioni e allowance devono restare legate allo stesso indirizzo.
        quote.transfer(address(pool), 13);
        tag.transfer(address(pool), 17);
        string memory previousCategory = pool.poolTAG();
        bytes32 beforeAlice = snapshot(alice);
        bytes32 beforeBob = snapshot(bob);
        uint backingDeposit = pool.depositedProperties(address(backing));
        address previousOwner = pool.owner();

        vm.expectEmit(true, false, false, true, address(pool));
        emit Upgraded(address(next));
        upgrade(abi.encodeCall(LiquidityPoolV2.initializeV2, (42)));

        assertEq(implementation(), address(next));
        assertEq(snapshot(alice), beforeAlice);
        assertEq(pool.poolTAG(), previousCategory);
        assertEq(snapshot(bob), beforeBob);
        assertEq(pool.owner(), previousOwner);
        assertEq(pool.USDT(), address(quote));
        assertEq(pool.TAG(), address(tag));
        assertEq(address(poolAdmin(address(pool))), address(admin));
        assertTrue(pool.allowedProperties(address(property)));
        assertTrue(pool.allowedProperties(address(backing)));
        assertEq(pool.depositedProperties(address(backing)), backingDeposit);
        assertEq(tag.pool(), address(pool));
        assertEq(property.pool(), address(pool));
        assertEq(backing.pool(), address(pool));
        assertEq(LiquidityPoolV2(address(pool)).upgradeMarker(), 42);
        assertEq(next.upgradeMarker(), 0);

        vm.startPrank(bob);
        pool.swap(amount, false, 1);
        pool.propertyToTAG(address(property), amount);
        pool.TAGtoProperty(address(property), amount / 2, 1);
        pool.removeLiquidity(pool.liquidity(bob), 1, 1);
        vm.stopPrank();
        vm.warp(block.timestamp + 365 days);
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(alice, 1e6);
        pool.updatePropertyValue(address(property), INITIAL_SUPPLY * 2);
        assertGe(quote.balanceOf(address(pool)), pool.reserveUSDT());
        assertGe(tag.balanceOf(address(pool)), pool.reserveTAG());
    }


    function test_failedUpgradeRollsBackImplementationAndMigration() public {
        initialize();
        bytes32 state = snapshot(alice);
        address previous = implementation();
        vm.expectRevert("Marker must be > 0");
        upgrade(abi.encodeCall(LiquidityPoolV2.initializeV2, (0)));
        assertEq(implementation(), previous);
        assertEq(snapshot(alice), state);
        // Il reinitializer fallito non deve consumare la versione 2.
        upgrade(abi.encodeCall(LiquidityPoolV2.initializeV2, (7)));
        assertEq(LiquidityPoolV2(address(pool)).upgradeMarker(), 7);
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        upgrade(abi.encodeCall(LiquidityPoolV2.initializeV2, (8)));
        assertEq(LiquidityPoolV2(address(pool)).upgradeMarker(), 7);
    }


    function test_migrationCannotBeTakenOver() public {
        upgrade("");
        vm.prank(alice);
        vm.expectRevert("Caller must be proxy admin");
        LiquidityPoolV2(address(pool)).initializeV2(99);
        vm.expectRevert("Caller must be proxy admin");
        LiquidityPoolV2(address(pool)).initializeV2(99);
        upgrade(abi.encodeCall(LiquidityPoolV2.initializeV2, (5)));
        assertEq(LiquidityPoolV2(address(pool)).upgradeMarker(), 5);
    }


    function testFuzz_noCodeImplementationRejected(address candidate) public {
        vm.assume(candidate.code.length == 0);
        address previous = implementation();
        vm.expectRevert(abi.encodeWithSelector(ERC1967Utils.ERC1967InvalidImplementation.selector, candidate));
        admin.upgradeAndCall(ITransparentUpgradeableProxy(address(pool)), candidate, "");
        assertEq(implementation(), previous);
    }


    function test_valueWithoutMigrationRejected() public {
        address previous = implementation();
        vm.deal(address(this), 1);
        vm.expectRevert(ERC1967Utils.ERC1967NonPayable.selector);
        admin.upgradeAndCall{value: 1}(ITransparentUpgradeableProxy(address(pool)), address(next), "");
        assertEq(implementation(), previous);
        assertEq(address(pool).balance, 0);
    }


    function test_twoProxiesDoNotShareStateOrAuthority() public {
        LiquidityPool logic = LiquidityPool(implementation());
        LiquidityPool other = deployPool(logic, address(tag), address(quote), alice);
        initialize();
        assertEq(other.totalLiquidity(), 0);
        assertEq(other.owner(), alice);
        assertEq(other.TAG(), address(quote));
        assertEq(other.USDT(), address(tag));
        assertFalse(other.allowedProperties(address(property)));
        assertNotEq(address(poolAdmin(address(other))), address(admin));
        vm.prank(alice);
        vm.expectRevert("Property pool mismatch");
        other.addAllowedProperty(address(property));
        assertFalse(pool.allowedProperties(address(quote)));
        upgrade(abi.encodeCall(LiquidityPoolV2.initializeV2, (1)));
        assertEq(address(uint160(uint(vm.load(address(other), IMPLEMENTATION_SLOT)))), address(logic));
        assertEq(logic.totalLiquidity(), 0);
        assertEq(logic.USDT(), address(0));
    }


    /// @notice Lo stato iniziale zero del guard nel proxy protegge già la prima chiamata.
    function test_reentrancyOnFirstCallAndAfterUpgrade() public {
        FakeSwapToken a = new FakeSwapToken();
        FakeSwapToken b = new FakeSwapToken();
        LiquidityPool target = deployPool(address(a), address(b), address(this));
        a.mint(address(this), 1e9);
        b.mint(address(this), 1e9);
        a.approve(address(target), type(uint).max);
        b.approve(address(target), type(uint).max);

        for (uint i; i < 2; i++) {
            a.setCallback(address(target), abi.encodeCall(LiquidityPool.addLiquidity, (10000, 10000, 1)));
            vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
            target.addLiquidity(10000, 10000, 1);
            assertEq(a.balanceOf(address(target)), i == 0 ? 0 : 10000);
            assertEq(target.totalLiquidity(), i == 0 ? 0 : 10000);
            a.setCallback(address(0), "");
            target.addLiquidity(10000, 10000, 1);
            if (i == 0) poolAdmin(address(target)).upgradeAndCall(
                ITransparentUpgradeableProxy(address(target)), address(next), ""
            );
        }
    }
}
