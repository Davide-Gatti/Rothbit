// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract ConversionPropertyToken is ERC20 {

    address public pool;
    uint private mode;
    address private callback;
    bytes private callbackData;


    constructor() ERC20("Property di test", "PROP") {

        _mint(msg.sender, 10000);
    }


    function decimals() public pure override returns(uint8) { return 6; }
    function getTAG() external pure returns(string memory) { return "ITA03A"; }
    function getValue() external pure returns(uint) { return 10000; }
    function setPool(address _pool) external { pool = _pool; }
    function setMode(uint _mode) external { mode = _mode; }


    function setCallback(address target, bytes memory data) external {

        callback = target;
        callbackData = data;
    }


    // 1: false, 2: revert, 3: accredito incompleto, 4: accredito extra, 5: ritorno vuoto.
    function transferFrom(address from, address to, uint amount) public override returns(bool) {

        super.transferFrom(from, to, amount);
        if (mode == 1) return false;
        require(mode != 2, "Token transfer failed");
        if (mode == 3) _burn(to, 1);
        if (mode == 4) _mint(to, 1);
        if (callback != address(0)) {
            (bool success, bytes memory result) = callback.call(callbackData);
            if (!success) {
                assembly ("memory-safe") { revert(add(result, 32), mload(result)) }
            }
        }
        if (mode == 5) {
            assembly ("memory-safe") { return(0, 0) }
        }
        return true;
    }
}
