// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Vm} from "forge-std/Vm.sol";
import {Property} from "../../src/Tokens/Property.sol";
import {TAG} from "../../src/Tokens/TAG.sol";
import {LiquidityPool} from "../../verification/legacy/liquidityPool.sol";

/// @dev Crea i TAG delle fixture solo tramite deposito reale di una proprietà separata.
abstract contract BackedTAG {

    function fundTAG(TAG _tag, LiquidityPool _pool, uint _supply, uint _value, address _recipient)
        internal returns(Property backing)
    {

        backing = new Property("Backing", "BACK", _tag.getTAG(), address(this), address(this), _supply);
        _pool.addAllowedProperty(address(backing));
        backing.setPool(address(_pool));
        backing.approve(address(_pool), backing.totalSupply());
        _pool.propertyToTAG(address(backing), backing.totalSupply());

        if (_value != _supply) {
            revalueProperty(_pool, backing, _value);
        }

        if (_recipient != address(this)) {
            require(_tag.transfer(_recipient, _supply), "TAG transfer failed");
        }
    }
    /// @dev Raggiunge i valori delle fixture con soli aggiornamenti annuali consentiti.
    function revalueProperty(LiquidityPool _pool, Property _property, uint _value) internal {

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
