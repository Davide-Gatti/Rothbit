// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Script} from "forge-std/Script.sol";
import {Governance} from "../src/Governance.sol";
import {PropertyFees} from "../src/PropertyFees.sol";
import {Property} from "../src/Tokens/Property.sol";


interface ITestUSD {
    function mint(address wallet, uint amount) external;
    function approve(address spender, uint amount) external returns(bool);
}


/// @notice Prova locale sul primo subentro Sepolia. Nessuna transazione trasmessa.
contract CheckGovernanceFork is Script {

    function run() external {

        require(block.chainid == 11155111, "Sepolia only");
        Governance governance = Governance(vm.envAddress("FORK_GOVERNANCE"));
        PropertyFees fees = governance.fees();
        Property property = Property(address(governance.property()));
        address wallet = vm.envAddress("FORK_CLAIMANT");
        Governance.Authorization memory direct = Governance.Authorization(wallet, 0, "");
        require(governance.mandateStatus() == Governance.Status.Vacant, "Mandate unavailable");

        vm.startPrank(wallet);
        ITestUSD usd = ITestUSD(address(fees.USDT()));
        uint debt = fees.position(wallet).debtUSDT;
        if (debt != 0) {
            usd.mint(wallet, debt);
            usd.approve(address(fees), debt);
            fees.pay(debt);
        }
        governance.claimMandate(governance.deedHash(), direct);
        vm.stopPrank();
        require(governance.activeMandate() == 2 && fees.position(wallet).active, "Claim failed");

        uint supply = property.totalSupply();
        uint free = property.balanceOf(wallet);
        uint deposit = fees.depositedBalance(wallet);
        vm.warp(governance.mandateExpiration());
        governance.syncGovernance();
        require(property.totalSupply() == supply - free, "Burn failed");
        require(property.balanceOf(wallet) == 0 && fees.depositedBalance(wallet) == deposit, "Incorrect expiry");
        require(governance.mandateStatus() == Governance.Status.AwaitingPayment, "Missing paid takeover");
    }
}
