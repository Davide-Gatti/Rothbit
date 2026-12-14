// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {TokenFeeHistory} from "./TokenFeeHistory.sol";



interface ITAG {
    function getTAG() external view returns(string memory);

    /// @notice Restituisce il valore totale della supply nella scala in USD usata dalla pool.
    function getValue() external view returns (uint256);

    function updateValue(uint256 value) external;

    function mint(address to, uint256 amount) external;

    function burn(address from, uint256 amount) external;
}



interface ITAGPool {
    function TAG() external view returns(address);
    function poolTAG() external view returns(string memory);
}


contract TAG is TokenFeeHistory, Ownable2Step, ITAG {


    /// @notice Nessuna emissione al deploy: i TAG nascono dai depositi di collaterale nel pool.
    constructor(

        address _owner,
        string memory _tagCode

    ) ERC20("TAG", _tagCode) Ownable(_owner) {

        require(bytes(_tagCode).length > 0, "TAG code must not be empty");
    }



    address public pool;
    uint private value;

    event PoolSet(address indexed pool);
    event ValueUpdated(uint previousValue, uint newValue);


    modifier onlyPool() {
        require(msg.sender == pool, "Caller must be pool");
        _;
    }


    
    





    function decimals() public pure override returns(uint8) {
        return 6;
    }


    /// @notice Collegamento definitivo. L'owner deve verificare il contratto prima di collegarlo.
    function setPool(address _pool) external onlyOwner {

        require(pool == address(0), "Pool already set");
        require(_pool != address(0), "Pool must not be zero");
        require(_pool.code.length > 0, "Pool must be contract");
        require(ITAGPool(_pool).TAG() == address(this), "Pool TAG mismatch");

        require(keccak256(bytes(ITAGPool(_pool).poolTAG())) == keccak256(bytes(symbol())), "Pool category mismatch");

        pool = _pool;

        emit PoolSet(_pool);
    }


    /// @notice Codice categoria scelto al deploy, senza normalizzazione.
    function getTAG() external view override returns(string memory) {
        return symbol();
    }


    /// @notice Valore totale dei TAG, in USD con 6 decimali.
    function getValue() external view override returns(uint) {
        return value;
    }


    function updateValue(uint _value) external override onlyPool {

        uint previousValue = value;
        value = _value;
        recordFeeValue(_value);

        emit ValueUpdated(previousValue, _value);
    }


    function mint(address _to, uint _amount) external override onlyPool {
        _mint(_to, _amount);
    }


    /// @notice Il pool brucia direttamente dal saldo, senza consumare allowance.
    function burn(address _from, uint _amount) external override onlyPool {
        _burn(_from, _amount);
    }
}
