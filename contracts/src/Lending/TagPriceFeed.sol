// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";



/// @notice Interfaccia dei proxy Chainlink Data Feeds.
interface AggregatorV3Interface {

    function decimals() external view returns(uint8);
    function description() external view returns(string memory);
    function version() external view returns(uint256);

    function getRoundData(uint80 _roundId) external view returns(
        uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound
    );

    function latestRoundData() external view returns(
        uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound
    );
}



contract TagPriceFeed is Ownable2Step, AggregatorV3Interface {

    struct Round {
        int256 price;
        uint timestamp;
    }

    uint8 public constant override decimals = 8;
    uint public constant override version = 1;
    string public override description;

    uint80 private latestRoundId;
    mapping(uint80 => Round) private rounds;

    event PriceUpdated(uint80 indexed roundId, int256 price, uint timestamp);



    constructor(address _owner, string memory _description, int256 _initialPrice) Ownable(_owner) {

        description = _description;
        writePrice(_initialPrice);
    }




    /// @notice Pubblica il prezzo in USD per 1 TAG con 8 decimali.
    function setPrice(int256 _price) external onlyOwner {

        writePrice(_price);
    }




    /// @notice Restituisce il prezzo e il timestamp di pubblicazione del round richiesto.
    function getRoundData(uint80 _roundId) public view override returns(
        uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound
    ) {

        require(_roundId > 0 && _roundId <= latestRoundId, "No data present");

        Round storage round = rounds[_roundId];
        return (_roundId, round.price, round.timestamp, round.timestamp, _roundId);
    }




    /// @notice Restituisce il prezzo e il timestamp dell'ultimo round pubblicato.
    function latestRoundData() external view override returns(
        uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound
    ) {

        return getRoundData(latestRoundId);
    }




    /// @notice Verifica che il prezzo sia positivo, lo salva in un nuovo round ed emette PriceUpdated.
    function writePrice(int256 _price) private {

        require(_price > 0, "Invalid TAG price");

        uint80 roundId = ++latestRoundId;
        rounds[roundId] = Round(_price, block.timestamp);

        emit PriceUpdated(roundId, _price, block.timestamp);
    }
}
