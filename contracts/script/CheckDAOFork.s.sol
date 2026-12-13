// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Script} from "forge-std/Script.sol";
import {AbstractDAO} from "../src/DAO/AbstractDAO.sol";
import {PropertyDAO} from "../src/DAO/PropertyDAO.sol";
import {PropertyFees} from "../src/PropertyFees.sol";
import {Property} from "../src/Tokens/Property.sol";


interface ITestUSD {
    function mint(address wallet, uint amount) external;
    function approve(address spender, uint amount) external returns(bool);
}


/// @notice Prova locale sulla prima elezione Sepolia. Nessuna transazione trasmessa.
contract CheckDAOFork is Script {

    function run() external {

        require(block.chainid == 11155111, "Sepolia only");
        PropertyDAO dao = PropertyDAO(vm.envAddress("FORK_DAO"));
        PropertyFees fees = dao.fees();
        Property property = Property(address(dao.property()));
        address wallet = vm.envAddress("FORK_VOTER");
        bytes[] memory proof = abi.decode(vm.envBytes("FORK_PROOF"), (bytes[]));
        AbstractDAO.Authorization memory direct = AbstractDAO.Authorization(wallet, 0, "");
        AbstractDAO.Consultation memory election = dao.getConsultation(1);
        require(election.snapshotReady && election.closesAt > block.timestamp, "Fork outside first election");

        vm.startPrank(wallet);
        ITestUSD usd = ITestUSD(address(fees.USDT()));
        uint debt = fees.position(wallet).debtUSDT;
        if (debt != 0) {
            usd.mint(wallet, debt);
            usd.approve(address(fees), debt);
            fees.pay(debt);
        }
        dao.nominate(1, dao.deedHash(), direct);
        dao.vote(1, wallet, proof, direct);
        vm.stopPrank();
        require(dao.getConsultation(1).participation == property.totalSupply(), "Snapshot weight mismatch");

        vm.warp(election.closesAt);
        dao.syncDAO();
        require(dao.activeMandate() == 2, "Election failed");

        uint supply = property.totalSupply();
        vm.warp(dao.mandateExpiration());
        dao.syncDAO();
        require(property.totalSupply() == supply * 3 / 4, "Burn failed");
        require(fees.depositedBalance(wallet) == 1_000_000e6, "Unexpected residual custody");
    }
}
