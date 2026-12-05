// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IPROP} from "../interfaces/IPROP.sol";





interface IPropertyPool {
    function allowedProperties(address property) external view returns(bool);
    function poolTAG() external view returns(string memory);
    function onPropertyMint(uint previousSupply) external;
}




contract Property is ERC20, Ownable2Step, IPROP {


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
        propertyTAG = _propertyTAG;
        deployedAt = block.timestamp;
        lastValueUpdate = block.timestamp;
        _mint(_recipient, INITIAL_SUPPLY);
    }







    uint public constant INITIAL_SUPPLY = 20_000_000 * 10**6;
    uint public constant ANNUAL_LIMIT = 20_000 * 10**6;
    uint public constant MAX_SUPPLY = 21_000_000 * 10**6;
    uint public constant YEAR = 365 days;

    uint public immutable deployedAt;
    uint public lastValueUpdate;

    uint private value;
    uint private lastMintPeriod;
    uint private mintedInPeriod;

    string public propertyTAG;

    address public override pool;

    event ValueUpdated(uint previousValue, uint newValue);
    event PoolSet(address indexed pool);



    modifier onlyPool() {
        require(msg.sender == pool, "Caller must be pool");
        _;
    }


    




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
        lastValueUpdate = block.timestamp;

        emit ValueUpdated(previousValue, _value);
    }





    /// @notice Budget disponibile entro la supply massima; gli anni inutilizzati non si accumulano.
    function remainingMintAllowance() public view returns(uint) {

        uint period = (block.timestamp - deployedAt) / YEAR;

        if (period == 0) return 0;
        uint annualRemaining = period != lastMintPeriod ? ANNUAL_LIMIT : ANNUAL_LIMIT - mintedInPeriod;
        uint supplyRemaining = MAX_SUPPLY - totalSupply();

        return annualRemaining < supplyRemaining ? annualRemaining : supplyRemaining;
    }


    function nextMintPeriodStart() external view returns(uint) {

        uint period = (block.timestamp - deployedAt) / YEAR;
        return deployedAt + (period + 1) * YEAR;
    }


    /// @notice Il valore dell'immobile resta invariato; il pool adegua TAG alla diluizione.
    function mint(address _to, uint _amount) external override onlyOwner {

        // CONTROLLI

        require(_to != address(0), "Recipient must not be zero");
        require(_amount > 0, "Amount must be > 0");
        require(_amount <= MAX_SUPPLY - totalSupply(), "Maximum supply exceeded");
        require(_amount <= remainingMintAllowance(), "Annual mint limit exceeded");


        //---------------------------------------------------------------------------------------


        // AGGIORNAMENTI

        uint period = (block.timestamp - deployedAt) / YEAR;

        if (period != lastMintPeriod) {
            lastMintPeriod = period;
            mintedInPeriod = 0;
        }

        uint previousSupply = totalSupply();
        mintedInPeriod += _amount;
        _mint(_to, _amount);

        if (pool != address(0)) {
            IPropertyPool(pool).onPropertyMint(previousSupply);
        }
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
}
