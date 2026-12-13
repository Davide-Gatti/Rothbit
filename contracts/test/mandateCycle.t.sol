// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {AbstractDAO} from "../src/DAO/AbstractDAO.sol";
import {PropertyDAO} from "../src/DAO/PropertyDAO.sol";
import {PropertyFees} from "../src/PropertyFees.sol";
import {ConversionPool} from "../src/ConversionPool.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG} from "../src/Tokens/TAG.sol";
import {deployConversionPool} from "./helpers/PoolProxy.sol";
import {FeesUSDT} from "./propertyFees.t.sol";


contract MandateCycleTest is Test {

    Property property;
    TAG tag;
    ConversionPool pool;
    PropertyFees fees;
    PropertyDAO dao;
    FeesUSDT usd;

    address alice;
    address bob;
    uint constant UNIT = 1e6;
    uint constant BASE = 5_250_000 * UNIT;
    uint constant EXTRA = 1_000_000 * UNIT;
    bytes32 constant DEED = keccak256("Atto");


    function setUp() public {

        vm.warp(1709164800); // 29 febbraio 2024 UTC
        alice = vm.addr(101);
        bob = vm.addr(102);
        tag = new TAG(address(this), "ITA03A");
        pool = deployConversionPool(address(tag), address(this), "ITA03A");
        tag.setPool(address(pool));
        property = new Property("Property", "TEST", "ITA03A", address(this), alice, 21_000_000 * UNIT);
        pool.addAllowedProperty(address(property));
        property.setPool(address(pool));
        usd = new FeesUSDT();
        fees = PropertyFees(address(new TransparentUpgradeableProxy(
            address(new PropertyFees()), address(this),
            abi.encodeCall(PropertyFees.initialize, (address(property), address(usd), address(this), EXTRA, address(this)))
        )));
        dao = PropertyDAO(address(new TransparentUpgradeableProxy(
            address(new PropertyDAO()), address(this),
            abi.encodeCall(PropertyDAO.initialize, (address(property), DEED, "Atto", address(fees), address(this)))
        )));
        fees.setDAO(address(dao));
        property.setCustody(address(fees));
        dao.registerInitialDesignation(alice);
        usd.mint(alice, 200_000_000 * UNIT);
        vm.startPrank(alice);
        usd.approve(address(fees), type(uint).max);
        property.approve(address(fees), type(uint).max);
        property.approve(address(pool), type(uint).max);
        pool.propertyToTAG(address(property), EXTRA, 1);
        tag.approve(address(fees), UNIT);
        fees.depositTAG(UNIT);
        fees.deposit(BASE + EXTRA + UNIT);
        dao.acceptInitialMandate(1, DEED, direct(alice));
        vm.stopPrank();

        bytes4[] memory actions = new bytes4[](1);
        actions[0] = this.advance.selector;
        targetSelector(FuzzSelector(address(this), actions));
        targetContract(address(this));
    }


    function direct(address wallet) private pure returns(AbstractDAO.Authorization memory) {
        return AbstractDAO.Authorization(wallet, 0, "");
    }


    function acceptance(address from, address to, uint key) private view returns(AbstractDAO.Authorization memory) {

        bytes32 data = keccak256(abi.encode(from, to, DEED, type(uint).max));
        uint deadline = block.timestamp + 1 days;
        bytes32 payload = keccak256(abi.encode(
            dao.AUTHORIZATION_TYPEHASH(), to, AbstractDAO.Action.AcceptTransfer,
            dao.mandateCount(), data, dao.nonces(to), deadline
        ));
        bytes32 digest = keccak256(abi.encodePacked(hex"1901", dao.domainSeparator(), payload));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return AbstractDAO.Authorization(to, deadline, abi.encodePacked(r, s, v));
    }


    function test_transferTwiceAndRejectStaleAcceptance() public {

        assertEq(dao.mandateExpiration(), 2182464000); // 28 febbraio 2039 UTC
        vm.warp(vm.getBlockTimestamp() + 1 days);
        vm.prank(alice);
        dao.setSuccessor(bob, direct(alice));
        AbstractDAO.Authorization memory signed = acceptance(alice, bob, 102);

        vm.expectRevert("Invalid authorization");
        vm.prank(alice);
        dao.transferMandate(0, DEED, direct(alice), signed);
        assertEq(fees.depositedBalance(bob), 0);
        vm.prank(alice);
        dao.transferMandate(type(uint).max, DEED, direct(alice), signed);
        assertEq(dao.activeMandate(), 2);
        assertEq(dao.successor(), address(0));
        assertEq(fees.depositedBalance(bob), BASE + EXTRA);
        assertEq(fees.depositedBalance(alice), UNIT);
        assertEq(fees.position(alice).depositedTAG, UNIT);
        assertEq(fees.position(alice).debtUSDT, 0);
        assertGt(usd.balanceOf(address(this)), 0);

        AbstractDAO.Authorization memory back = acceptance(bob, alice, 101);
        vm.prank(bob);
        dao.transferMandate(type(uint).max, DEED, direct(bob), back);
        vm.expectRevert("Invalid authorization");
        vm.prank(alice);
        dao.transferMandate(type(uint).max, DEED, direct(alice), signed);
        assertEq(dao.activeMandate(), 3);
        assertEq(fees.depositedBalance(alice), BASE + EXTRA + UNIT);
    }


    function test_burnRevaluesAndAllowsRedemption() public {

        vm.warp(dao.mandateExpiration());
        dao.syncDAO();
        assertEq(tag.totalSupply(), EXTRA);
        assertEq(tag.getValue(), EXTRA * property.getValue() / property.totalSupply());
        vm.startPrank(alice);
        pool.propertyToTAG(address(property), EXTRA, 1);
        uint amount = tag.balanceOf(alice);
        pool.TAGtoProperty(address(property), amount, 1);
        vm.stopPrank();
        assertEq(tag.totalSupply(), UNIT);
        assertEq(tag.getValue(), pool.depositedProperties(address(property)) * property.getValue() / property.totalSupply());
    }


    function advance(uint32 elapsed, uint8 action) external {

        if (dao.activeMandate() == 0) return;
        vm.warp(vm.getBlockTimestamp() + elapsed % (1000 days));
        if (dao.activeMandate() == 0) {
            dao.syncDAO();
            return;
        }
        vm.startPrank(alice);
        if (action % 4 == 0) dao.renewMandate(type(uint).max, direct(alice));
        if (action % 4 == 1) dao.setSuccessor(bob, direct(alice));
        if (action % 4 == 2) dao.removeSuccessor(direct(alice));
        vm.stopPrank();
    }


    function invariant_custodyAndSupply() public view {

        assertEq(property.balanceOf(address(fees)), fees.depositedBalance(alice) + fees.depositedBalance(bob));
        assertEq(tag.balanceOf(address(fees)), fees.position(alice).depositedTAG);
        assertEq(dao.candidateMinimum(), fees.baseCollateral());
        assertLe(dao.mandateExpiration(), dao.destinationEnd());
        assertEq(property.balanceOf(alice) + property.balanceOf(address(pool)) + property.balanceOf(address(fees)), property.totalSupply());
        if (dao.activeMandate() != 0) assertEq(dao.consultationCount(), 0);
    }
}
