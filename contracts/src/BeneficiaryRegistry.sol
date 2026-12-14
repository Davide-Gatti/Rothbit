// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Property} from "./Tokens/Property.sol";


interface IRegisteredCustody {

    function linkRegistry() external;
}



interface IFeeLending {

    function TAG() external view returns(address);
    function syncFeeLiquidity() external;
    function feeBalanceAt(address wallet, uint timestamp) external view returns(uint balance, uint until);
}



/// @notice Registro condiviso dalle categorie. Due TAG con codice identico condividono il vincolo sul Beneficiario.
contract BeneficiaryRegistry is Ownable {

    constructor(address _owner) Ownable(_owner) {}


    struct Assignment {

        address custody;
        uint endsAt;
    }

    mapping(address => bytes32) public category;
    mapping(bytes32 => mapping(address => Assignment)) private assignments;

    mapping(address => IFeeLending) public lending;
    mapping(address => uint) public linkedAt;

    event Registered(address indexed property, address indexed custody, bytes32 indexed code);
    event LendingLinked(address indexed tag, address indexed pool);
    event Assigned(address indexed custody, address indexed wallet, uint endsAt);
    event Released(address indexed custody, address indexed wallet);



    /// @notice Ammette solo la custodia definitiva di un immobile verificato dal proprietario del registro.
    function register(Property property) external onlyOwner {

        address custody = property.custody();
        require(custody.code.length > 0 && category[custody] == 0, "Invalid custody");
        bytes32 code = keccak256(bytes(property.getTAG()));
        category[custody] = code;
        IRegisteredCustody(custody).linkRegistry();
        emit Registered(address(property), custody, code);
    }



    /// @notice Collega definitivamente il lending al suo token. Lo sconto decorre dal collegamento.
    function linkLending(address tag, IFeeLending pool) external onlyOwner {

        require(tag.code.length > 0 && address(lending[tag]) == address(0) && pool.TAG() == tag, "Invalid lending");
        pool.syncFeeLiquidity();
        (, uint until) = pool.feeBalanceAt(address(this), block.timestamp);
        require(until > block.timestamp, "Invalid history");
        lending[tag] = pool;
        linkedAt[tag] = block.timestamp;
        emit LendingLinked(tag, address(pool));
    }



    function feeBalanceAt(address tag, address wallet, uint timestamp) external view returns(uint balance, uint until) {

        IFeeLending pool = lending[tag];
        if (address(pool) == address(0)) return (0, type(uint).max);
        if (timestamp < linkedAt[tag]) return (0, linkedAt[tag]);
        return pool.feeBalanceAt(wallet, timestamp);
    }



    /// @notice La scadenza libera l'indirizzo anche se la vecchia Governance non è ancora sincronizzata.
    function activeCustody(bytes32 code, address wallet) public view returns(address) {

        Assignment storage current = assignments[code][wallet];
        return current.endsAt > block.timestamp ? current.custody : address(0);
    }



    function assign(address wallet, uint endsAt) external {

        bytes32 code = category[msg.sender];
        require(code != 0 && endsAt > block.timestamp && wallet != address(0), "Invalid assignment");

        address current = activeCustody(code, wallet);
        require(current == address(0) || current == msg.sender, "Beneficiary already assigned");

        assignments[code][wallet] = Assignment(msg.sender, endsAt);
        emit Assigned(msg.sender, wallet, endsAt);
    }



    function release(address wallet) external {

        bytes32 code = category[msg.sender];
        // Una chiusura tardiva non può cancellare un incarico successivo presso un'altra custodia.
        if (assignments[code][wallet].custody != msg.sender) return;
        delete assignments[code][wallet];
        emit Released(msg.sender, wallet);
    }
}
