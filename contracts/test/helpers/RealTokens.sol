// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {deployConversionPool} from "./PoolProxy.sol";

import {Test} from "forge-std/Test.sol";
import {Property} from "../../src/Tokens/Property.sol";
import {TAG as TAGToken} from "../../src/Tokens/TAG.sol";
import {ConversionPool} from "../../src/ConversionPool.sol";


/// @dev Solo contratti di produzione, distribuiti e finanziati tramite le loro API.
import {BackedTAG} from "./BackedTAG.sol";

abstract contract RealTokens is Test, BackedTAG {

    ConversionPool public pool;
    Property public quote;
    TAGToken public tag;
    Property public property;
    Property public backing;

    address internal constant alice = address(0xA11CE);
    address internal constant bob = address(0xB0B);
    address internal constant carol = address(0xCA401);
    uint internal constant INITIAL_SUPPLY = 21_000_000 * 10**6;
    uint internal constant USER_BALANCE = 5_000_000 * 10**6;


    function deployTokens() internal {

        // I test del lending usano un'altra istanza Property come ERC20 locale.
        // Questo non verifica il contratto Tether distribuito su una rete.
        quote = new Property("Quote", "QUOTE", "ITA03A", address(this), address(this), INITIAL_SUPPLY);
        property = new Property("Property", "PROP", "ITA03A", address(this), address(this), INITIAL_SUPPLY);
        tag = new TAGToken(address(this), "ITA03A");
        pool = deployConversionPool(address(tag), address(this), "ITA03A");
        tag.setPool(address(pool));
        backing = fundTAG(pool, INITIAL_SUPPLY);
        pool.addAllowedProperty(address(property));
        property.setPool(address(pool));

        fund(alice);
        fund(bob);
        fund(carol);
    }


    function fund(address user) internal {

        assertTrue(quote.transfer(user, USER_BALANCE));
        assertTrue(tag.transfer(user, USER_BALANCE));
        assertTrue(property.transfer(user, USER_BALANCE));

        vm.startPrank(user);
        quote.approve(address(pool), type(uint).max);
        property.approve(address(pool), type(uint).max);
        vm.stopPrank();
    }


    function snapshot(address user) internal view returns(bytes32) {

        return keccak256(abi.encode(
            keccak256(abi.encode(
                quote.balanceOf(user), tag.balanceOf(user),
                quote.balanceOf(address(pool)), tag.balanceOf(address(pool)),
                quote.allowance(user, address(pool)), tag.allowance(user, address(pool)),
                quote.totalSupply(), tag.totalSupply(), tag.getValue()
            )),
            backing.balanceOf(address(pool)), pool.depositedProperties(address(backing)),
            property.balanceOf(user), property.balanceOf(address(pool)),
            property.allowance(user, address(pool)), property.totalSupply(),
            property.getValue(), pool.depositedProperties(address(property))
        ));
    }
}
