// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {IPropertyMintCall} from "./helpers/PropertyMintCall.sol";

import {RealTokens} from "./helpers/RealTokens.sol";
import {deployPool} from "./helpers/PoolProxy.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG} from "../src/Tokens/TAG.sol";
import {LiquidityPool} from "../verification/legacy/liquidityPool.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";


contract NoCategoryToken is ERC20 {

    constructor() ERC20("Old token", "OLD") {}
}


/// @dev Pool incompatibile: dichiara il token e autorizza Property, ma usa un'altra categoria.
contract CategoryPoolFixture {

    address public TAG;
    string public poolTAG;

    constructor(address token, string memory code) {
        TAG = token;
        poolTAG = code;
    }

    function allowedProperties(address) external pure returns(bool) {
        return true;
    }
}


contract PropertyCategoryTest is RealTokens {

    function setUp() public {
        deployTokens();
    }


    function test_twoCategoriesKeepSeparateProperties() public {

        TAG otherTAG = new TAG(address(this), "ITA09C");
        LiquidityPool other = deployPool(new LiquidityPool(), address(quote), address(otherTAG), address(this), "ITA09C");
        Property compatible = new Property("Second property", "HOUSE", "ITA09C", address(this), alice, INITIAL_SUPPLY);
        otherTAG.setPool(address(other));
        other.addAllowedProperty(address(compatible));
        compatible.setPool(address(other));

        assertEq(tag.symbol(), "ITA03A");
        assertEq(tag.getTAG(), pool.poolTAG());
        assertEq(property.getTAG(), pool.poolTAG());
        assertEq(compatible.symbol(), "HOUSE");
        assertEq(compatible.getTAG(), otherTAG.getTAG());
        assertEq(other.poolTAG(), "ITA09C");

        vm.expectRevert("Property TAG must be the same as pool TAG");
        pool.addAllowedProperty(address(compatible));
        vm.expectRevert("Property TAG must be the same as pool TAG");
        other.addAllowedProperty(address(property));
        assertFalse(pool.allowedProperties(address(compatible)));
        assertFalse(other.allowedProperties(address(property)));

        vm.startPrank(alice);
        compatible.approve(address(other), 1000);
        other.propertyToTAG(address(compatible), 1000);
        vm.stopPrank();
        assertEq(otherTAG.balanceOf(alice), 1000);
        assertEq(other.depositedProperties(address(compatible)), 1000);
        assertEq(pool.depositedProperties(address(compatible)), 0);
    }


    function test_emptyCodesAndMissingInterfaceRejected() public {

        vm.expectRevert("TAG code must not be empty");
        new TAG(address(this), "");
        vm.expectRevert("Property TAG must not be empty");
        new Property("House", "HOUSE", "", address(this), alice, 1);

        LiquidityPool logic = new LiquidityPool();
        vm.expectRevert("Pool TAG must not be empty");
        deployPool(logic, address(quote), address(tag), address(this), "");
        vm.expectRevert("TAG category mismatch");
        deployPool(logic, address(quote), address(tag), address(this), "ITA09C");

        // L'interfaccia ERC20 da sola non basta per un TAG o una Property.
        NoCategoryToken oldToken = new NoCategoryToken();
        vm.expectRevert();
        deployPool(logic, address(quote), address(oldToken), address(this), "ITA03A");
        vm.expectRevert();
        pool.addAllowedProperty(address(oldToken));
        vm.expectRevert("Property must be contract");
        pool.addAllowedProperty(bob);
        assertFalse(pool.allowedProperties(bob));
    }


    function test_codesAreExactAndSameCodeTokensArePermitted() public {

        Property lower = new Property("House", "HOUSE", "ita03a", address(this), alice, 1);
        Property spaced = new Property("House", "HOUSE", "ITA03A ", address(this), alice, 1);
        vm.expectRevert("Property TAG must be the same as pool TAG");
        pool.addAllowedProperty(address(lower));
        vm.expectRevert("Property TAG must be the same as pool TAG");
        pool.addAllowedProperty(address(spaced));

        TAG sameCode = new TAG(address(this), "ITA03A");
        LiquidityPool other = deployPool(address(quote), address(sameCode), address(this));
        sameCode.setPool(address(other));
        assertEq(sameCode.getTAG(), tag.getTAG());
        assertNotEq(address(sameCode), address(tag));
    }


    function test_linksCheckCategoryAndStayPermanent() public {

        TAG unlinked = new TAG(address(this), "ITA03A");
        CategoryPoolFixture incompatible = new CategoryPoolFixture(address(unlinked), "ITA09C");
        vm.expectRevert("Pool category mismatch");
        unlinked.setPool(address(incompatible));
        assertEq(unlinked.pool(), address(0));

        Property candidate = new Property("House", "HOUSE", "ITA03A", address(this), alice, 1);
        vm.expectRevert("Pool category mismatch");
        candidate.setPool(address(incompatible));
        assertEq(candidate.pool(), address(0));

        LiquidityPool other = deployPool(address(quote), address(tag), address(this));
        vm.expectRevert("Pool already set");
        tag.setPool(address(other));
        vm.expectRevert("Property pool mismatch");
        other.addAllowedProperty(address(property));
        vm.expectRevert("Pool already set");
        property.setPool(address(other));
        assertEq(tag.pool(), address(pool));
        assertEq(property.pool(), address(pool));
    }


    function test_categoryChecksRollbackAllEconomicOperations() public {

        initialize();
        vm.prank(alice);
        pool.propertyToTAG(address(property), 1e9);
        vm.warp(property.deployedAt() + 365 days);
        bytes32 before = snapshot(alice);
        uint updateDate = property.lastValueUpdate();

        vm.mockCall(address(property), abi.encodeWithSignature("getTAG()"), abi.encode("ITA09C"));

        vm.prank(alice);
        vm.expectRevert("Property TAG must be the same as pool TAG");
        pool.propertyToTAG(address(property), 1000);
        assertEq(snapshot(alice), before);
        vm.prank(alice);
        vm.expectRevert("Property TAG must be the same as pool TAG");
        pool.TAGtoProperty(address(property), 1000, 1);
        assertEq(snapshot(alice), before);
        vm.expectRevert("Property TAG must be the same as pool TAG");
        pool.updatePropertyValue(address(property), INITIAL_SUPPLY * 2);
        assertEq(snapshot(alice), before);
        assertEq(property.lastValueUpdate(), updateDate);
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(alice, 1);
        assertEq(snapshot(alice), before);
        vm.clearMockedCalls();
    }


    function test_callbackChecksCategoryEvenWithoutDeposits() public {

        vm.warp(property.deployedAt() + 365 days);
        uint supply = property.totalSupply();
        vm.mockCall(address(property), abi.encodeWithSignature("getTAG()"), abi.encode("ITA09C"));
        vm.prank(address(property));
        vm.expectRevert("Property TAG must be the same as pool TAG");
        pool.onPropertyMint(supply - 1);
        assertEq(property.totalSupply(), supply);
    }


    function test_operationsRejectWrongPoolLink() public {

        bytes32 before = snapshot(alice);
        vm.mockCall(address(property), abi.encodeWithSignature("pool()"), abi.encode(address(0x1234)));
        vm.prank(alice);
        vm.expectRevert("Property pool mismatch");
        pool.propertyToTAG(address(property), 1000);
        vm.prank(alice);
        vm.expectRevert("Property pool mismatch");
        pool.TAGtoProperty(address(property), 1000, 1);
        vm.expectRevert("Property pool mismatch");
        pool.updatePropertyValue(address(property), INITIAL_SUPPLY);
        vm.prank(address(property));
        vm.expectRevert("Property pool mismatch");
        pool.onPropertyMint(1);
        assertEq(snapshot(alice), before);
    }
}
