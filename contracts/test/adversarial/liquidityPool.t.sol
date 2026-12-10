// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {deployPool} from "../helpers/PoolProxy.sol";

// Solo fault injection: comportamenti non esposti dai token Property e TAG reali.

import {LiquidityPool} from "../../verification/legacy/liquidityPool.sol";
import {Test, StdStorage, stdStorage} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";


contract FakeToken is ERC20 {

    address public pool;
    uint value;
    address callback;
    bytes callbackData;

    constructor(string memory name, string memory symbol) ERC20(name, symbol) {}

    function setPool(address _pool) external {
        pool = _pool;
    }

    function getTAG() external pure returns(string memory) {
        return "ITA03A";
    }

    function getValue() external view returns(uint) {
        return value;
    }

    function updateValue(uint _value) external {
        value = _value;

        runCallback();
    }

    function runCallback() internal {

        if (callback != address(0)) {

            (bool success, bytes memory result) = callback.call(callbackData);

            if (!success) {
                assembly {
                    revert(add(result, 32), mload(result))
                }
            }
        }
    }

    function setCallback(address _callback, bytes memory _callbackData) external {
        callback = _callback;
        callbackData = _callbackData;
    }

    function mint(address to, uint amount) external {
        _mint(to, amount);
    }

    function burn(address from, uint amount) external {
        _burn(from, amount);
    }
}


contract FakeSwapToken is FakeToken {

    bool returnEmpty;

    constructor() FakeToken("Swap token", "SWAP") {}

    function setReturnEmpty() external {
        returnEmpty = true;
    }

    function transfer(address to, uint amount) public override returns(bool) {

        super.transfer(to, amount);
        runCallback();

        if (returnEmpty) {
            assembly {
                return(0, 0)
            }
        }

        return true;
    }

    function transferFrom(address from, address to, uint amount) public override returns(bool) {

        super.transferFrom(from, to, amount);
        runCallback();

        if (returnEmpty) {
            assembly {
                return(0, 0)
            }
        }

        return true;
    }
}


contract LiquidityPoolAdversarialTest is Test {
    
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    using stdStorage for StdStorage;
    LiquidityPool liquidityPool;
    ERC20 USDT;
    ERC20 TAG;
    FakeToken property;
    FakeToken TAG_token;


    function setUp() public {

        USDT = new FakeToken("USDT", "USDT");
        TAG = new FakeToken("TAG", "TAG");

        liquidityPool = deployPool(address(USDT), address(TAG), address(this));
    }


    function setFakeData(

        uint _reserveUSDT,
        uint _reserveTAG,
        address _property,
        bool _allowed,
        uint _deposited

    ) internal {


        stdstore.target(address(liquidityPool)).sig("reserveUSDT()").checked_write(_reserveUSDT);
        stdstore.target(address(liquidityPool)).sig("reserveTAG()").checked_write(_reserveTAG);

        //---------------------------------------------------------------------------------------------

        stdstore.target(address(liquidityPool)).sig("allowedProperties(address)").with_key(_property).checked_write(_allowed);
        stdstore.target(address(liquidityPool)).sig("depositedProperties(address)").with_key(_property).checked_write(_deposited);

    }


    /// @notice Verifica che setFakeData imposti e azzeri le riserve e i dati della proprietà.
    function test_setFakeData() public {

        address _property = makeAddr("property");

        setFakeData(1000, 2000, _property, true, 50);

        assertEq(liquidityPool.reserveUSDT(), 1000);
        assertEq(liquidityPool.reserveTAG(), 2000);
        assertTrue(liquidityPool.allowedProperties(_property));
        assertEq(liquidityPool.depositedProperties(_property), 50);


        //---------------------------------------------------------------------------------------------


        setFakeData(0, 0, _property, false, 0);

        assertEq(liquidityPool.reserveUSDT(), 0);
        assertEq(liquidityPool.reserveTAG(), TAG.balanceOf(address(liquidityPool)));
        assertFalse(liquidityPool.allowedProperties(_property));
        assertEq(liquidityPool.depositedProperties(_property), 0);
    }


    function setFakeSwapData() internal {

        setFakeData(1000, 2000, makeAddr("property"), false, 0);

        deal(address(USDT), address(liquidityPool), 1000);
        deal(address(TAG), address(liquidityPool), 2000);

        deal(address(USDT), address(this), 100);
        deal(address(TAG), address(this), 200);

        USDT.approve(address(liquidityPool), 100);
        TAG.approve(address(liquidityPool), 200);
    }


    /// @notice Verifica che, se il pool non ha abbastanza token in uscita, lo swap venga annullato e saldi e riserve restino invariati.
    function test_swapInsufficientPoolBalance(bool _isUSDT) public {

        setFakeSwapData();

        ERC20 tokenIn = _isUSDT ? USDT : TAG;
        ERC20 tokenOut = _isUSDT ? TAG : USDT;
        uint amountIn = _isUSDT ? 100 : 200;
        uint amountOut = _isUSDT ? 180 : 90;

        deal(address(tokenOut), address(liquidityPool), 0);

        vm.expectRevert(abi.encodeWithSignature(
            "ERC20InsufficientBalance(address,uint256,uint256)", address(liquidityPool), 0, amountOut
        ));
        liquidityPool.swap(amountIn, _isUSDT, 0);


        //---------------------------------------------------------------------------------------------


        // Il revert annulla anche il trasferimento in ingresso e l'aggiornamento delle riserve
        assertEq(liquidityPool.reserveUSDT(), 1000);
        assertEq(liquidityPool.reserveTAG(), 2000);

        assertEq(USDT.balanceOf(address(this)), 100);
        assertEq(TAG.balanceOf(address(this)), 200);

        assertEq(tokenIn.balanceOf(address(liquidityPool)), _isUSDT ? 1000 : 2000);
        assertEq(tokenOut.balanceOf(address(liquidityPool)), 0);
        assertEq(tokenIn.allowance(address(this), address(liquidityPool)), amountIn);
    }


    function setFakePropertyData() internal {

        property = new FakeToken("Property", "PROP");
        property.setPool(address(liquidityPool));
        TAG_token = FakeToken(address(TAG));

        property.mint(address(this), 1000);
        property.updateValue(2000);

        TAG_token.mint(address(this), 1000);
        TAG_token.updateValue(1000);

        property.approve(address(liquidityPool), 1000);
        // Le conversioni partono senza liquidità: nessuna riserva fittizia senza copertura.
        setFakeData(0, 0, address(property), true, 0);
    }


    function checkFakePropertyData() internal view {

        assertEq(property.balanceOf(address(this)), 1000);
        assertEq(property.balanceOf(address(liquidityPool)), 0);
        assertEq(property.allowance(address(this), address(liquidityPool)), 1000);
        assertEq(property.totalSupply(), 1000);
        assertEq(property.getValue(), 2000);

        assertEq(TAG.balanceOf(address(this)), 1000);
        assertEq(TAG.totalSupply(), 1000);
        assertEq(TAG_token.getValue(), 1000);
        assertEq(liquidityPool.depositedProperties(address(property)), 0);
        assertEq(liquidityPool.reserveUSDT(), 0);
        assertEq(liquidityPool.reserveTAG(), TAG.balanceOf(address(liquidityPool)));
    }


    function checkDepositedPropertyData() internal view {

        assertEq(property.balanceOf(address(this)), 900);
        assertEq(property.balanceOf(address(liquidityPool)), 100);
        assertEq(property.totalSupply(), 1000);
        assertEq(property.getValue(), 2000);
        assertEq(TAG.balanceOf(address(this)), 1200);
        assertEq(TAG.totalSupply(), 1200);
        assertEq(TAG_token.getValue(), 1200);
        assertEq(liquidityPool.depositedProperties(address(property)), 100);
        assertEq(liquidityPool.reserveUSDT(), 0);
        assertEq(liquidityPool.reserveTAG(), TAG.balanceOf(address(liquidityPool)));
    }


    /// @notice Verifica che il deposito venga annullato se il valore della proprietà è zero.
    function test_propertyToTAGPropertyValueZero() public {

        setFakePropertyData();

        property.updateValue(0);

        vm.expectRevert("Token values must be > 0");
        liquidityPool.propertyToTAG(address(property), 100);
    }


    /// @notice Supply zero richiede anche valore TAG zero per poter avviare le emissioni.
    function test_propertyToTAGTAGSupplyZero() public {

        setFakePropertyData();

        TAG_token.burn(address(this), 1000);

        vm.expectRevert("Unexpected TAG value");
        liquidityPool.propertyToTAG(address(property), 100);
    }


    /// @notice Una proprietà senza supply viene rifiutata prima delle divisioni.
    function test_propertyToTAGPropertySupplyZero() public {

        setFakePropertyData();

        property.burn(address(this), 1000);

        // Il controllo precede il calcolo del collaterale.
        vm.expectRevert("Token supplies must be > 0");
        liquidityPool.propertyToTAG(address(property), 100);
    }


    /// @notice Verifica che il fallimento di una chiamata al token annulli tutta la conversione.
    function test_propertyToTAGTransferReverts() public {

        setFakePropertyData();

        vm.mockCallRevert(address(property), abi.encodeWithSignature("transferFrom(address,address,uint256)", address(this), address(liquidityPool), 100), abi.encodeWithSignature("Error(string)", "Token revert"));

        vm.expectRevert("Token revert");
        liquidityPool.propertyToTAG(address(property), 100);

        checkFakePropertyData();
    }


    /// @notice Verifica che il fallimento di una chiamata al token annulli tutta la conversione.
    function test_propertyToTAGUpdateReverts() public {

        setFakePropertyData();

        vm.mockCallRevert(address(TAG), abi.encodeWithSignature("updateValue(uint256)", 1200), abi.encodeWithSignature("Error(string)", "Token revert"));

        vm.expectRevert("Token revert");
        liquidityPool.propertyToTAG(address(property), 100);

        checkFakePropertyData();
    }


    /// @notice Verifica che il fallimento di una chiamata al token annulli tutta la conversione.
    function test_propertyToTAGMintReverts() public {

        setFakePropertyData();

        vm.mockCallRevert(address(TAG), abi.encodeWithSignature("mint(address,uint256)", address(this), 200), abi.encodeWithSignature("Error(string)", "Token revert"));

        vm.expectRevert("Token revert");
        liquidityPool.propertyToTAG(address(property), 100);

        checkFakePropertyData();
    }


    /// @notice Verifica che il fallimento di una chiamata al token annulli tutta la conversione.
    function test_TAGtoPropertyBurnReverts() public {

        setFakePropertyData();

        liquidityPool.propertyToTAG(address(property), 100);

        vm.mockCallRevert(address(TAG), abi.encodeWithSignature("burn(address,uint256)", address(this), 200), abi.encodeWithSignature("Error(string)", "Token revert"));

        vm.expectRevert("Token revert");
        liquidityPool.TAGtoProperty(address(property), 200, 100);

        checkDepositedPropertyData();
    }


    /// @notice Verifica che il fallimento di una chiamata al token annulli tutta la conversione.
    function test_TAGtoPropertyUpdateReverts() public {

        setFakePropertyData();

        liquidityPool.propertyToTAG(address(property), 100);

        vm.mockCallRevert(address(TAG), abi.encodeWithSignature("updateValue(uint256)", 1000), abi.encodeWithSignature("Error(string)", "Token revert"));

        vm.expectRevert("Token revert");
        liquidityPool.TAGtoProperty(address(property), 200, 100);

        checkDepositedPropertyData();
    }


    /// @notice Verifica che il fallimento di una chiamata al token annulli tutta la conversione.
    function test_TAGtoPropertyTransferReverts() public {

        setFakePropertyData();

        liquidityPool.propertyToTAG(address(property), 100);

        vm.mockCallRevert(address(property), abi.encodeWithSignature("transfer(address,uint256)", address(this), 100), abi.encodeWithSignature("Error(string)", "Token revert"));

        vm.expectRevert("Token revert");
        liquidityPool.TAGtoProperty(address(property), 200, 100);

        checkDepositedPropertyData();
    }


    /// @notice Verifica che il rimborso venga annullato se il valore della proprietà è zero.
    function test_TAGtoPropertyPropertyValueZero() public {

        setFakePropertyData();

        liquidityPool.propertyToTAG(address(property), 100);
        property.updateValue(0);

        vm.expectRevert("Token values must be > 0");
        liquidityPool.TAGtoProperty(address(property), 200, 0);
    }


    /// @notice Verifica che il rimborso venga annullato se la quantità totale della proprietà è zero.
    function test_TAGtoPropertyPropertySupplyZero() public {

        setFakePropertyData();

        liquidityPool.propertyToTAG(address(property), 100);
        property.burn(address(this), 900);
        property.burn(address(liquidityPool), 100);

        vm.expectRevert("Token supplies must be > 0");
        liquidityPool.TAGtoProperty(address(property), 200, 0);
    }


    /// @notice Verifica che il rimborso venga annullato se la quantità totale di TAG è zero.
    function test_TAGtoPropertyTAGSupplyZero() public {

        setFakePropertyData();

        liquidityPool.propertyToTAG(address(property), 100);
        TAG_token.burn(address(this), 1200);

        vm.expectRevert("Token supplies must be > 0");
        liquidityPool.TAGtoProperty(address(property), 200, 0);
    }


    /// @notice Verifica che il rimborso venga annullato se il saldo della proprietà nel pool non basta.
    function test_TAGtoPropertyInsufficientPoolBalance() public {

        setFakePropertyData();

        liquidityPool.propertyToTAG(address(property), 100);
        vm.prank(address(liquidityPool));
        property.transfer(address(this), 1);

        vm.expectRevert("Insufficient property balance");
        liquidityPool.TAGtoProperty(address(property), 200, 0);
    }


    /// @notice Verifica che un token non possa richiamare le conversioni durante una conversione.
    function test_propertyToTAGReentrancy(bool _deposit) public {

        setFakePropertyData();

        bytes memory data = _deposit
            ? abi.encodeWithSignature("propertyToTAG(address,uint256)", address(property), 1)
            : abi.encodeWithSignature("TAGtoProperty(address,uint256,uint256)", address(property), 2, 0)
        ;

        TAG_token.setCallback(address(liquidityPool), data);

        vm.expectRevert(abi.encodeWithSignature("ReentrancyGuardReentrantCall()"));
        liquidityPool.propertyToTAG(address(property), 100);

        checkFakePropertyData();
    }


    /// @notice Verifica che un trasferimento che restituisce false annulli tutta la conversione.
    function test_propertyToTAGTransferReturnsFalse() public {

        setFakePropertyData();

        vm.mockCall(address(property), abi.encodeWithSignature("transferFrom(address,address,uint256)", address(this), address(liquidityPool), 100), abi.encode(false));

        vm.expectRevert(abi.encodeWithSignature("SafeERC20FailedOperation(address)", address(property)));
        liquidityPool.propertyToTAG(address(property), 100);

        checkFakePropertyData();
    }


    /// @notice Verifica che gli errori nella lettura dei token vengano propagati senza modificare lo stato.
    function test_propertyToTAGReadReverts(bool _property, bool _value) public {

        setFakePropertyData();

        address token = _property ? address(property) : address(TAG);
        bytes memory data = _value
            ? abi.encodeWithSignature("getValue()")
            : abi.encodeWithSignature("totalSupply()")
        ;

        vm.mockCallRevert(token, data, abi.encodeWithSignature("Error(string)", "Read revert"));

        vm.expectRevert("Read revert");
        liquidityPool.propertyToTAG(address(property), 100);

        vm.clearMockedCalls();
        checkFakePropertyData();
    }


    /// @notice Verifica che un token non possa richiamare le conversioni durante una conversione.
    function test_TAGtoPropertyReentrancy(bool _deposit) public {

        setFakePropertyData();

        liquidityPool.propertyToTAG(address(property), 100);

        bytes memory data = _deposit
            ? abi.encodeWithSignature("propertyToTAG(address,uint256)", address(property), 1)
            : abi.encodeWithSignature("TAGtoProperty(address,uint256,uint256)", address(property), 2, 0)
        ;

        TAG_token.setCallback(address(liquidityPool), data);

        vm.expectRevert(abi.encodeWithSignature("ReentrancyGuardReentrantCall()"));
        liquidityPool.TAGtoProperty(address(property), 200, 0);

        checkDepositedPropertyData();
    }


    /// @notice Verifica che un trasferimento che restituisce false annulli tutta la conversione.
    function test_TAGtoPropertyTransferReturnsFalse() public {

        setFakePropertyData();

        liquidityPool.propertyToTAG(address(property), 100);

        vm.mockCall(address(property), abi.encodeWithSignature("transfer(address,uint256)", address(this), 100), abi.encode(false));

        vm.expectRevert(abi.encodeWithSignature("SafeERC20FailedOperation(address)", address(property)));
        liquidityPool.TAGtoProperty(address(property), 200, 0);

        checkDepositedPropertyData();
    }


    /// @notice Verifica che gli errori nella lettura dei token vengano propagati senza modificare lo stato.
    function test_TAGtoPropertyReadReverts(bool _property, bool _value) public {

        setFakePropertyData();

        liquidityPool.propertyToTAG(address(property), 100);

        address token = _property ? address(property) : address(TAG);
        bytes memory data = _value
            ? abi.encodeWithSignature("getValue()")
            : abi.encodeWithSignature("totalSupply()")
        ;

        vm.mockCallRevert(token, data, abi.encodeWithSignature("Error(string)", "Read revert"));

        vm.expectRevert("Read revert");
        liquidityPool.TAGtoProperty(address(property), 200, 0);

        vm.clearMockedCalls();
        checkDepositedPropertyData();
    }


    function checkFakeSwapData() internal view {

        assertEq(liquidityPool.reserveUSDT(), 1000);
        assertEq(liquidityPool.reserveTAG(), 2000);

        assertEq(USDT.balanceOf(address(liquidityPool)), 1000);
        assertEq(TAG.balanceOf(address(liquidityPool)), 2000);
        assertEq(USDT.balanceOf(address(this)), 100);
        assertEq(TAG.balanceOf(address(this)), 200);

        assertEq(USDT.allowance(address(this), address(liquidityPool)), 100);
        assertEq(TAG.allowance(address(this), address(liquidityPool)), 200);
    }


    /// @notice Verifica il rollback completo se fallisce il token in ingresso o in uscita, e lo swap successivo.
    function test_swapTransferReverts(bool _isUSDT, bool _input) public {

        setFakeSwapData();

        ERC20 token = _input
            ? (_isUSDT ? USDT : TAG)
            : (_isUSDT ? TAG : USDT)
        ;
        uint amountIn = _isUSDT ? 100 : 200;
        uint amountOut = _isUSDT ? 180 : 90;
        bytes memory data = _input
            ? abi.encodeWithSignature("transferFrom(address,address,uint256)", address(this), address(liquidityPool), amountIn)
            : abi.encodeWithSignature("transfer(address,uint256)", address(this), amountOut)
        ;

        vm.mockCallRevert(address(token), data, abi.encodeWithSignature("Error(string)", "Transfer revert"));

        vm.expectRevert("Transfer revert");
        liquidityPool.swap(amountIn, _isUSDT, 0);

        checkFakeSwapData();

        // Il pool deve poter eseguire uno swap dopo il revert.
        vm.clearMockedCalls();
        liquidityPool.swap(amountIn, _isUSDT, amountOut);
        assertEq(liquidityPool.reserveUSDT(), _isUSDT ? 1100 : 910);
        assertEq(liquidityPool.reserveTAG(), _isUSDT ? 1820 : 2200);
    }


    /// @notice Verifica il rollback completo se fallisce il token in ingresso o in uscita, e lo swap successivo.
    function test_swapTransferReturnsFalse(bool _isUSDT, bool _input) public {

        setFakeSwapData();

        ERC20 token = _input
            ? (_isUSDT ? USDT : TAG)
            : (_isUSDT ? TAG : USDT)
        ;
        uint amountIn = _isUSDT ? 100 : 200;
        uint amountOut = _isUSDT ? 180 : 90;
        bytes memory data = _input
            ? abi.encodeWithSignature("transferFrom(address,address,uint256)", address(this), address(liquidityPool), amountIn)
            : abi.encodeWithSignature("transfer(address,uint256)", address(this), amountOut)
        ;

        vm.mockCall(address(token), data, abi.encode(false));

        vm.expectRevert(abi.encodeWithSignature("SafeERC20FailedOperation(address)", address(token)));
        liquidityPool.swap(amountIn, _isUSDT, 0);

        checkFakeSwapData();

        // Il pool deve poter eseguire uno swap dopo il revert.
        vm.clearMockedCalls();
        liquidityPool.swap(amountIn, _isUSDT, amountOut);
        assertEq(liquidityPool.reserveUSDT(), _isUSDT ? 1100 : 910);
        assertEq(liquidityPool.reserveTAG(), _isUSDT ? 1820 : 2200);
    }


    /// @notice Verifica che i callback dei token non possano rientrare in swap o nelle conversioni.
    function test_swapReentrancy(bool _isUSDT, bool _input, uint8 target) public {

        FakeSwapToken token = new FakeSwapToken();

        if (_input == _isUSDT) {
            USDT = token;
        } else {
            TAG = token;
        }

        liquidityPool = deployPool(address(USDT), address(TAG), address(this));
        setFakeSwapData();

        target = uint8(bound(target, 0, 2));
        bytes memory data;

        if (target == 0) {
            data = abi.encodeWithSignature("swap(uint256,bool,uint256)", 1, !_isUSDT, 0);
        } else if (target == 1) {
            data = abi.encodeWithSignature("propertyToTAG(address,uint256)", address(USDT), 1);
        } else {
            data = abi.encodeWithSignature("TAGtoProperty(address,uint256,uint256)", address(TAG), 1, 0);
        }

        token.setCallback(address(liquidityPool), data);

        vm.expectRevert(abi.encodeWithSignature("ReentrancyGuardReentrantCall()"));
        liquidityPool.swap(_isUSDT ? 100 : 200, _isUSDT, 0);

        checkFakeSwapData();

        token.setCallback(address(0), "");
        liquidityPool.swap(_isUSDT ? 100 : 200, _isUSDT, _isUSDT ? 180 : 90);
        assertEq(liquidityPool.reserveUSDT(), _isUSDT ? 1100 : 910);
        assertEq(liquidityPool.reserveTAG(), _isUSDT ? 1820 : 2200);
    }


    /// @notice Verifica gli scambi con token che trasferiscono correttamente senza restituire un valore.
    function test_swapEmptyReturn(bool _isUSDT, bool _input) public {

        FakeSwapToken token = new FakeSwapToken();

        if (_input == _isUSDT) {
            USDT = token;
        } else {
            TAG = token;
        }

        liquidityPool = deployPool(address(USDT), address(TAG), address(this));
        setFakeSwapData();

        token.setReturnEmpty();
        liquidityPool.swap(_isUSDT ? 100 : 200, _isUSDT, _isUSDT ? 180 : 90);

        assertEq(USDT.balanceOf(address(this)), _isUSDT ? 0 : 190);
        assertEq(TAG.balanceOf(address(this)), _isUSDT ? 380 : 0);
        assertEq(liquidityPool.reserveUSDT(), USDT.balanceOf(address(liquidityPool)));
        assertEq(liquidityPool.reserveTAG(), TAG.balanceOf(address(liquidityPool)));
    }


    /// @notice Verifica che un overflow nel calcolo annulli lo swap senza trasferire token.
    function test_swapReserveOverflow(bool _isUSDT) public {

        setFakeSwapData();

        setFakeData(_isUSDT ? type(uint).max : 1, _isUSDT ? 1 : type(uint).max, address(0), false, 0);
        (uint reserveUSDT, uint reserveTAG) = liquidityPool.getReserves();

        vm.expectRevert(abi.encodeWithSignature("Panic(uint256)", 0x11));
        liquidityPool.swap(1, _isUSDT, 0);

        assertEq(liquidityPool.reserveUSDT(), reserveUSDT);
        assertEq(liquidityPool.reserveTAG(), reserveTAG);
        assertEq(USDT.balanceOf(address(this)), 100);
        assertEq(TAG.balanceOf(address(this)), 200);
        assertEq(USDT.balanceOf(address(liquidityPool)), 1000);
        assertEq(TAG.balanceOf(address(liquidityPool)), 2000);
    }


    /// @notice Verifica che un indirizzo senza contratto non venga accettato come token durante lo swap.
    function test_swapTokenWithoutCode(bool _isUSDT, bool _input) public {

        setFakeSwapData();
        ERC20 token = _input
            ? (_isUSDT ? USDT : TAG)
            : (_isUSDT ? TAG : USDT)
        ;
        bytes memory tokenCode = address(token).code;
        vm.etch(address(token), "");

        vm.expectRevert(); // La lettura del saldo fallisce prima del trasferimento.
        liquidityPool.swap(_isUSDT ? 100 : 200, _isUSDT, 0);

        vm.etch(address(token), tokenCode);
        checkFakeSwapData();
    }


    /// @notice Verifica che un errore nel mint della fee annulli anche il deposito e i TAG creati per l'utente.
    function test_propertyToTAGFeeMintReverts() public {

        setFakePropertyData();
        vm.mockCallRevert(address(TAG), abi.encodeWithSignature("mint(address,uint256)", address(liquidityPool), 4), abi.encodeWithSignature("Error(string)", "Fee revert"));

        vm.expectRevert("Fee revert");
        liquidityPool.propertyToTAG(address(property), 1000);

        checkFakePropertyData();
        assertEq(TAG.balanceOf(address(liquidityPool)), 0);
    }


    /// @notice Verifica che un errore dopo il prelievo della fee annulli anche fee, burn e aggiornamento delle riserve.
    function test_TAGtoPropertyFeeRollback() public {

        setFakePropertyData();
        liquidityPool.propertyToTAG(address(property), 1000);
        TAG.approve(address(liquidityPool), 2);
        vm.mockCallRevert(address(property), abi.encodeWithSignature("transfer(address,uint256)", address(this), 499), abi.encodeWithSignature("Error(string)", "Transfer revert"));

        vm.expectRevert("Transfer revert");
        liquidityPool.TAGtoProperty(address(property), 1000, 499);

        assertEq(TAG.balanceOf(address(this)), 2996);
        assertEq(TAG.balanceOf(address(liquidityPool)), 4);
        assertEq(TAG.totalSupply(), 3000);
        assertEq(TAG_token.getValue(), 3000);
        assertEq(TAG.allowance(address(this), address(liquidityPool)), 2);
        assertEq(liquidityPool.reserveTAG(), TAG.balanceOf(address(liquidityPool)));
        assertEq(liquidityPool.depositedProperties(address(property)), 1000);
        assertEq(property.balanceOf(address(liquidityPool)), 1000);
    }


}
