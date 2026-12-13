// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {OwnableUpgradeable} from "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ITAG} from "../../src/Tokens/Interfaces/ITAG.sol";
import {IPROP} from "../../src/Tokens/Interfaces/IPROP.sol";


contract LiquidityPool is ReentrancyGuard, OwnableUpgradeable {
    using SafeERC20 for IERC20;

   
    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }


    /// @notice Configura il pool nello storage del proxy, una sola volta al deploy.
    function initialize(address _usdt, address _TAG, address _owner, string memory _poolTAG) external initializer {

        require(_usdt != address(0) && _TAG != address(0), "Token address must not be zero");
        require(_usdt != _TAG, "Tokens must be different");
        require(_usdt.code.length > 0 && _TAG.code.length > 0, "Tokens must be contracts");

        require(bytes(_poolTAG).length > 0, "Pool TAG must not be empty");
        require(keccak256(bytes(ITAG(_TAG).getTAG())) == keccak256(bytes(_poolTAG)), "TAG category mismatch");

        __Ownable_init(_owner);
        USDT = _usdt;
        TAG = _TAG;
        poolTAG = _poolTAG;
    }



   

   // Storage del proxy: non riordinare o cambiare tipo nelle implementazioni successive.
   address public USDT;
   address public TAG;

   uint public reserveUSDT;
   uint public reserveTAG;

   mapping(address => uint) public liquidity;
   mapping(address => bool) public allowedProperties;
   mapping(address => uint) public depositedProperties;

   uint public totalLiquidity;
   uint public constant MINIMUM_LIQUIDITY = 1000;

   string public poolTAG;



   event LiquidityAdded(address indexed user, uint amountUSDT, uint amountTAG, uint liquidityAmount);
   event LiquidityRemoved(address indexed user, uint amountUSDT, uint amountTAG, uint liquidityAmount);
   event Swapped(address indexed user, bool indexed isUSDT, uint amountIn, uint amountOut);
   event PropertyConvertedToTAG(address indexed user, address indexed property, uint propertyAmount, uint tagAmount, uint feeTAG);
   event TAGConvertedToProperty(address indexed user, address indexed property, uint tagAmount, uint propertyAmount, uint feeTAG);

   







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




    /// @notice Recupera le riserve di USDT e TAG.
    function getReserves() public view returns(uint _reserveUSDT, uint _reserveTAG) {

        _reserveUSDT = reserveUSDT;
        _reserveTAG = reserveTAG;
    }

   








    /// @notice Deposita entrambi i token e assegna quote interne, non trasferibili.
    /// @dev Il primo deposito blocca 1000 quote per sempre. Importi in unità minime dei token.
    ///      Le donazioni dirette non assegnano quote e restano escluse dalle riserve.
    /// @param _maxUSDT Massimo USDT da spendere; l'eccedenza resta nel wallet.
    /// @param _maxTAG Massimo TAG da spendere; l'eccedenza resta nel wallet.
    /// @param _minLiquidity Minimo di quote accettate, maggiore di zero.
    function addLiquidity(
        
        uint _maxUSDT, 
        uint _maxTAG, 
        uint _minLiquidity
        
    ) public nonReentrant returns(
        
        uint amountUSDT, 
        uint amountTAG, 
        uint liquidityAmount

    ){


        //𝐂𝐇𝐄𝐂𝐊𝐒

        require(_maxUSDT > 0 && _maxTAG > 0, "Amounts must be > 0");
        require(_minLiquidity > 0, "Minimum liquidity must be > 0");
        checkReserveBalances();


        //xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx


        uint _totalLiquidity = totalLiquidity;
        if (_totalLiquidity == 0) {


            // Prima della liquidità possono già esserci commissioni TAG delle conversioni.
            // Restano nelle riserve e spettano alle quote, comprese quelle bloccate.
            require(reserveUSDT == 0, "Unexpected initial reserves");

            amountUSDT = _maxUSDT;
            amountTAG = _maxTAG;


            // Le quote iniziali dipendono solo dai token versati, senza contare le fee già presenti.
            // Un prodotto non rappresentabile annulla il deposito senza trasferimenti.
            uint initialLiquidity = Math.sqrt(amountUSDT * amountTAG);
            require(initialLiquidity > MINIMUM_LIQUIDITY, "Insufficient initial liquidity");
            liquidityAmount = initialLiquidity - MINIMUM_LIQUIDITY;


        } else {


            // Verifica che le riserve siano maggiori di zero
            require(reserveUSDT > 0 && reserveTAG > 0, "reserves must be > 0");


            // Calcola quante quote si potrebbero ricevere con ognuno dei token massimi
            // Visto che ogni quota deve essere coperta da entrambi i token, si prende la quota più piccola
            liquidityAmount = Math.min(

                Math.mulDiv(_maxUSDT, _totalLiquidity, reserveUSDT),
                Math.mulDiv(_maxTAG, _totalLiquidity, reserveTAG)
            );


            // Calcola le quote da depositare
            // Usa tutto il massimo di un token e solo la quantità necessaria dell'altro.
            amountUSDT = Math.mulDiv(liquidityAmount, reserveUSDT, _totalLiquidity, Math.Rounding.Ceil);
            amountTAG = Math.mulDiv(liquidityAmount, reserveTAG, _totalLiquidity, Math.Rounding.Ceil);
        }



        require(liquidityAmount >= _minLiquidity, "Insufficient liquidity minted");
        require(amountUSDT <= _maxUSDT && amountTAG <= _maxTAG, "Amounts exceed maximum");


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐄𝐅𝐅𝐄𝐂𝐓𝐒

        if (_totalLiquidity == 0) {

            liquidity[address(0)] = MINIMUM_LIQUIDITY;
            _totalLiquidity = MINIMUM_LIQUIDITY;
        }


        // Aggiunge liquidità
        liquidity[msg.sender] += liquidityAmount;
        totalLiquidity = _totalLiquidity + liquidityAmount;
        reserveUSDT += amountUSDT;
        reserveTAG += amountTAG;


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐈𝐍𝐓𝐄𝐑𝐀𝐂𝐓𝐈𝐎𝐍𝐒

        transferIn(USDT, amountUSDT);
        transferIn(TAG, amountTAG);
        checkReserveBalances();

        emit LiquidityAdded(msg.sender, amountUSDT, amountTAG, liquidityAmount);
    }










    /// @notice Ritira entrambi i token bruciando soltanto le quote del chiamante.
    /// @dev Importi arrotondati per difetto. Le quote iniziali bloccate non sono riscattabili.
    function removeLiquidity(
        
        uint _liquidityAmount, 
        uint _minUSDT, 
        uint _minTAG
        
    ) public nonReentrant returns(
            
        uint amountUSDT, 
        uint amountTAG

    ){


        amountUSDT = Math.mulDiv(_liquidityAmount, reserveUSDT, totalLiquidity);
        amountTAG = Math.mulDiv(_liquidityAmount, reserveTAG, totalLiquidity);

        //---------------------------------------------------------------------------------------------


        //𝐂𝐇𝐄𝐂𝐊𝐒

        require(_liquidityAmount > 0, "Liquidity amount must be > 0");
        require(liquidity[msg.sender] >= _liquidityAmount, "Insufficient liquidity");
        checkReserveBalances();

        require(amountUSDT > 0 && amountTAG > 0, "Amounts must be > 0");
        require(amountUSDT >= _minUSDT && amountTAG >= _minTAG, "Insufficient output amount");


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐄𝐅𝐅𝐄𝐂𝐓𝐒

        liquidity[msg.sender] -= _liquidityAmount;
        totalLiquidity -= _liquidityAmount;

        reserveUSDT -= amountUSDT;
        reserveTAG -= amountTAG;


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐈𝐍𝐓𝐄𝐑𝐀𝐂𝐓𝐈𝐎𝐍𝐒

        transferOut(USDT, amountUSDT);
        transferOut(TAG, amountTAG);
        checkReserveBalances();

        emit LiquidityRemoved(msg.sender, amountUSDT, amountTAG, _liquidityAmount);
    }















    /// @notice Swaps USDT for TAG or TAG for USDT, reverting if output is below the specified minimum.
    /// @param _amountIn Amount to swap, in the input token's smallest units.
    /// @param _isUSDT True to swap USDT for TAG; false to swap TAG for USDT.
    /// @param minAmountOut Minimum accepted output, in the output token's smallest units.
    function swap(uint _amountIn, bool _isUSDT, uint minAmountOut) public nonReentrant {


        // Recupera le riserve
        (uint _reserveUSDT, uint _reserveTAG) = getReserves();
        require(_reserveUSDT > 0 && _reserveTAG > 0, "reserves must be > 0");

        //---------------------------------------------------------------------------------------------


        // Swap calc using x*y=k formula

        uint amountIn_withFee = _amountIn * 995;  //0.5%

        uint numerator = _isUSDT 
            ? amountIn_withFee * _reserveTAG 
            : amountIn_withFee * _reserveUSDT
        ;

        uint denominator = _isUSDT 
            ? _reserveUSDT * 1000 + amountIn_withFee 
            : _reserveTAG * 1000 + amountIn_withFee
        ;

        uint amountOut = numerator / denominator;


        //---------------------------------------------------------------------------------------------


        uint newReserveUSDT = _isUSDT 
            ? _reserveUSDT + _amountIn
            : _reserveUSDT - amountOut
        ;

        uint newReserveTAG = _isUSDT
            ? _reserveTAG - amountOut
            : _reserveTAG + _amountIn
        ;


        //---------------------------------------------------------------------------------------------


        //𝐂𝐇𝐄𝐂𝐊𝐒

        require(_amountIn > 0, "_amountIn must be > 0");
        require(amountOut >= minAmountOut, "Insufficient output amount");


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐄𝐅𝐅𝐄𝐂𝐓𝐒

        reserveUSDT = newReserveUSDT;
        reserveTAG = newReserveTAG;


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐈𝐍𝐓𝐄𝐑𝐀𝐂𝐓𝐈𝐎𝐍𝐒

        if (_isUSDT) {
                
            transferIn(USDT, _amountIn); 
            transferOut(TAG, amountOut);

        } else {

            transferIn(TAG, _amountIn); 
            transferOut(USDT, amountOut);
        }


        checkReserveBalances();

        emit Swapped(msg.sender, _isUSDT, _amountIn, amountOut);
    }






    /// @notice Deposits an allowed property as collateral and mints its USD equivalent in TAG.
    /// @dev I valori usano la stessa scala USD. Avvio a supply zero senza fee; poi lo 0.2% resta nel pool.
    ///      Le emissioni usano il singolo deposito; il valore TAG segue la variazione del collaterale aggregato.
    /// @param _property Address of a token listed in properties.
    /// @param _propertyAmount Amount to deposit, in the property's smallest units.
    function propertyToTAG(address _property, uint _propertyAmount) public nonReentrant {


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
        uint feeTAG;


        if (tagSupply == 0) {

            require(TAG_value == 0, "Unexpected TAG value");

            // Primo deposito: un TAG per USD di collaterale, entrambi con 6 decimali.
            // Nessuna fee di avvio: i TAG servono anche per la prima liquidità.
            tagAmount = collateralValue;

        } else {

            require(TAG_value > 0, "Token values must be > 0");

            tagAmount = Math.mulDiv(collateralValue, tagSupply, TAG_value);
            feeTAG = Math.mulDiv(tagAmount, 2, 1000);  //0.2%
        }


        //---------------------------------------------------------------------------------------


        //𝐂𝐇𝐄𝐂𝐊𝐒

        require(tagAmount > 0, "TAG amount must be > 0");


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐄𝐅𝐅𝐄𝐂𝐓𝐒

        depositedProperties[_property] += _propertyAmount;

        if (feeTAG > 0) {
            reserveTAG += feeTAG;
        }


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
        mintTAG(msg.sender, tagAmount - feeTAG);

        if (feeTAG > 0) {

            mintTAG(address(this), feeTAG);
        }

        checkReserveBalances();

        emit PropertyConvertedToTAG(msg.sender, _property, _propertyAmount, tagAmount, feeTAG);

    }





    /// @notice Burns TAG and releases the selected property from deposited collateral.
    /// @dev Trattiene lo 0.2% in TAG nel pool e brucia il resto. Fee e conversioni arrotondate per difetto.
    ///      Il valore sottratto segue il collaterale rilasciato. L'ultimo riscatto chiude il residuo registrato.
    /// @param _property Address of an allowed property token.
    /// @param _tagAmount TAG totali da spendere, inclusa la fee. La fee richiede approvazione al pool.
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


        // Calcola la fee e tagAmount senza fee
        uint feeTAG = Math.mulDiv(_tagAmount, 2, 1000);  //0.2%
        uint tagAmount_withoutFee = _tagAmount - feeTAG;

        uint propertyAmount;

        {
            uint propertyValue = IPROP(_property).getValue();
            uint propertySupply = IERC20(_property).totalSupply();
            uint deposited = depositedProperties[_property];

            require(propertyValue > 0 && newTAGValue > 0, "Token values must be > 0");
            require(propertySupply > 0 && tagSupply > 0, "Token supplies must be > 0");
            require(_tagAmount <= tagSupply, "TAG amount exceeds supply");

            // Calcola il valore da riscattare e la quantità di token dell'immobile da ricevere
            uint collateralValue = Math.mulDiv(tagAmount_withoutFee, newTAGValue, tagSupply);
            propertyAmount = Math.mulDiv(collateralValue, propertySupply, propertyValue);
            require(deposited >= propertyAmount, "Insufficient deposited property");

            uint previousCollateral = Math.mulDiv(deposited, propertyValue, propertySupply);

            if (tagAmount_withoutFee == tagSupply) {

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
        require((newTAGValue == 0) == (tagAmount_withoutFee == tagSupply), "Insufficient collateral precision");

        uint balanceTAG = IERC20(TAG).balanceOf(msg.sender);


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐄𝐅𝐅𝐄𝐂𝐓𝐒

        depositedProperties[_property] -= propertyAmount;

        if (feeTAG > 0) {
            reserveTAG += feeTAG;
        }


        //&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&


        //𝐈𝐍𝐓𝐄𝐑𝐀𝐂𝐓𝐈𝐎𝐍𝐒

        if (feeTAG > 0) {
            transferIn(TAG, feeTAG);
        }

       
        ITAG(TAG).burn(msg.sender, tagAmount_withoutFee);

        // Il saldo iniziale precede anche il pagamento della fee.
        require(IERC20(TAG).balanceOf(msg.sender) == balanceTAG - _tagAmount, "Unexpected TAG burn");
        require(IERC20(TAG).totalSupply() == tagSupply - tagAmount_withoutFee, "Unexpected TAG supply");

        ITAG(TAG).updateValue(newTAGValue);
        IERC20(_property).safeTransfer(msg.sender, propertyAmount);

        checkReserveBalances();

        emit TAGConvertedToProperty(msg.sender, _property, _tagAmount, propertyAmount, feeTAG);

    }














    /// @dev I token devono avere trasferimenti esatti, senza fee o rebasing.
    ///      SafeERC20 supporta anche USDT senza valore di ritorno.
    function transferIn(address token, uint amount) internal {

        uint poolBalance = IERC20(token).balanceOf(address(this));
        uint userBalance = IERC20(token).balanceOf(msg.sender);

        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);

        require(IERC20(token).balanceOf(address(this)) == poolBalance + amount, "Unexpected token receipt");
        require(IERC20(token).balanceOf(msg.sender) == userBalance - amount, "Unexpected token debit");
    }


    function transferOut(address token, uint amount) internal {

        uint poolBalance = IERC20(token).balanceOf(address(this));
        uint userBalance = IERC20(token).balanceOf(msg.sender);

        IERC20(token).safeTransfer(msg.sender, amount);

        require(IERC20(token).balanceOf(address(this)) == poolBalance - amount, "Unexpected token debit");
        require(IERC20(token).balanceOf(msg.sender) == userBalance + amount, "Unexpected token receipt");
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


    function checkReserveBalances() internal view {

        require(IERC20(USDT).balanceOf(address(this)) >= reserveUSDT, "Insufficient USDT backing");
        require(IERC20(TAG).balanceOf(address(this)) >= reserveTAG, "Insufficient TAG backing");
    }

}
