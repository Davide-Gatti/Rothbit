// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {IPropertyMintCall} from "./helpers/PropertyMintCall.sol";

import {StdInvariant} from "forge-std/StdInvariant.sol";
import {Test} from "forge-std/Test.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {RealTokens} from "./helpers/RealTokens.sol";
import {Property} from "../src/Tokens/Property.sol";
import {TAG as TAGToken} from "../src/Tokens/TAG.sol";
import {LiquidityPool} from "../verification/legacy/liquidityPool.sol";
import {poolAdmin} from "./helpers/PoolProxy.sol";
import {LiquidityPoolV2} from "./helpers/LiquidityPoolV2.sol";
import {ITransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";


/// @dev Usa esclusivamente contratti reali e API pubbliche; nessuna modifica artificiale dello storage.
contract LiquidityHandler is RealTokens {

    address[3] public users;
    uint public donatedQuote;
    uint public donatedTAG;
    uint public mintedTAG;
    uint public burnedTAG;
    uint public addedValue;
    uint public removedValue;
    uint public successfulDeposits;
    uint public successfulRedemptions;
    uint public rejectedMints;
    uint public successfulRevaluations;
    uint public successfulUpgrades;

    constructor() {
        // Prezzo iniziale TAG diverso da Property: nessuna ipotesi di conversione 1:1.
        deployTokens(2 * INITIAL_SUPPLY);
        users = [alice, bob, carol];
        // Inizializza prima delle conversioni, perché le fee creano riserve TAG.
        initialize();
    }


    function add(uint userSeed, uint amountA, uint amountB) external {
        address user = users[userSeed % 3];
        uint balanceA = quote.balanceOf(user);
        uint balanceB = tag.balanceOf(user);
        if (balanceA == 0 || balanceB == 0) return;
        amountA = bound(amountA, 1, Math.min(balanceA, 1e9));
        amountB = bound(amountB, 1, Math.min(balanceB, 1e9));
        uint total = pool.totalLiquidity();
        uint reserveA = pool.reserveUSDT();
        uint reserveB = pool.reserveTAG();
        if (Math.min(Math.mulDiv(amountA, total, reserveA), Math.mulDiv(amountB, total, reserveB)) == 0) return;
        vm.prank(user);
        pool.addLiquidity(amountA, amountB, 1);
        assertGe(pool.reserveUSDT() * total, reserveA * pool.totalLiquidity());
        assertGe(pool.reserveTAG() * total, reserveB * pool.totalLiquidity());
    }


    function remove(uint userSeed, uint amount) external {
        address user = users[userSeed % 3];
        uint shares = pool.liquidity(user);
        if (shares == 0) return;
        amount = bound(amount, 1, shares);
        uint total = pool.totalLiquidity();
        uint reserveA = pool.reserveUSDT();
        uint reserveB = pool.reserveTAG();
        if (Math.mulDiv(amount, reserveA, total) == 0 || Math.mulDiv(amount, reserveB, total) == 0) return;
        vm.prank(user);
        pool.removeLiquidity(amount, 1, 1);
        assertGe(pool.reserveUSDT() * total, reserveA * pool.totalLiquidity());
        assertGe(pool.reserveTAG() * total, reserveB * pool.totalLiquidity());
    }


    function swap(uint userSeed, uint amount, bool isQuote) external {
        address user = users[userSeed % 3];
        uint reserveIn = isQuote ? pool.reserveUSDT() : pool.reserveTAG();
        uint reserveOut = isQuote ? pool.reserveTAG() : pool.reserveUSDT();
        uint balance = isQuote ? quote.balanceOf(user) : tag.balanceOf(user);
        if (balance == 0) return;
        amount = bound(amount, 1, Math.min(balance, Math.max(1, reserveIn / 10)));
        uint output = amount * 995 * reserveOut / (reserveIn * 1000 + amount * 995);
        uint product = pool.reserveUSDT() * pool.reserveTAG();
        vm.prank(user);
        pool.swap(amount, isQuote, output);
        assertGe(pool.reserveUSDT() * pool.reserveTAG(), product);
    }


    function depositProperty(uint userSeed, uint amount) public {
        address user = users[userSeed % 3];
        uint balance = property.balanceOf(user);
        if (balance == 0) return;
        amount = bound(amount, 1, Math.min(balance, 1e9));
        uint collateral = Math.mulDiv(amount, property.getValue(), property.totalSupply());
        uint created = Math.mulDiv(collateral, tag.totalSupply(), tag.getValue());
        if (created == 0) return;
        uint beforeBalance = tag.balanceOf(user);
        uint previousValue = tag.getValue();
        vm.prank(user);
        pool.propertyToTAG(address(property), amount);
        assertEq(tag.balanceOf(user), beforeBalance + created - created / 500);
        mintedTAG += created;
        addedValue += tag.getValue() - previousValue;
        successfulDeposits++;
    }


    function redeemProperty(uint userSeed, uint amount) public {
        address user = users[userSeed % 3];
        uint deposited = pool.depositedProperties(address(property));
        uint balance = tag.balanceOf(user);
        if (deposited == 0 || balance == 0) return;
        uint availableValue = Math.mulDiv(deposited, property.getValue(), property.totalSupply());
        uint maxTAG = Math.mulDiv(availableValue, tag.totalSupply(), tag.getValue());
        maxTAG = Math.min(Math.min(maxTAG, balance), 1e9);
        if (maxTAG == 0) return;
        amount = bound(amount, 1, maxTAG);
        uint burned = amount - amount / 500;
        uint collateral = Math.mulDiv(burned, tag.getValue(), tag.totalSupply());
        uint output = Math.mulDiv(collateral, property.totalSupply(), property.getValue());
        if (output == 0) return;
        uint beforeProperty = property.balanceOf(user);
        uint previousValue = tag.getValue();
        vm.prank(user);
        pool.TAGtoProperty(address(property), amount, output);
        assertEq(property.balanceOf(user), beforeProperty + output);
        burnedTAG += burned;
        removedValue += previousValue - tag.getValue();
        successfulRedemptions++;
    }


    function donate(uint userSeed, uint amount, bool isQuote) external {
        address user = users[userSeed % 3];
        IERC20 token = isQuote ? IERC20(address(quote)) : IERC20(address(tag));
        uint balance = token.balanceOf(user);
        if (balance == 0) return;
        amount = bound(amount, 1, Math.min(balance, 1e8));
        vm.prank(user);
        assertTrue(token.transfer(address(pool), amount));
        if (isQuote) donatedQuote += amount;
        else donatedTAG += amount;
    }


    function roundTrip(uint userSeed) external {
        address user = users[userSeed % 3];
        uint reserveA = pool.reserveUSDT();
        uint reserveB = pool.reserveTAG();
        uint total = pool.totalLiquidity();
        uint balanceA = quote.balanceOf(user);
        uint balanceB = tag.balanceOf(user);
        if (balanceA < reserveA || balanceB < reserveB) return;
        vm.startPrank(user);
        (,, uint shares) = pool.addLiquidity(reserveA, reserveB, total);
        pool.removeLiquidity(shares, reserveA, reserveB);
        vm.stopPrank();
        assertEq(quote.balanceOf(user), balanceA);
        assertEq(tag.balanceOf(user), balanceB);
        assertEq(pool.reserveUSDT(), reserveA);
        assertEq(pool.reserveTAG(), reserveB);
        assertEq(pool.totalLiquidity(), total);
    }


    function advanceTime(uint elapsed) public {
        vm.warp(block.timestamp + bound(elapsed, 1, 730 days));
    }


    function rejectPropertyMint(uint userSeed, uint amount) public {
        bytes32 before = snapshot(users[userSeed % 3]);
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(users[userSeed % 3], amount);
        assertEq(snapshot(users[userSeed % 3]), before);
        rejectedMints++;
    }


    function revalueProperty(uint value) public {
        if (block.timestamp - property.lastValueUpdate() < 365 days) return;
        uint previousProperty = property.getValue();
        uint minimum = previousProperty / 2 + previousProperty % 2;
        uint maximum = previousProperty > type(uint).max / 2 ? type(uint).max : previousProperty * 2;
        uint supply = property.totalSupply();
        minimum = Math.max(minimum, supply / 2);
        maximum = Math.min(maximum, supply * 2);
        if (minimum > maximum) return;
        uint previous = tag.getValue();
        pool.updatePropertyValue(address(property), bound(value, minimum, maximum));
        uint current = tag.getValue();
        if (current >= previous) addedValue += current - previous;
        else removedValue += previous - current;
        successfulRevaluations++;
    }


    function upgradePool() external {
        if (successfulUpgrades != 0) return;
        bytes32 state = snapshot(alice);
        LiquidityPoolV2 next = new LiquidityPoolV2();
        poolAdmin(address(pool)).upgradeAndCall(
            ITransparentUpgradeableProxy(address(pool)), address(next),
            abi.encodeCall(LiquidityPoolV2.initializeV2, (1))
        );
        assertEq(snapshot(alice), state);
        assertEq(LiquidityPoolV2(address(pool)).upgradeMarker(), 1);
        successfulUpgrades++;
    }


    function rejectUnauthorized(uint userSeed) external {
        address user = users[userSeed % 3];
        bytes32 state = snapshot(user);
        vm.startPrank(user);
        vm.expectRevert("Caller must be pool");
        tag.mint(user, 1);
        vm.expectRevert("Caller must be pool");
        tag.burn(user, 1);
        vm.expectRevert("Caller must be pool");
        tag.updateValue(1);
        vm.expectRevert();
        IPropertyMintCall(address(property)).mint(user, 1);
        vm.expectRevert("Caller must be pool");
        property.updateValue(1);
        vm.stopPrank();
        assertEq(snapshot(user), state);
    }
}


contract LiquidityInvariantTest is StdInvariant, Test {

    LiquidityHandler handler;
    LiquidityPool pool;
    Property quote;
    Property property;
    TAGToken tag;
    uint constant INITIAL_SUPPLY = 21_000_000 * 10**6;

    function setUp() public {
        handler = new LiquidityHandler();
        pool = handler.pool();
        quote = handler.quote();
        property = handler.property();
        tag = handler.tag();
        bytes4[] memory selectors = new bytes4[](12);
        selectors[0] = handler.add.selector;
        selectors[1] = handler.remove.selector;
        selectors[2] = handler.swap.selector;
        selectors[3] = handler.depositProperty.selector;
        selectors[4] = handler.redeemProperty.selector;
        selectors[5] = handler.donate.selector;
        selectors[6] = handler.roundTrip.selector;
        selectors[7] = handler.advanceTime.selector;
        selectors[8] = handler.rejectPropertyMint.selector;
        selectors[9] = handler.revalueProperty.selector;
        selectors[10] = handler.rejectUnauthorized.selector;
        selectors[11] = handler.upgradePool.selector;
        targetSelector(FuzzSelector(address(handler), selectors));
        targetContract(address(handler));
    }


    function assertAccounting() internal view {
        Property backing = handler.backing();
        assertEq(backing.balanceOf(address(pool)), INITIAL_SUPPLY);
        assertEq(pool.depositedProperties(address(backing)), INITIAL_SUPPLY);
        assertEq(backing.getValue(), 2 * INITIAL_SUPPLY);
        uint total = pool.totalLiquidity();
        uint shares = pool.liquidity(address(0));
        assertEq(shares, 1000);
        for (uint i; i < 3; i++) shares += pool.liquidity(handler.users(i));
        assertEq(shares, total);
        assertEq(quote.balanceOf(address(pool)), pool.reserveUSDT() + handler.donatedQuote());
        assertEq(tag.balanceOf(address(pool)), pool.reserveTAG() + handler.donatedTAG());
        assertEq(property.balanceOf(address(pool)), pool.depositedProperties(address(property)));
        assertEq(pool.liquidity(address(handler)), 0);
        assertGe(total, 1000);
        assertGt(pool.reserveUSDT(), 0);
        assertGt(pool.reserveTAG(), 0);

        uint sumQuote = quote.balanceOf(address(handler)) + quote.balanceOf(address(pool));
        uint sumTAG = tag.balanceOf(address(handler)) + tag.balanceOf(address(pool));
        uint sumProperty = property.balanceOf(address(handler)) + property.balanceOf(address(pool));
        for (uint i; i < 3; i++) {
            sumQuote += quote.balanceOf(handler.users(i));
            sumTAG += tag.balanceOf(handler.users(i));
            sumProperty += property.balanceOf(handler.users(i));
        }
        assertEq(sumQuote, quote.totalSupply());
        assertEq(sumTAG, tag.totalSupply());
        assertEq(sumProperty, property.totalSupply());
        assertEq(quote.totalSupply(), INITIAL_SUPPLY);
        assertEq(tag.totalSupply(), INITIAL_SUPPLY + handler.mintedTAG() - handler.burnedTAG());
        assertEq(tag.getValue(), 2 * INITIAL_SUPPLY + handler.addedValue() - handler.removedValue());
        // Valutazione indipendente dello stato effettivo, senza sommare i valori delle operazioni.
        assertEq(tag.getValue(),
            Math.mulDiv(pool.depositedProperties(address(backing)), backing.getValue(), backing.totalSupply())
            + Math.mulDiv(pool.depositedProperties(address(property)), property.getValue(), property.totalSupply())
        );
        assertEq(property.totalSupply(), INITIAL_SUPPLY);
        assertEq(tag.pool(), address(pool));
        assertEq(property.owner(), address(handler));
        assertEq(tag.decimals(), 6);
        assertEq(property.decimals(), 6);
    }


    function invariant_accountingAndCollateral() public view {
        assertAccounting();
    }


    function test_handlerRejectsMintAcrossFiftyYears() public {
        for (uint period = 1; period <= 50; period++) {
            handler.advanceTime(365 days);
            handler.rejectPropertyMint(0, 20_000 * 10**6);
            assertAccounting();
        }
        assertEq(property.totalSupply(), 21_000_000 * 10**6);
        assertEq(handler.rejectedMints(), 50);
        handler.advanceTime(365 days);
        handler.rejectPropertyMint(0, type(uint).max);
        assertEq(handler.rejectedMints(), 51);
        assertAccounting();
    }


    /// @notice Conferma mint rifiutati, rivalutazioni e riscatti riusciti nella stessa sequenza.
    function test_realLifecycle() public {
        handler.depositProperty(0, 1e8);
        handler.upgradePool();
        handler.advanceTime(365 days);
        handler.rejectPropertyMint(1, 20_000 * 10**6);
        handler.revalueProperty(INITIAL_SUPPLY * 2);
        handler.redeemProperty(1, 1e7);
        handler.rejectUnauthorized(2);
        assertEq(handler.successfulDeposits(), 1);
        assertEq(handler.successfulRedemptions(), 1);
        assertEq(handler.rejectedMints(), 1);
        assertEq(handler.successfulRevaluations(), 1);
        assertEq(handler.successfulUpgrades(), 1);
        assertAccounting();
    }
}
