// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.31;

import {Vm} from "forge-std/Vm.sol";
import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PropertySwapBalanceGuard} from "../verification/legacy/PropertySwapBalanceGuard.sol";
import {LiquidityPool} from "../verification/legacy/liquidityPool.sol";


interface FundSwapValue {
    function getValue() external view returns(uint);
    function updateValue(uint value) external;
}


contract FundSwapBatchAccount {

    function execute(address[] calldata targets, bytes[] calldata calls) external {

        for (uint i = 0; i < targets.length; i++) {
            (bool success, bytes memory result) = targets[i].call(calls[i]);
            if (!success) {
                assembly { revert(add(result, 32), mload(result)) }
            }
        }
    }
}


// Esegue solo sul fork locale: nessuna firma o transazione sulla rete pubblica.
contract FundSwapForkTest is Test {

    LiquidityPool internal pool = LiquidityPool(0xb0a5F23C7C748A973203578bF56543751279dd15);
    IERC20 internal usdt = IERC20(0xd077A400968890Eacc75cdc901F0356c943e4fDb);
    IERC20 internal tag = IERC20(0x2c576091649dc83ea0c62F0e13967ea3b53112fB);

    IERC20 internal property = IERC20(0x9C2A46E7eD767C7bb6f7A5fF59a1F044B9f4210f);

    event Swapped(address indexed user, bool indexed isUSDT, uint amountIn, uint amountOut);


    function setUp() public {

        string memory endpoint = vm.envOr("FUND_SWAP_FORK_RPC_URL", string(""));
        if (bytes(endpoint).length == 0) { vm.skip(true); return; }
        vm.createSelectFork(endpoint);
        assertEq(block.chainid, 11155111);
        assertEq(pool.TAG(), address(tag));
        assertEq(pool.USDT(), address(usdt));
        assertEq(pool.poolTAG(), "ITA03A");

        deal(address(usdt), address(this), 10000e6);
        deal(address(tag), address(this), 10000e6);
        usdt.approve(address(pool), 1000e6);
        tag.approve(address(pool), 1000e6);
        pool.addLiquidity(1000e6, 1000e6, 1);
        deal(address(property), address(this), 1000000e6);
        property.approve(address(pool), 1000000e6);
        pool.propertyToTAG(address(property), 1000000e6);
    }


    function test_forkSwapBothDirectionsWithExactAmountsAndEvents() public {

        (uint reserveUSDT, uint reserveTAG) = pool.getReserves();
        uint amountIn = 10123456;
        uint expected = amountIn * 995 * reserveTAG / (reserveUSDT * 1000 + amountIn * 995);
        uint balanceTAG = tag.balanceOf(address(this));
        usdt.approve(address(pool), amountIn);
        vm.expectEmit(true, true, false, true, address(pool));
        emit Swapped(address(this), true, amountIn, expected);
        pool.swap(amountIn, true, expected * 995 / 1000);
        assertEq(tag.balanceOf(address(this)) - balanceTAG, expected);
        assertEq(usdt.allowance(address(this), address(pool)), 0);

        (reserveUSDT, reserveTAG) = pool.getReserves();
        amountIn = expected;
        expected = amountIn * 995 * reserveUSDT / (reserveTAG * 1000 + amountIn * 995);
        uint balanceUSDT = usdt.balanceOf(address(this));
        tag.approve(address(pool), amountIn);
        vm.expectEmit(true, true, false, true, address(pool));
        emit Swapped(address(this), false, amountIn, expected);
        pool.swap(amountIn, false, expected * 995 / 1000);
        assertEq(usdt.balanceOf(address(this)) - balanceUSDT, expected);
        assertEq(tag.allowance(address(this), address(pool)), 0);
    }


    function test_forkRejectsOutputBelowMinimum() public {

        (uint reserveUSDT, uint reserveTAG) = pool.getReserves();
        uint amountIn = 10e6;
        uint expected = amountIn * 995 * reserveTAG / (reserveUSDT * 1000 + amountIn * 995);
        usdt.approve(address(pool), amountIn);
        vm.expectRevert("Insufficient output amount");
        pool.swap(amountIn, true, expected + 1);
    }

    function propertyBatch(bool failRedemption) internal returns(FundSwapBatchAccount account, address[] memory targets,
        bytes[] memory calls, uint boughtTAG, uint redeemTAG, uint expectedProperty) {

        account = new FundSwapBatchAccount();
        deal(address(usdt), address(account), 100e6);
        deal(address(tag), address(account), 123);
        (uint reserveUSDT, uint reserveTAG) = pool.getReserves();
        uint amountIn = 10e6;
        boughtTAG = amountIn * 995 * reserveTAG / (reserveUSDT * 1000 + amountIn * 995);
        redeemTAG = boughtTAG * 995 / 1000;
        uint feeTAG = redeemTAG * 2 / 1000;
        uint collateral = (redeemTAG - feeTAG) * FundSwapValue(address(tag)).getValue() / tag.totalSupply();
        expectedProperty = collateral * property.totalSupply() / FundSwapValue(address(property)).getValue();
        targets = new address[](4);
        calls = new bytes[](4);
        targets[0] = address(usdt);
        calls[0] = abi.encodeCall(IERC20.approve, (address(pool), amountIn));
        targets[1] = address(pool);
        calls[1] = abi.encodeCall(LiquidityPool.swap, (amountIn, true, redeemTAG));
        targets[2] = address(tag);
        calls[2] = abi.encodeCall(IERC20.approve, (address(pool), feeTAG));
        targets[3] = address(pool);
        calls[3] = abi.encodeCall(LiquidityPool.TAGtoProperty, (address(property), redeemTAG,
            failRedemption ? expectedProperty + 1 : expectedProperty * 995 / 1000));
    }


    function test_forkAtomicUSDTtoPropertyKeepsOnlyAdditionalNewTAGAndPreservesOldBalance() public {

        (FundSwapBatchAccount account, address[] memory targets, bytes[] memory calls, uint boughtTAG, uint redeemTAG,
            uint expectedProperty) = propertyBatch(false);
        account.execute(targets, calls);
        assertEq(usdt.balanceOf(address(account)), 90e6);
        assertEq(property.balanceOf(address(account)), expectedProperty);
        assertEq(tag.balanceOf(address(account)), 123 + boughtTAG - redeemTAG);
        assertEq(usdt.allowance(address(account), address(pool)), 0);
        assertEq(tag.allowance(address(account), address(pool)), 0);
    }


    function test_forkFailedPropertyRedemptionRollsBackSwapAndBothApprovals() public {

        (FundSwapBatchAccount account, address[] memory targets, bytes[] memory calls,,,) = propertyBatch(true);
        (uint reserveUSDT, uint reserveTAG) = pool.getReserves();
        vm.expectRevert("Insufficient output amount");
        account.execute(targets, calls);
        assertEq(usdt.balanceOf(address(account)), 100e6);
        assertEq(tag.balanceOf(address(account)), 123);
        assertEq(property.balanceOf(address(account)), 0);
        assertEq(usdt.allowance(address(account), address(pool)), 0);
        assertEq(tag.allowance(address(account), address(pool)), 0);
        (uint afterUSDT, uint afterTAG) = pool.getReserves();
        assertEq(afterUSDT, reserveUSDT);
        assertEq(afterTAG, reserveTAG);
    }


    function propertySaleBatch(bool failOutput) internal returns(FundSwapBatchAccount account, address[] memory targets,
        bytes[] memory calls, uint mintedTAG, uint soldTAG, uint expectedUSDT) {

        account = new FundSwapBatchAccount();
        PropertySwapBalanceGuard guard = new PropertySwapBalanceGuard();
        deal(address(property), address(account), 2000e6);
        deal(address(tag), address(account), 10000e6);
        uint propertyAmount = 1000e6;
        uint collateral = propertyAmount * FundSwapValue(address(property)).getValue() / property.totalSupply();
        uint grossTAG = collateral * tag.totalSupply() / FundSwapValue(address(tag)).getValue();
        uint feeTAG = grossTAG * 2 / 1000;
        mintedTAG = grossTAG - feeTAG;
        soldTAG = mintedTAG * 995 / 1000;
        (uint reserveUSDT, uint reserveTAG) = pool.getReserves();
        expectedUSDT = soldTAG * 995 * reserveUSDT / ((reserveTAG + feeTAG) * 1000 + soldTAG * 995);
        targets = new address[](6);
        calls = new bytes[](6);
        targets[0] = address(guard);
        calls[0] = abi.encodeCall(PropertySwapBalanceGuard.checkpoint, (address(tag)));
        targets[1] = address(property);
        calls[1] = abi.encodeCall(IERC20.approve, (address(pool), propertyAmount));
        targets[2] = address(pool);
        calls[2] = abi.encodeCall(LiquidityPool.propertyToTAG, (address(property), propertyAmount));
        targets[3] = address(guard);
        calls[3] = abi.encodeCall(PropertySwapBalanceGuard.requireIncrease, (address(tag), soldTAG));
        targets[4] = address(tag);
        calls[4] = abi.encodeCall(IERC20.approve, (address(pool), soldTAG));
        targets[5] = address(pool);
        calls[5] = abi.encodeCall(LiquidityPool.swap, (soldTAG, false, failOutput ? expectedUSDT + 1 : expectedUSDT * 995 / 1000));
    }


    function test_forkPropertyToUSDTGuardPreservesPreexistingTAGAndSellsOnlyNewTokens() public {

        (FundSwapBatchAccount account, address[] memory targets, bytes[] memory calls, uint mintedTAG, uint soldTAG,
            uint expectedUSDT) = propertySaleBatch(false);
        uint beforeUSDT = usdt.balanceOf(address(account));
        account.execute(targets, calls);
        assertEq(usdt.balanceOf(address(account)) - beforeUSDT, expectedUSDT);
        assertEq(property.balanceOf(address(account)), 1000e6);
        assertEq(tag.balanceOf(address(account)), 10000e6 + mintedTAG - soldTAG);
        assertEq(property.allowance(address(account), address(pool)), 0);
        assertEq(tag.allowance(address(account), address(pool)), 0);
        assertEq(tag.balanceOf(targets[0]), 0);
    }


    function test_forkLowerMintAfterQuoteCannotSpendExistingTAG() public {

        (FundSwapBatchAccount account, address[] memory targets, bytes[] memory calls,,,) = propertySaleBatch(false);
        uint increasedValue = FundSwapValue(address(tag)).getValue() * 2;
        vm.prank(address(pool));
        FundSwapValue(address(tag)).updateValue(increasedValue);
        (uint beforeUSDT, uint beforeTAG) = pool.getReserves();
        uint supply = tag.totalSupply();
        vm.expectRevert("Insufficient new TAG");
        account.execute(targets, calls);
        assertEq(property.balanceOf(address(account)), 2000e6);
        assertEq(tag.balanceOf(address(account)), 10000e6);
        assertEq(tag.totalSupply(), supply);
        assertEq(FundSwapValue(address(tag)).getValue(), increasedValue);
        (uint afterUSDT, uint afterTAG) = pool.getReserves();
        assertEq(afterUSDT, beforeUSDT);
        assertEq(afterTAG, beforeTAG);
    }


    function test_forkFailedSaleRollsBackPropertyDepositApprovalsAndGuard() public {

        (FundSwapBatchAccount account, address[] memory targets, bytes[] memory calls,,,) = propertySaleBatch(true);
        uint beforeUSDT = usdt.balanceOf(address(account));
        uint beforeDeposited = pool.depositedProperties(address(property));
        vm.expectRevert("Insufficient output amount");
        account.execute(targets, calls);
        assertEq(property.balanceOf(address(account)), 2000e6);
        assertEq(tag.balanceOf(address(account)), 10000e6);
        assertEq(usdt.balanceOf(address(account)), beforeUSDT);
        assertEq(pool.depositedProperties(address(property)), beforeDeposited);
        assertEq(property.allowance(address(account), address(pool)), 0);
        assertEq(tag.allowance(address(account), address(pool)), 0);
        vm.prank(address(account));
        vm.expectRevert("Checkpoint mismatch");
        PropertySwapBalanceGuard(targets[0]).requireIncrease(address(tag), 1);
    }


    // Riusa il guard distribuito e la pool verificata: nessun deployment della funzionalità.
    function propertyLiquidityBatch(uint oldTAG, uint failure) internal returns(
        FundSwapBatchAccount account, address[] memory targets, bytes[] memory calls, uint mintedTAG, uint depositedTAG) {

        account = new FundSwapBatchAccount();
        address guard = 0x67930be33e3024450A8661e9E38882D2139355Ca;
        assertEq(keccak256(guard.code), 0xa89a0bce7f1c9446916276676a7b32fabc15d86685357ef40cad3c0c87637b3a);
        deal(address(property), address(account), 2000e6);
        deal(address(usdt), address(account), 1000e6);
        deal(address(tag), address(account), oldTAG);
        uint maxUSDT;
        uint expectedShares;
        {
            uint collateral = 1000e6 * FundSwapValue(address(property)).getValue() / property.totalSupply();
            uint grossTAG = collateral * tag.totalSupply() / FundSwapValue(address(tag)).getValue();
            uint feeTAG = grossTAG * 2 / 1000;
            mintedTAG = grossTAG - feeTAG;
            depositedTAG = mintedTAG * 995 / 1000;
            (uint reserveUSDT, uint reserveTAG) = pool.getReserves();
            maxUSDT = (depositedTAG * reserveUSDT + reserveTAG + feeTAG - 1) / (reserveTAG + feeTAG);
            expectedShares = depositedTAG * pool.totalLiquidity() / (reserveTAG + feeTAG);
        }
        targets = new address[](7);
        calls = new bytes[](7);
        targets[0] = guard;
        calls[0] = abi.encodeCall(PropertySwapBalanceGuard.checkpoint, (address(tag)));
        targets[1] = address(property);
        calls[1] = abi.encodeCall(IERC20.approve, (address(pool), 1000e6));
        targets[2] = address(pool);
        calls[2] = abi.encodeCall(LiquidityPool.propertyToTAG, (address(property), 1000e6));
        targets[3] = guard;
        calls[3] = abi.encodeCall(PropertySwapBalanceGuard.requireIncrease, (address(tag), failure == 1 ? mintedTAG + 1 : depositedTAG));
        targets[4] = address(usdt);
        calls[4] = abi.encodeCall(IERC20.approve, (address(pool), maxUSDT));
        targets[5] = address(tag);
        calls[5] = abi.encodeCall(IERC20.approve, (address(pool), depositedTAG));
        targets[6] = address(pool);
        calls[6] = abi.encodeCall(LiquidityPool.addLiquidity, (maxUSDT, depositedTAG, failure == 2 ? expectedShares + 1 : expectedShares * 995 / 1000));
    }


    function test_forkPropertyLiquidityAtomicWithZeroTAGAndPreservesExistingTAG() public {

        for (uint i = 0; i < 2; i++) {
            uint oldTAG = i == 0 ? 0 : 10000e6;
            (FundSwapBatchAccount account, address[] memory targets, bytes[] memory calls, uint mintedTAG,
                uint depositedTAG) = propertyLiquidityBatch(oldTAG, 0);
            vm.recordLogs();
            account.execute(targets, calls);
            Vm.Log[] memory logs = vm.getRecordedLogs();
            uint order;
            for (uint j = 0; j < logs.length; j++) {
                if (logs[j].emitter == address(pool) && logs[j].topics[0] == keccak256("PropertyConvertedToTAG(address,address,uint256,uint256,uint256)")) {
                    assertEq(order, 0); order = 1;
                } else if (logs[j].emitter == targets[0] && logs[j].topics[0] == keccak256("BalanceIncreaseChecked(address,address,uint256,uint256,uint256)")) {
                    assertEq(order, 1); order = 2;
                } else if (logs[j].emitter == address(pool) && logs[j].topics[0] == keccak256("LiquidityAdded(address,uint256,uint256,uint256)")) {
                    assertEq(order, 2); order = 3;
                    (uint usedUSDT, uint usedTAG, uint shares) = abi.decode(logs[j].data, (uint, uint, uint));
                    assertGt(shares, 0);
                    assertLe(usedTAG, depositedTAG);
                    assertEq(tag.balanceOf(address(account)), oldTAG + mintedTAG - usedTAG);
                    assertEq(usdt.balanceOf(address(account)), 1000e6 - usedUSDT);
                }
            }
            assertEq(order, 3);
            assertEq(property.balanceOf(address(account)), 1000e6);
            assertGt(pool.liquidity(address(account)), 0);
        }
    }


    function test_forkPropertyLiquidityGuardAndDepositFailureRollBackEverything() public {

        for (uint i = 0; i < 2; i++) {
            (FundSwapBatchAccount account, address[] memory targets, bytes[] memory calls,,) = propertyLiquidityBatch(10000e6, i + 1);
            (uint beforeUSDT, uint beforeTAG) = pool.getReserves();
            uint supply = tag.totalSupply();
            uint value = FundSwapValue(address(tag)).getValue();
            uint deposited = pool.depositedProperties(address(property));
            vm.expectRevert(i == 0 ? bytes("Insufficient new TAG") : bytes("Insufficient liquidity minted"));
            account.execute(targets, calls);
            assertEq(property.balanceOf(address(account)), 2000e6);
            assertEq(usdt.balanceOf(address(account)), 1000e6);
            assertEq(tag.balanceOf(address(account)), 10000e6);
            assertEq(tag.totalSupply(), supply);
            assertEq(FundSwapValue(address(tag)).getValue(), value);
            assertEq(pool.depositedProperties(address(property)), deposited);
            assertEq(pool.liquidity(address(account)), 0);
            assertEq(property.allowance(address(account), address(pool)), 0);
            assertEq(usdt.allowance(address(account), address(pool)), 0);
            assertEq(tag.allowance(address(account), address(pool)), 0);
            (uint afterUSDT, uint afterTAG) = pool.getReserves();
            assertEq(afterUSDT, beforeUSDT); assertEq(afterTAG, beforeTAG);
            vm.prank(address(account));
            vm.expectRevert("Checkpoint mismatch");
            PropertySwapBalanceGuard(targets[0]).requireIncrease(address(tag), 1);
        }
    }

}
