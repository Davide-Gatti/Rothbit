// SPDX-License-Identifier: MIT
pragma solidity ^0.8.37;

import {deployPool} from "test/helpers/PoolProxy.sol";
import {BackedTAG} from "test/helpers/BackedTAG.sol";
import {Property} from "src/Tokens/Property.sol";
import {TAG} from "src/Tokens/TAG.sol";
import {LiquidityPool} from "src/liquidityPool.sol";

contract ZeroSpender {
    function spend(TAG token, address from) external {
        require(token.transferFrom(from, address(0xA11CE), 0));
    }
}

contract WitnessRunner is BackedTAG {
    function check() external {
        TAG token = new TAG(address(this));
        Property quote = new Property("Quote", "Q", address(this), address(this), 1);
        LiquidityPool pool = deployPool(address(quote), address(token), address(this));
        token.setPool(address(pool));
        fundTAG(token, pool, 1, 1, address(this));
        require(token.totalSupply() == 1 && token.balanceOf(address(this)) == 1);
        ZeroSpender spender = new ZeroSpender();
        token.approve(address(spender), 0);
        spender.spend(token, address(this));
        require(token.totalSupply() == 1 && token.balanceOf(address(this)) == 1);
    }
}

contract RothbitTAGDeployWitness {
    function run() external {
        new WitnessRunner().check();
    }
}
