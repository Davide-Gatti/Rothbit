// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {AbstractDAO} from "./AbstractDAO.sol";
import {PropertySnapshot} from "./Snapshot.sol";
import {PropertyFees} from "../PropertyFees.sol";



/// @notice Collega i mandati alla custodia e attribuisce i Property depositati al loro portafoglio.
contract PropertyDAO is AbstractDAO {

    PropertyFees public fees;





    /// @notice Inizializza il proxy DAO e verifica che la custodia sia associata alla stessa Property.
    function initialize(

        address _property,
        bytes32 _deedHash,
        string calldata _deedReference,
        address _fees,
        address _designationRegistrar

    ) external override initializer {

        __AbstractDAO_init(_property, _deedHash, _deedReference, _fees, _designationRegistrar);
        fees = PropertyFees(_fees);
        require(address(fees.property()) == _property, "Fees Property mismatch");
    }






    /// @notice Verifica l'idoneità del portafoglio ed esclude il contratto di custodia dalla partecipazione alla DAO.
    function eligibleWallet(address wallet) internal view override returns(bool) {

        return super.eligibleWallet(wallet) && wallet != address(fees);
    }



    /// @notice Somma i Property nel wallet e quelli attribuiti allo stesso wallet in custodia.
    function heldBalance(address wallet) internal view override returns(uint) {

        return property.balanceOf(wallet) + fees.depositedBalance(wallet);
    }






    /// @notice Calcola il peso del voto sommando saldo del wallet e deposito allo stesso blocco di riferimento.
    /// @dev Verifica la prova del saldo diretto anche quando il portafoglio ha depositato tutti i suoi Property.
    function votingWeight(

        Consultation storage consultation, address wallet, bytes[] calldata balanceProof

    ) internal view override returns(uint) {

        uint walletBalance = PropertySnapshot.balanceOrZero(consultation.snapshotStorageRoot, wallet, balanceProof);
        return walletBalance + fees.depositedAt(wallet, consultation.snapshotBlock);
    }






    /// @notice Verifica il collegamento alla custodia e i requisiti finanziari del nuovo Beneficiario.
    function canStartMandate(address wallet) internal view override returns(bool) {

        return fees.dao() == address(this) && fees.canStartMandate(wallet);
    }



    /// @notice Avvia la maturazione delle commissioni per il nuovo Beneficiario.
    function onMandateStarted(address wallet) internal override {

        fees.startMandate(wallet, mandateExpiration());
    }



    /// @notice Chiude il mandato nella custodia nello stesso blocco.
    function onMandateEnded(address wallet) internal override {

        fees.endMandate(wallet);
    }


    function onRenewal(address wallet, uint expiration, uint maxUSDT) internal override {

        fees.renew(wallet, expiration, maxUSDT);
    }


    function onTransfer(address from, address to, uint expiration, bool inherited, uint maxUSDT) internal override {

        fees.moveMandate(from, to, expiration, inherited, maxUSDT);
    }


    function onExpired(address wallet) internal override {

        fees.expire(wallet);
    }
}
