// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {deployPool} from "../helpers/PoolProxy.sol";

// Solo fault injection: comportamenti non esposti dai token Property e TAG reali.

import {LiquidityPool} from "../../verification/legacy/liquidityPool.sol";
import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";


/// @dev Token di test: mint e valore sono liberi solo per costruire gli scenari.
contract LiquidityToken is ERC20 {

    address public pool;
    uint public value;
    uint public inputMode;
    uint public outputMode;
    uint public mintMode;
    uint public burnMode;
    uint8 immutable tokenDecimals;
    address callback;
    bytes callbackData;

    constructor(uint8 _decimals) ERC20("Test token", "TEST") {
        tokenDecimals = _decimals;
    }

    function decimals() public view override returns(uint8) { return tokenDecimals; }
    function getTAG() external pure returns(string memory) { return "ITA03A"; }
    function getValue() external view returns(uint) { return value; }
    function setPool(address _pool) external { pool = _pool; }
    function updateValue(uint amount) external { value = amount; runCallback(); }
    function setModes(uint _input, uint _output) external { inputMode = _input; outputMode = _output; }
    function setSupplyModes(uint _mint, uint _burn) external { mintMode = _mint; burnMode = _burn; }

    function setCallback(address target, bytes memory data) external {
        callback = target;
        callbackData = data;
    }

    function mint(address to, uint amount) external {
        if (mintMode != 1) _mint(to, amount);
        if (mintMode == 2) _mint(address(0xBEEF), 1);
        runCallback();
    }

    function burn(address from, uint amount) external {
        if (burnMode != 1) _burn(from, amount);
        if (burnMode == 2) _mint(address(0xBEEF), 1);
        runCallback();
    }

    function runCallback() internal {
        if (callback != address(0)) {
            (bool success, bytes memory result) = callback.call(callbackData);
            if (!success) {
                assembly { revert(add(result, 32), mload(result)) }
            }
        }
    }

    // 1: false, 2: revert, 3: ricezione incompleta, 4: addebito extra, 5: ritorno vuoto.
    function finishTransfer(address from, address to, uint amount, uint mode) internal returns(bool) {
        if (mode == 1) return false;
        require(mode != 2, "Token transfer failed");
        if (mode == 3 && amount > 0) _burn(to, 1);
        if (mode == 4 && amount > 0) _burn(from, 1);
        runCallback();
        if (mode == 5) {
            assembly { return(0, 0) }
        }
        return true;
    }

    function transfer(address to, uint amount) public override returns(bool) {
        super.transfer(to, amount);
        return finishTransfer(msg.sender, to, amount, outputMode);
    }

    function transferFrom(address from, address to, uint amount) public override returns(bool) {
        super.transferFrom(from, to, amount);
        return finishTransfer(from, to, amount, inputMode);
    }
}


contract LiquidityOperationsAdversarialTest is Test {

    LiquidityPool pool;
    LiquidityToken USDT;
    LiquidityToken TAG;
    LiquidityToken property;
    address alice = address(0xA11CE);
    address bob = address(0xB0B);

    event LiquidityAdded(address indexed user, uint amountUSDT, uint amountTAG, uint liquidityAmount);
    event LiquidityRemoved(address indexed user, uint amountUSDT, uint amountTAG, uint liquidityAmount);
    event Swapped(address indexed user, bool indexed isUSDT, uint amountIn, uint amountOut);
    event PropertyConvertedToTAG(address indexed user, address indexed property, uint propertyAmount, uint tagAmount, uint feeTAG);
    event TAGConvertedToProperty(address indexed user, address indexed property, uint tagAmount, uint propertyAmount, uint feeTAG);

    function setUp() public {
        USDT = new LiquidityToken(6);
        TAG = new LiquidityToken(18);
        property = new LiquidityToken(18);
        pool = deployPool(address(USDT), address(TAG), address(this));
        fund(alice);
        fund(bob);
        pool.addAllowedProperty(address(property));
        property.setPool(address(pool));
        property.mint(alice, 1e24);
        property.updateValue(1e24);
        TAG.updateValue(TAG.totalSupply());
        vm.prank(alice);
        property.approve(address(pool), type(uint).max);
    }

    function fund(address user) internal {
        USDT.mint(user, 1e30);
        TAG.mint(user, 1e30);
        vm.startPrank(user);
        USDT.approve(address(pool), type(uint).max);
        TAG.approve(address(pool), type(uint).max);
        vm.stopPrank();
    }

    function initialize() internal {
        vm.prank(alice);
        pool.addLiquidity(1e12, 1e12, 1e12 - 1000);
    }

    function snapshot(address user) internal view returns(bytes32) {
        return keccak256(abi.encode(
            pool.reserveUSDT(), pool.reserveTAG(), pool.totalLiquidity(),
            pool.liquidity(user), pool.liquidity(address(0)),
            keccak256(abi.encode(USDT.balanceOf(user), TAG.balanceOf(user),
            USDT.balanceOf(address(pool)), TAG.balanceOf(address(pool)),
            USDT.allowance(user, address(pool)), TAG.allowance(user, address(pool)),
            USDT.totalSupply(), TAG.totalSupply()))
        ));
    }


    function test_transferFailuresRollback(uint8 mode, bool isUSDT, bool removing, bool initialized) public {
        mode = uint8(bound(mode, 1, 4));
        if (initialized || removing) initialize();
        LiquidityToken token = isUSDT ? USDT : TAG;
        token.setModes(removing ? 0 : mode, removing ? mode : 0);
        bytes32 state = snapshot(alice);
        vm.startPrank(alice);
        vm.expectRevert();
        if (removing) pool.removeLiquidity(10000, 1, 1);
        else pool.addLiquidity(10000, 10000, 1);
        vm.stopPrank();
        assertEq(snapshot(alice), state);
    }

    function test_emptyReturn(bool isUSDT) public {
        (isUSDT ? USDT : TAG).setModes(5, 5);
        initialize();
        vm.prank(alice);
        pool.removeLiquidity(10000, 10000, 10000);
        assertEq(pool.reserveUSDT(), USDT.balanceOf(address(pool)));
        assertEq(pool.reserveTAG(), TAG.balanceOf(address(pool)));
    }


    function test_missingBacking(bool isUSDT, bool removing) public {
        initialize();
        (isUSDT ? USDT : TAG).burn(address(pool), 1);
        bytes32 state = snapshot(alice);
        vm.startPrank(alice);
        vm.expectRevert(isUSDT ? bytes("Insufficient USDT backing") : bytes("Insufficient TAG backing"));
        if (removing) pool.removeLiquidity(10000, 0, 0);
        else pool.addLiquidity(10000, 10000, 1);
        vm.stopPrank();
        assertEq(snapshot(alice), state);
    }


    function collectInitialFee() internal {
        initialize();
        vm.prank(alice);
        pool.propertyToTAG(address(property), 10000);
        assertEq(pool.reserveTAG(), 1e12 + 20);
    }

    function reentrantCall(uint target) internal view returns(bytes memory) {
        if (target == 0) return abi.encodeCall(pool.addLiquidity, (2000, 2000, 1));
        if (target == 1) return abi.encodeCall(pool.removeLiquidity, (1, 0, 0));
        if (target == 2) return abi.encodeCall(pool.swap, (1, true, 0));
        if (target == 3) return abi.encodeCall(pool.propertyToTAG, (address(property), 1));
        if (target == 4) return abi.encodeCall(pool.TAGtoProperty, (address(property), 1, 0));
        return abi.encodeCall(pool.swap, (1, true, 0));
    }

    function test_reentrancyAllDirections(uint8 source, uint8 target, bool isUSDT) public {
        source = uint8(bound(source, 0, 4));
        target = uint8(bound(target, 0, 4));
        initialize();
        if (source >= 3) {
            vm.prank(alice);
            pool.propertyToTAG(address(property), 10000);
        }
        LiquidityToken token = source >= 3 ? TAG : (isUSDT ? USDT : TAG);
        token.setCallback(address(pool), reentrantCall(target));
        bytes32 state = snapshot(alice);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSignature("ReentrancyGuardReentrantCall()"));
        if (source == 0) pool.addLiquidity(2000, 2000, 1);
        if (source == 1) pool.removeLiquidity(2000, 1, 1);
        if (source == 2) pool.swap(2000, isUSDT, 1);
        if (source == 3) pool.propertyToTAG(address(property), 10000);
        if (source == 4) pool.TAGtoProperty(address(property), 1000, 1);
        vm.stopPrank();
        assertEq(snapshot(alice), state);
    }

    function test_inexactMintAndBurn(uint8 mode, bool burning) public {
        mode = uint8(bound(mode, 1, 2));
        collectInitialFee();
        TAG.setSupplyModes(burning ? 0 : mode, burning ? mode : 0);
        bytes32 state = snapshot(alice);
        uint collateral = pool.depositedProperties(address(property));
        uint propertyBalance = property.balanceOf(alice);
        uint value = TAG.value();
        vm.startPrank(alice);
        vm.expectRevert();
        if (burning) pool.TAGtoProperty(address(property), 1000, 1);
        else pool.propertyToTAG(address(property), 10000);
        vm.stopPrank();
        assertEq(snapshot(alice), state);
        assertEq(pool.depositedProperties(address(property)), collateral);
        assertEq(property.balanceOf(alice), propertyBalance);
        assertEq(TAG.value(), value);
    }

    function test_swapRejectsInexactTransfers(uint8 mode, bool input, bool isUSDT) public {
        mode = uint8(bound(mode, 3, 4));
        initialize();
        LiquidityToken token = input ? (isUSDT ? USDT : TAG) : (isUSDT ? TAG : USDT);
        token.setModes(input ? mode : 0, input ? 0 : mode);
        bytes32 state = snapshot(alice);
        vm.prank(alice);
        vm.expectRevert();
        pool.swap(10000, isUSDT, 1);
        assertEq(snapshot(alice), state);
    }

    function test_conversionRejectsInexactFee(uint8 mode) public {
        mode = uint8(bound(mode, 3, 4));
        collectInitialFee();
        TAG.setModes(mode, 0);
        bytes32 state = snapshot(alice);
        vm.prank(alice);
        vm.expectRevert();
        pool.TAGtoProperty(address(property), 1000, 1);
        assertEq(snapshot(alice), state);
        assertEq(pool.depositedProperties(address(property)), 10000);
    }


    function test_feeMintFailureRollsBack() public {
        // Il mint all'utente riesce, ma quello della fee dichiara successo senza creare TAG.
        vm.mockCall(address(TAG), abi.encodeCall(TAG.mint, (address(pool), 20)), bytes(""));
        bytes32 state = snapshot(alice);
        vm.prank(alice);
        vm.expectRevert("Unexpected TAG mint");
        pool.propertyToTAG(address(property), 10000);
        assertEq(snapshot(alice), state);
        assertEq(pool.depositedProperties(address(property)), 0);
        assertEq(property.balanceOf(alice), 1e24);
    }

    function propertySnapshot() internal view returns(bytes32) {
        return keccak256(abi.encode(
            property.balanceOf(alice), property.balanceOf(address(pool)), property.totalSupply(),
            property.allowance(alice, address(pool)), pool.depositedProperties(address(property)),
            property.value(), TAG.value()
        ));
    }

    function runReserveOperation(uint operation) internal {
        vm.prank(alice);
        if (operation == 0) pool.swap(1000, true, 1);
        else if (operation == 1) pool.swap(1000, false, 1);
        else if (operation == 2) pool.propertyToTAG(address(property), 1000);
        else pool.TAGtoProperty(address(property), 1000, 1);
    }

    /// @notice Verifica anche deficit coperti dalle riserve LP ma non dalle commissioni owner.
    function test_operationsRejectMissingBacking(uint8 operation, bool isUSDT) public {
        operation = uint8(bound(operation, 0, 3));
        initialize();
        if (operation >= 2) {
            vm.prank(alice);
            pool.propertyToTAG(address(property), 10000);
        }
        LiquidityToken token = isUSDT ? USDT : TAG;
        uint deficit = 1;
        token.burn(address(pool), deficit);
        bytes32 state = snapshot(alice);
        bytes32 propertyState = propertySnapshot();

        vm.expectRevert(address(token) == address(USDT) ? bytes("Insufficient USDT backing") : bytes("Insufficient TAG backing"));
        runReserveOperation(operation);

        assertEq(snapshot(alice), state);
        assertEq(propertySnapshot(), propertyState);
    }

    /// @notice Un callback altera un altro saldo dopo l'avvio: solo il controllo finale lo rileva.
    function test_finalCheckRejectsCallbackDeficit(uint8 operation, bool isUSDT) public {
        operation = uint8(bound(operation, 0, 3));
        initialize();
        if (operation >= 2) {
            vm.prank(alice);
            pool.propertyToTAG(address(property), 10000);
        }
        LiquidityToken callbackToken = operation < 2 ? (operation == 0 ? USDT : TAG) : property;
        LiquidityToken damagedToken = operation < 2 ? (operation == 0 ? TAG : USDT) : (isUSDT ? USDT : TAG);
        callbackToken.setCallback(address(damagedToken), abi.encodeCall(damagedToken.burn, (address(pool), 1)));
        bytes32 state = snapshot(alice);
        bytes32 propertyState = propertySnapshot();

        vm.expectRevert(address(damagedToken) == address(USDT) ? bytes("Insufficient USDT backing") : bytes("Insufficient TAG backing"));
        runReserveOperation(operation);

        assertEq(snapshot(alice), state);
        assertEq(propertySnapshot(), propertyState);

        // Gli stessi importi riescono quando il callback non sottrae fondi al pool.
        callbackToken.setCallback(address(0), bytes(""));
        runReserveOperation(operation);
        assertEq(USDT.balanceOf(address(pool)), pool.reserveUSDT());
        assertEq(TAG.balanceOf(address(pool)), pool.reserveTAG());
    }


}
