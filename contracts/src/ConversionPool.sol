// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {OwnableUpgradeable} from "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ITAG} from "./Tokens/Interfaces/ITAG.sol";
import {IPROP} from "./Tokens/Interfaces/IPROP.sol";


contract ConversionPool is ReentrancyGuard, OwnableUpgradeable {
    using SafeERC20 for IERC20;

   
    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }


    /// @notice Configura il pool nello storage del proxy, una sola volta al deploy.
    function initialize(address _TAG, address _owner, string memory _poolTAG) external initializer {

        require(_TAG.code.length > 0, "TAG must be contract");

        require(bytes(_poolTAG).length > 0, "Pool TAG must not be empty");
        require(keccak256(bytes(ITAG(_TAG).getTAG())) == keccak256(bytes(_poolTAG)), "TAG category mismatch");

        __Ownable_init(_owner);
        TAG = _TAG;
        poolTAG = _poolTAG;
    }



   

   // Storage del proxy: non riordinare o cambiare tipo nelle implementazioni successive.
   address public TAG;


   mapping(address => bool) public allowedProperties;
   mapping(address => uint) public depositedProperties;


   string public poolTAG;



   event PropertyConvertedToTAG(address indexed user, address indexed property, uint propertyAmount, uint tagAmount);
   event TAGConvertedToProperty(address indexed user, address indexed property, uint tagAmount, uint propertyAmount);

   



    /// @notice Permette solo al proprietario di autorizzare una proprietà.
    function addAllowedProperty(address property) external onlyOwner {

        require(property != address(0), "Property address must not be zero");
        checkPropertyCategory(property);

        address linkedPool = IPROP(property).pool();
        require(linkedPool == address(0) || linkedPool == address(this), "Property pool mismatch");
        
        allowedProperties[property] = true;
    }



    ///@notice Rivaluta un immobile e adegua il valore TAG alla variazione del collaterale depositato.
    ///@dev Si chiamano entrambi quà perchè aggiornando il valore di property si aggiorna anche il valore di TAG 
    function updatePropertyValue(address _property, uint _value) external onlyOwner nonReentrant {

        require(_property != address(0), "Property address must not be zero");
        checkPropertyCategory(_property);

        require(allowedProperties[_property] == true, "Property not allowed");
        require(IPROP(_property).pool() == address(this), "Property pool mismatch");
        require(_value > 0, "Value must be > 0");


        //---------------------------------------------------------------------------------------------------


        uint deposited = depositedProperties[_property];
        uint supply = IERC20(_property).totalSupply();

        uint previousCollateral = Math.mulDiv(deposited, IPROP(_property).getValue(), supply);
        uint newCollateral = Math.mulDiv(deposited, _value, supply);

        uint tagValue = ITAG(TAG).getValue();
        uint newTAGValue = newCollateral >= previousCollateral
            ? tagValue + (newCollateral - previousCollateral)
            : tagValue - (previousCollateral - newCollateral)
        ;


        // Supply e valore possono azzerarsi soltanto insieme.
        require((newTAGValue == 0) == (IERC20(TAG).totalSupply() == 0), "Insufficient collateral precision");

        IPROP(_property).updateValue(_value);
        ITAG(TAG).updateValue(newTAGValue);
    }


    /// @notice Rivaluta solo le riserve della Property che ha ridotto la supply.
    function onPropertyBurn(uint previousSupply) external nonReentrant {

        require(allowedProperties[msg.sender], "Property not allowed");
        checkPropertyCategory(msg.sender);
        require(IPROP(msg.sender).pool() == address(this), "Property pool mismatch");

        uint supply = IERC20(msg.sender).totalSupply();
        require(supply > 0 && supply == previousSupply - (previousSupply + 3) / 4, "Invalid burn");
        uint deposited = depositedProperties[msg.sender];
        if (deposited == 0) return;

        uint value = IPROP(msg.sender).getValue();
        uint increase = Math.mulDiv(deposited, value, supply) - Math.mulDiv(deposited, value, previousSupply);
        ITAG(TAG).updateValue(ITAG(TAG).getValue() + increase);
    }




    /// @notice Callback del mint Property: sottrae da TAG la diluizione del collaterale registrato.
    /// @dev Solo token autorizzati e affidabili possono notificare la propria supply precedente.
    ///      Un errore annulla anche il mint e il consumo del budget annuale di Property.
    function onPropertyMint(uint previousSupply) external nonReentrant {


        require(allowedProperties[msg.sender], "Property not allowed");
        checkPropertyCategory(msg.sender);
        require(IPROP(msg.sender).pool() == address(this), "Property pool mismatch");

        uint supply = IERC20(msg.sender).totalSupply();
        require(previousSupply > 0 && supply > previousSupply, "Invalid supply change");

        //------------------------------------------------------------------------------------------

        uint deposited = depositedProperties[msg.sender];
        if (deposited == 0) return;

        uint propertyValue = IPROP(msg.sender).getValue();
        uint previousCollateral = Math.mulDiv(deposited, propertyValue, previousSupply);
        uint newCollateral = Math.mulDiv(deposited, propertyValue, supply);


        uint newTAGValue = ITAG(TAG).getValue() - (previousCollateral - newCollateral);
        require((newTAGValue == 0) == (IERC20(TAG).totalSupply() == 0), "Insufficient collateral precision");

        ITAG(TAG).updateValue(newTAGValue);
    }



    /// @notice Deposits an allowed property as collateral and mints its USD equivalent in TAG.
    /// @dev I valori usano la stessa scala USD.
    ///      Le emissioni usano il singolo deposito; il valore TAG segue la variazione del collaterale aggregato.
    /// @param _property Address of a token listed in properties.
    /// @param _propertyAmount Amount to deposit, in the property's smallest units.
    /// @param _minTAGAmount Minimum accepted TAG output, in the token's smallest units.
    function propertyToTAG(address _property, uint _propertyAmount, uint _minTAGAmount) public nonReentrant {


        require(allowedProperties[_property] == true, "Property not allowed");
        require(_property != address(0), "Property address must not be zero");
        require(_propertyAmount > 0, "Property amount must be > 0");
        checkPropertyCategory(_property);
        require(IPROP(_property).pool() == address(this), "Property pool mismatch");

        //xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx


        uint propertyValue = IPROP(_property).getValue();
        uint TAG_value = ITAG(TAG).getValue();

        uint propertySupply = IERC20(_property).totalSupply();
        uint tagSupply = IERC20(TAG).totalSupply();

        require(propertyValue > 0, "Token values must be > 0");
        require(propertySupply > 0, "Token supplies must be > 0");

        uint collateralValue = Math.mulDiv(_propertyAmount, propertyValue, propertySupply);
        uint tagAmount;


        if (tagSupply == 0) {

            require(TAG_value == 0, "Unexpected TAG value");

            // Primo deposito: un TAG per USD di collaterale, entrambi con 6 decimali.
            tagAmount = collateralValue;

        } else {

            require(TAG_value > 0, "Token values must be > 0");

            tagAmount = Math.mulDiv(collateralValue, tagSupply, TAG_value);
        }


        //---------------------------------------------------------------------------------------


        //𝐂𝐇𝐄𝐂𝐊𝐒

        require(tagAmount > 0, "TAG amount must be > 0");
        require(tagAmount >= _minTAGAmount, "Insufficient output amount");


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐄𝐅𝐅𝐄𝐂𝐓𝐒

        depositedProperties[_property] += _propertyAmount;


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐈𝐍𝐓𝐄𝐑𝐀𝐂𝐓𝐈𝐎𝐍𝐒

        uint propertyBalance = IERC20(_property).balanceOf(address(this));
        IERC20(_property).safeTransferFrom(msg.sender, address(this), _propertyAmount);
        require(IERC20(_property).balanceOf(address(this)) == propertyBalance + _propertyAmount, "Unexpected property receipt");

        // Il valore TAG segue tutto il collaterale registrato, non la somma dei singoli arrotondamenti.
        // I TAG emessi restano calcolati sul solo deposito: il residuo non crea emissioni aggiuntive.
        uint deposited = depositedProperties[_property];
        uint previousCollateral = Math.mulDiv(deposited - _propertyAmount, propertyValue, propertySupply);
        uint newCollateral = Math.mulDiv(deposited, propertyValue, propertySupply);

        ITAG(TAG).updateValue(TAG_value + (newCollateral - previousCollateral));
        mintTAG(msg.sender, tagAmount);

        emit PropertyConvertedToTAG(msg.sender, _property, _propertyAmount, tagAmount);

    }



    /// @notice Burns TAG and releases the selected property from deposited collateral.
    /// @dev Conversione arrotondata per difetto.
    ///      Il valore sottratto segue il collaterale rilasciato. L'ultimo riscatto chiude il residuo registrato.
    /// @param _property Address of an allowed property token.
    /// @param _tagAmount TAG da bruciare dal saldo del chiamante.
    /// @param _minPropertyAmount Minimum accepted property output, in its smallest units.
    function TAGtoProperty(address _property, uint _tagAmount, uint _minPropertyAmount) public nonReentrant {


        require(_property != address(0), "Property address must not be zero");
        require(allowedProperties[_property] == true, "Property not allowed");
        require(_tagAmount > 0, "TAG amount must be > 0");
        checkPropertyCategory(_property);
        require(IPROP(_property).pool() == address(this), "Property pool mismatch");

        //xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx


        // Recupera il valore e la supply del TAG
        uint newTAGValue = ITAG(TAG).getValue();
        uint tagSupply = IERC20(TAG).totalSupply();


        uint propertyAmount;

        {
            uint propertyValue = IPROP(_property).getValue();
            uint propertySupply = IERC20(_property).totalSupply();
            uint deposited = depositedProperties[_property];

            require(propertyValue > 0 && newTAGValue > 0, "Token values must be > 0");
            require(propertySupply > 0 && tagSupply > 0, "Token supplies must be > 0");
            require(_tagAmount <= tagSupply, "TAG amount exceeds supply");

            // Calcola il valore da riscattare e la quantità di token dell'immobile da ricevere
            uint collateralValue = Math.mulDiv(_tagAmount, newTAGValue, tagSupply);
            propertyAmount = Math.mulDiv(collateralValue, propertySupply, propertyValue);
            require(deposited >= propertyAmount, "Insufficient deposited property");

            uint previousCollateral = Math.mulDiv(deposited, propertyValue, propertySupply);

            if (_tagAmount == tagSupply) {

                // L'ultimo riscatto chiude anche il residuo della proprietà che copre tutti i TAG.
                require(previousCollateral == newTAGValue, "Collateral remains in other properties");
                propertyAmount = deposited;

            }

            // L'output è arrotondato per difetto: la riduzione aggregata non supera il valore riscattato.
            uint newCollateral = Math.mulDiv(deposited - propertyAmount, propertyValue, propertySupply);
            newTAGValue -= previousCollateral - newCollateral;
        }

        //---------------------------------------------------------------------------------------


        //𝐂𝐇𝐄𝐂𝐊𝐒

        require(propertyAmount > 0, "Property amount must be > 0");
        require(propertyAmount >= _minPropertyAmount, "Insufficient output amount");
        require(IERC20(_property).balanceOf(address(this)) >= propertyAmount, "Insufficient property balance");
        require((newTAGValue == 0) == (_tagAmount == tagSupply), "Insufficient collateral precision");

        uint balanceTAG = IERC20(TAG).balanceOf(msg.sender);


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐄𝐅𝐅𝐄𝐂𝐓𝐒

        depositedProperties[_property] -= propertyAmount;


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐈𝐍𝐓𝐄𝐑𝐀𝐂𝐓𝐈𝐎𝐍𝐒

        ITAG(TAG).burn(msg.sender, _tagAmount);

        require(IERC20(TAG).balanceOf(msg.sender) == balanceTAG - _tagAmount, "Unexpected TAG burn");
        require(IERC20(TAG).totalSupply() == tagSupply - _tagAmount, "Unexpected TAG supply");

        ITAG(TAG).updateValue(newTAGValue);
        IERC20(_property).safeTransfer(msg.sender, propertyAmount);

        emit TAGConvertedToProperty(msg.sender, _property, _tagAmount, propertyAmount);

    }



    function mintTAG(address to, uint amount) internal {

        uint balanceTAG = IERC20(TAG).balanceOf(to);
        uint supplyTAG = IERC20(TAG).totalSupply();

        ITAG(TAG).mint(to, amount);

        require(IERC20(TAG).balanceOf(to) == balanceTAG + amount, "Unexpected TAG mint");
        require(IERC20(TAG).totalSupply() == supplyTAG + amount, "Unexpected TAG supply");
    }


    function checkPropertyCategory(address property) internal view {

        require(property.code.length > 0, "Property must be contract");
        require(keccak256(bytes(IPROP(property).getTAG())) == keccak256(bytes(poolTAG)), "Property TAG must be the same as pool TAG");
    }


}
