// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";


/// @notice Verifica i TAG emessi durante un batch senza custodire o trasferire token.
contract PropertySwapBalanceGuard {

    struct Checkpoint {
        address token;
        uint balance;
    }

    mapping(address => Checkpoint) private checkpoints;

    event BalanceIncreaseChecked(address indexed account, address indexed token, uint beforeBalance, uint afterBalance, uint minimumIncrease);


    function checkpoint(address token) external {

        require(token.code.length > 0, "Token must be contract");
        checkpoints[msg.sender] = Checkpoint(token, IERC20(token).balanceOf(msg.sender));
    }


    function requireIncrease(address token, uint minimumIncrease) external {

        Checkpoint memory previous = checkpoints[msg.sender];
        require(previous.token == token && token != address(0), "Checkpoint mismatch");
        require(minimumIncrease > 0, "Minimum increase must be > 0");
        uint current = IERC20(token).balanceOf(msg.sender);
        require(current >= previous.balance && current - previous.balance >= minimumIncrease, "Insufficient new TAG");
        delete checkpoints[msg.sender];

        emit BalanceIncreaseChecked(msg.sender, token, previous.balance, current, minimumIncrease);
    }
}
