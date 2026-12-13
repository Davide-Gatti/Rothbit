// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Vm} from "forge-std/Vm.sol";
import {Property} from "../../src/Tokens/Property.sol";
import {ConversionPool} from "../../src/ConversionPool.sol";

abstract contract BackedTAG {

    function fundTAG(ConversionPool pool, uint amount) internal returns(Property backing) {

        backing = new Property("Backing", "BACK", pool.poolTAG(), address(this), address(this), 21_000_000 * 10**6);
        pool.addAllowedProperty(address(backing));
        backing.setPool(address(pool));
        backing.approve(address(pool), amount);
        pool.propertyToTAG(address(backing), amount, amount);
    }


    /// @dev Raggiunge i valori delle fixture con soli aggiornamenti annuali consentiti.
    function revalueProperty(ConversionPool _pool, Property _property, uint _value) internal {

        Vm clock = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

        while (true) {

            uint previous = _property.getValue();
            uint next = _value;
            uint minimum = previous / 2 + previous % 2;

            if (next < minimum) next = minimum;
            if (next > previous && next - previous > previous) next = previous * 2;

            uint availableAt = _property.lastValueUpdate() + 365 days;
            if (block.timestamp < availableAt) clock.warp(availableAt);
            _pool.updatePropertyValue(address(_property), next);

            if (next == _value) return;
        }
    }
}
