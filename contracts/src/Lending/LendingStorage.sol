// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {OwnableUpgradeable} from "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";


/// @notice Stato condiviso della lending pool, nello stesso ordine della versione originale.
abstract contract LendingStorage is OwnableUpgradeable, ReentrancyGuard {


    // Percentuali in basis point e durata dell’anno usata per gli interessi.
    uint internal constant BPS = 10000;
    uint internal constant YEAR = 365 days;



    // Parametri scelti al deploy: nessun setter amministrativo. Percentuali in basis point: 10000 = 100%.
    struct RiskConfig {

        uint ltv;             // Percentuale massima di prestito sulla garanzia.
        uint threshold;       // Soglia oltre la quale la posizione è liquidabile.
        uint bonus;           // Premio per il liquidatore.
        uint closeFactor;     // Quota massima di debito liquidabile per operazione.
        uint baseRate;        // Tasso annuo di partenza per chi prende in prestito.
        uint optimalUsage;    // Percentuale di utilizzo della riserva oltre la quale cambia la crescita del tasso.
        uint slope1;          // Aumento del tasso annuo passando da utilizzo zero a optimalUsage.
        uint slope2;          // Aumento aggiuntivo del tasso annuo passando da optimalUsage al 100% di utilizzo.
    }


    // lent = cash + borrowed + deficit. Le quote valgono complessivamente lent - deficit.
    struct Reserve {
        
        uint cash;            // Token disponibili per prelievi e prestiti.
        uint lent;            // Crediti lordi, incluso il deficit ancora da coprire.
        uint borrowed;        // Debiti ancora remunerati, inclusi gli interessi.
        uint lendShares;      // Totale delle quote interne che rappresentano i crediti dei lenders nella riserva.
        uint debtShares;      // Totale delle quote interne che rappresentano i debiti degli utenti nella riserva.
        uint deficit;         // Debito rimasto senza garanzia.
        uint updated;         // Timestamp dell’ultimo aggiornamento degli interessi.
    }



    // Storage del proxy: non riordinare o cambiare i tipi negli upgrade.
    address public USDT;
    address public TAG;
    string public poolTAG;

    mapping(address => uint) internal interestRemainder;
    mapping(address => RiskConfig) public risk;
    mapping(address => Reserve) internal reserves;
    mapping(address => mapping(address => uint)) public userLendShares;
    mapping(address => mapping(address => uint)) public userDebtShares;
    
    address public tagPriceFeed;
    uint public tagPriceMaxAge;




    event Supplied(address indexed user, address indexed asset, uint amount);
    event Withdrawn(address indexed user, address indexed asset, uint amount);
    event Borrowed(address indexed user, address indexed asset, uint amount);
    event Repaid(address indexed user, address indexed asset, uint amount);
    event Accrued(address indexed asset, uint interest);
    event Liquidated(address indexed user, address indexed liquidator, address debtAsset, address collateralAsset, uint repaid, uint shares);
    event DeficitRecorded(address indexed user, address indexed asset, uint amount);
    event DeficitCovered(address indexed user, address indexed asset, uint amount);
    event DeficitWrittenOff(address indexed asset, uint amount);
    event ResidualCollateralSeized(address indexed user, address indexed asset, uint shares);
    event ResidualCollateralBurned(address indexed asset, uint shares);
    event TagPriceFeedUpdated(address indexed previousFeed, address indexed feed, uint maxAge);
}
