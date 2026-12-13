// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IPROP} from "./Interfaces/IPROP.sol";
import {TokenFeeHistory} from "./TokenFeeHistory.sol";





interface IPropertyCustody {
    function property() external view returns(address);
    function dao() external view returns(address);
}

interface IPropertyPool {
    function onPropertyBurn(uint previousSupply) external;
    function allowedProperties(address property) external view returns(bool);
    function poolTAG() external view returns(string memory);
}




contract Property is TokenFeeHistory, Ownable2Step, IPROP {


    constructor(

        string memory _name,
        string memory _symbol,
        string memory _propertyTAG,
        address _owner,
        address _recipient,
        uint _value

    ) ERC20(_name, _symbol) Ownable(_owner) {

        require(_recipient != address(0), "Recipient must not be zero");
        require(_value > 0, "Property value must be > 0");

        require(bytes(_propertyTAG).length > 0, "Property TAG must not be empty");

        value = _value;
        recordFeeValue(_value);
        propertyTAG = _propertyTAG;
        deployedAt = block.timestamp;
        lastValueUpdate = block.timestamp;
        _mint(_recipient, INITIAL_SUPPLY);
    }







    uint public constant INITIAL_SUPPLY = 21_000_000 * 10**6;
    uint public constant YEAR = 365 days;

    uint public immutable deployedAt;
    uint public lastValueUpdate;

    uint private value;

    string public propertyTAG;

    address public override pool;

    event ValueUpdated(uint previousValue, uint newValue);
    address public custody;
    event CustodySet(address indexed custody);
    event PoolSet(address indexed pool);







    ///@dev solo la pool può essere msg.sender
    modifier onlyPool() {
        require(msg.sender == pool, "Caller must be pool");
        _;
    }


    ///@notice decimali
    function decimals() public pure override returns(uint8) {
        return 6;
    }


    /// @notice Codice categoria scelto al deploy, senza normalizzazione.
    function getTAG() external view override returns(string memory) {
        return propertyTAG;
    }


    /// @notice Valore totale della proprietà, in USD con 6 decimali.
    function getValue() external view override returns(uint) {
        return value;
    }







    /// @notice Il pool aggiorna la valutazione e sincronizza il valore del collaterale TAG.
    function updateValue(uint _value) external override onlyPool {

        // CONTROLLI

        require(_value > 0, "Property value must be > 0");
        require(block.timestamp - lastValueUpdate >= YEAR, "Value update too early");

        uint previousValue = value;

        // Metà arrotondata per eccesso: non si può perdere più del 50%.
        require(_value >= previousValue / 2 + previousValue % 2, "Value decrease exceeds 50%");

        // La differenza evita l'overflow che potrebbe causare previousValue * 2.
        if (_value > previousValue) {
            require(_value - previousValue <= previousValue, "Value increase exceeds 100%");
        }


        //---------------------------------------------------------------------------------------


        // AGGIORNAMENTI

        value = _value;
        recordFeeValue(_value);
        lastValueUpdate = block.timestamp;

        emit ValueUpdated(previousValue, _value);
    }





    /// @notice Collegamento definitivo. L'owner deve verificare il contratto prima di collegarlo.
    function setPool(address _pool) external onlyOwner {

        require(pool == address(0), "Pool already set");
        require(_pool != address(0), "Pool must not be zero");
        require(_pool.code.length > 0, "Pool must be contract");
        require(IPropertyPool(_pool).allowedProperties(address(this)), "Property not allowed");

        require(keccak256(bytes(IPropertyPool(_pool).poolTAG())) == keccak256(bytes(propertyTAG)), "Pool category mismatch");

        pool = _pool;

        emit PoolSet(_pool);
    }


    function setCustody(address _custody) external onlyOwner {

        require(custody == address(0) && pool != address(0), "Custody unavailable");
        require(IPropertyCustody(_custody).property() == address(this), "Wrong Property");
        require(IPropertyCustody(_custody).dao().code.length != 0, "Missing DAO");
        custody = _custody;
        emit CustodySet(_custody);
    }


    /// @notice La sola custodia elimina la quota base dal proprio saldo.
    function burnExpiredBase() external {

        require(msg.sender == custody, "Only custody");
        uint previousSupply = totalSupply();
        _burn(msg.sender, (previousSupply + 3) / 4);
        IPropertyPool(pool).onPropertyBurn(previousSupply);
    }
}
