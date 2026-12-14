// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {TokenFeeHistory} from "./TokenFeeHistory.sol";



/// @dev Un decimo della supply, arrotondato per eccesso alla minima unità di Property.
function mandateCollateral(uint supply) pure returns(uint) {
    return supply / 10 + (supply % 10 == 0 ? 0 : 1);
}


interface IPROP {
    function pool() external view returns(address);

    /// @notice Restituisce il valore totale della supply nella scala in USD usata dalla pool.
    function getValue() external view returns(uint256);

    function updateValue(uint _value) external;

    function getTAG() external view returns(string memory);
}



interface IPropertyCustody {
    function property() external view returns(address);
    function governance() external view returns(address);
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
    address public expiringWallet;
    uint48 public burnAt;

    event ExpiredBalanceBurned(address indexed wallet, uint amount, uint remainingSupply);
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
        require(IPropertyCustody(_custody).governance().code.length != 0, "Missing Governance");
        custody = _custody;
        emit CustodySet(_custody);
    }


    /// @notice La Governance aggiorna il termine quando cambia il mandato o il successore.
    function scheduleExpiry(address wallet, uint48 deadline) external {

        require(msg.sender == IPropertyCustody(custody).governance(), "Only Governance");
        require(wallet != custody && wallet != pool, "Invalid beneficiary");
        require(burnAt == 0 || block.timestamp < burnAt, "Sync expired mandate");
        require(wallet == address(0) ? deadline == 0 : deadline > block.timestamp, "Invalid deadline");
        expiringWallet = wallet;
        burnAt = deadline;
    }


    function pendingBurn() public view returns(uint) {

        return burnAt != 0 && block.timestamp >= burnAt ? balanceOf(expiringWallet) : 0;
    }


    /// @notice La custodia può bruciare soltanto il saldo libero del mandato scaduto, una sola volta.
    function burnExpiredBalance() external {

        require(msg.sender == custody, "Only custody");
        require(burnAt != 0 && block.timestamp >= burnAt, "Expiry pending");
        address wallet = expiringWallet;
        delete expiringWallet;
        delete burnAt;

        uint amount = balanceOf(wallet);
        if (amount != 0) {

            uint previousSupply = totalSupply();
            _burn(wallet, amount);
            IPropertyPool(pool).onPropertyBurn(previousSupply);
        }
        emit ExpiredBalanceBurned(wallet, amount, totalSupply());
    }


    /// @dev Tra la scadenza effettiva e la sincronizzazione il saldo da bruciare deve rimanere invariato.
    function _update(address from, address to, uint amount) internal override {

        if (amount != 0 && from != to && burnAt != 0 && block.timestamp >= burnAt) {
            require(from != expiringWallet && to != expiringWallet, "Sync expired mandate");
        }
        super._update(from, to, amount);
    }
}
