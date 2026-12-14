// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {LendingFormalFixture, LendingFormalToken} from "./formal/Lending.t.sol";
import {LendingPool} from "../src/Lending/LendingPool.sol";
import {LendingStorage} from "../src/Lending/LendingStorage.sol";


contract LendingInvariantTest is LendingFormalFixture {

    address[4] internal users;
    mapping(address => uint) internal donations;


    function setUp() public override {

        super.setUp();
        users = [LENDER, BORROWER, SECOND_LENDER, address(pool)];
        vm.startPrank(LENDER);
        tag.transfer(SECOND_LENDER, FUNDING * 4);
        usdt.transfer(SECOND_LENDER, FUNDING * 4);
        vm.stopPrank();
        approve(SECOND_LENDER);

        // Due prestiti iniziali in direzioni opposte, anche nelle sequenze brevi.
        open(false, DEBT);
        vm.startPrank(SECOND_LENDER);
        pool.lend(address(usdt), FUNDING);
        pool.borrow(address(tag), DEBT);
        vm.stopPrank();

        bytes4[] memory actions = new bytes4[](1);
        actions[0] = this.step.selector;
        targetContract(address(this));
        targetSelector(FuzzSelector(address(this), actions));
    }


    function step(uint8 action, uint8 caller, bool useTAG, uint32 seed) external {

        address user = users[caller % 3];
        LendingFormalToken token = useTAG ? tag : usdt;
        address asset = address(token);
        uint amount = uint(seed) % FUNDING + 1;
        action %= 10;

        if (action == 0) {

            uint from = vm.getBlockTimestamp();
            uint elapsed = uint(seed) % 4 days;
            uint cash = pool.getReserve(address(tag)).cash;
            vm.warp(from + elapsed);
            uint credited;
            for (uint i; i < users.length; i++) {

                (uint liquid, uint until) = pool.feeBalanceAt(users[i], from);
                (uint current,) = pool.feeBalanceAt(users[i], from + elapsed);
                assert(until > from + elapsed && liquid == current);
                credited += liquid;
            }
            assert(credited <= cash);
            return;
        }
        if (action == 1) {

            feed.setPrice(int(uint(seed) % 500_000_000 + 1));
            return;
        }
        if (action == 2) {

            if (token.balanceOf(user) < amount) return;
            vm.prank(user);
            token.transfer(address(pool), amount);
            donations[asset] += amount;
            return;
        }

        bytes memory data;
        if (action == 3) data = abi.encodeCall(LendingPool.lend, (asset, amount));
        if (action == 4) data = abi.encodeCall(LendingPool.borrow, (asset, amount));
        if (action == 5) data = abi.encodeCall(LendingPool.withdraw, (asset, seed % 2 == 0 ? amount : type(uint).max));
        if (action == 6) data = abi.encodeCall(LendingPool.repay, (asset, seed % 2 == 0 ? amount : type(uint).max));
        if (action == 7) data = abi.encodeCall(LendingPool.coverDeficit, (asset, amount));
        if (action == 8) data = abi.encodeCall(LendingPool.closeInsolventPosition, (user));
        if (action == 9) {

            address collateral = useTAG ? address(usdt) : address(tag);
            address debtor = users[(uint(caller) + 1 + seed % 2) % 3];
            data = abi.encodeCall(LendingPool.liquidate, (debtor, asset, collateral, amount, 0));
        }

        vm.prank(user);
        (bool success, bytes memory reason) = address(pool).call(data);
        if (!success) {

            // Gli importi sono liberi. Accetta solo i rifiuti previsti per questa operazione.
            bytes32 error = keccak256(reason);
            if (action == 3 || action == 6 || action == 7 || action == 9) {
                if (bytes4(reason) == bytes4(keccak256("ERC20InsufficientBalance(address,uint256,uint256)"))) return;
            }
            if (action == 3 && (error == failure("Invalid supply") || error == failure("Supply too small"))) return;
            if (action == 4 && error == failure("Insufficient liquidity")) return;
            if (action == 5 && (error == failure("Invalid withdrawal") || error == failure("Withdraw full balance"))) return;
            if ((action == 4 || action == 5) && (error == failure("Insufficient collateral") || error == failure("Uncovered deficit"))) return;
            if ((action == 6 || action == 9) && (error == failure("Invalid repayment") || error == failure("Repayment too small"))) return;
            if (action == 7 && error == failure("No deficit to cover")) return;
            if (action == 8 && (error == failure("Position solvent") || error == failure("Repayment available"))) return;
            if (action == 9 && (error == failure("Healthy position") || error == failure("Invalid seizure"))) return;
            if ((action == 4 || action == 5 || action >= 8) && error == failure("Stale TAG price")) return;
            assembly ("memory-safe") { revert(add(reason, 32), mload(reason)) }
        }

        if (action == 4) {
            (uint capacity, uint debt,) = pool.accountData(user);
            assert(debt <= capacity);
            assert(pool.getReserve(address(tag)).deficit == 0 && pool.getReserve(address(usdt)).deficit == 0);
        }
    }


    function failure(string memory reason) internal pure returns(bytes32) {

        return keccak256(abi.encodeWithSignature("Error(string)", reason));
    }


    function verifyReserve(LendingFormalToken token) internal view {

        address asset = address(token);
        LendingStorage.Reserve memory reserve = pool.getReserve(asset);
        uint claims;
        uint debts;
        uint lendShares;
        uint debtShares;
        uint wallets;

        for (uint i; i < users.length; i++) {

            address user = users[i];
            claims += pool.depositBalance(user, asset);
            debts += pool.debtBalance(user, asset);
            lendShares += pool.userLendShares(user, asset);
            debtShares += pool.userDebtShares(user, asset);
            wallets += token.balanceOf(user);
        }

        assert(wallets == token.totalSupply());
        assert(reserve.cash + donations[asset] == token.balanceOf(address(pool)));
        assert(reserve.lent == reserve.cash + reserve.borrowed + reserve.deficit);
        assert(reserve.lendShares == lendShares && reserve.debtShares == debtShares);
        assert((debtShares == 0) == (reserve.borrowed == 0));

        // Ogni titolare perde meno di un'unità nei crediti e arrotonda il debito per eccesso.
        uint assets = reserve.lent - reserve.deficit;
        assert(claims <= assets && assets - claims < users.length);
        assert(debts >= reserve.borrowed && debts - reserve.borrowed < users.length);
        assert(pool.supplyRate(asset) <= pool.borrowRate(asset));
    }


    /// forge-config: default.invariant.runs = 64
    /// forge-config: default.invariant.depth = 64
    /// forge-config: default.invariant.fail-on-revert = true
    /// forge-config: security.invariant.runs = 1000
    /// forge-config: security.invariant.depth = 100
    /// forge-config: security.invariant.fail-on-revert = true
    function invariant_cashSharesAndDebt() public view {

        verifyReserve(tag);
        verifyReserve(usdt);
    }
}
