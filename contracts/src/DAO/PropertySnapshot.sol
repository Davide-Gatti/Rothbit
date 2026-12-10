// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {TrieProof} from "@openzeppelin/contracts/utils/cryptography/TrieProof.sol";
import {Memory} from "@openzeppelin/contracts/utils/Memory.sol";
import {RLP} from "@openzeppelin/contracts/utils/RLP.sol";
import {Bytes} from "@openzeppelin/contracts/utils/Bytes.sol";



/// @notice Verifica i dati dello snapshot per il layout ERC-20 delle Property del progetto.
library PropertySnapshot {

    using RLP for bytes;
    using RLP for Memory.Slice;
    using Memory for bytes;
    using Memory for Memory.Slice;
    using Bytes for bytes;

    error InvalidProof();

    uint private constant BALANCES_SLOT = 0;
    uint private constant SUPPLY_SLOT = 2;



    /// @notice Verifica il blocco e l'account Property e restituisce la radice del suo storage.
    function storageRoot(
        bytes32 blockHash,
        uint blockNumber,
        address property,
        bytes32 codeHash,
        bytes calldata header,
        bytes[] calldata accountProof
    ) internal pure returns(bytes32) {

        if (keccak256(header) != blockHash) revert InvalidProof();

        Memory.Slice[] memory fields = bytes(header).decodeList();
        if (fields.length < 15 || fields[8].readUint256() != blockNumber) revert InvalidProof();

        bytes32 stateRoot = readWord(fields[3]);
        bytes memory accountKey = abi.encodePacked(keccak256(abi.encodePacked(property)));
        bytes memory account = TrieProof.traverse(stateRoot, accountKey, accountProof);

        fields = account.decodeList();
        if (fields.length != 4 || readWord(fields[3]) != codeHash) revert InvalidProof();

        return readWord(fields[2]);
    }


    /// @notice Verifica il totale emesso dalla Property nello slot ERC-20 2.
    function supply(bytes32 root, bytes[] calldata proof) internal pure returns(uint) {
        return readStorage(root, bytes32(SUPPLY_SLOT), proof);
    }


    /// @notice Verifica la presenza e il valore del saldo nel mapping ERC-20 allo slot 0.
    function balance(bytes32 root, address wallet, bytes[] calldata proof) internal pure returns(uint) {
        return readStorage(root, keccak256(abi.encode(wallet, BALANCES_SLOT)), proof);
    }


    /// @notice Legge il saldo oppure verifica che nello snapshot il portafoglio avesse saldo zero.
    function balanceOrZero(bytes32 root, address wallet, bytes[] calldata proof) internal pure returns(uint) {

        bytes32 slot = keccak256(abi.encode(wallet, BALANCES_SLOT));
        return readBalanceProof(root, abi.encodePacked(keccak256(abi.encode(slot))).toNibbles(), proof);
    }


    function readBalanceProof(bytes32 root, bytes memory key, bytes[] calldata proof) private pure returns(uint) {

        if (proof.length == 0 || keccak256(proof[0]) != root) revert InvalidProof();

        bytes memory encoded = proof[0];
        Memory.Slice node = encoded.asSlice();
        uint index;
        uint offset;

        while (true) {
            Memory.Slice[] memory fields = node.readList();
            Memory.Slice child;

            if (fields.length == 17) {
                if (offset == key.length) return proofValue(fields[16].readBytes(), index + 1, proof.length);
                child = fields[uint8(key[offset++])];
            } else if (fields.length == 2) {
                bytes memory path = fields[0].readBytes().toNibbles();
                if (path.length == 0 || uint8(path[0]) > 3) revert InvalidProof();

                uint start = uint8(path[0]) & 1 == 0 ? 2 : 1;
                for (uint i = start; i < path.length; i++) {
                    if (offset == key.length || path[i] != key[offset++]) return proofValue("", index + 1, proof.length);
                }
                if (uint8(path[0]) >= 2) {
                    bytes memory value = offset == key.length ? fields[1].readBytes() : bytes("");
                    return proofValue(value, index + 1, proof.length);
                }
                if (path.length <= start) revert InvalidProof();

                child = fields[1];
            } else {
                revert InvalidProof();
            }

            if (uint8(bytes1(child.load(0))) >= 0xc0) {
                node = child;
                if (index + 1 < proof.length && keccak256(proof[index + 1]) == keccak256(child.toBytes())) index++;
            } else {
                bytes memory childHash = child.readBytes();
                if (childHash.length == 0 && fields.length == 17) return proofValue("", index + 1, proof.length);
                if (childHash.length != 32 || ++index >= proof.length) revert InvalidProof();
                if (keccak256(proof[index]) != abi.decode(childHash, (bytes32))) revert InvalidProof();

                encoded = proof[index];
                node = encoded.asSlice();
            }
        }
        revert InvalidProof();
    }


    function proofValue(bytes memory value, uint nodes, uint proofLength) private pure returns(uint) {

        if (nodes != proofLength) revert InvalidProof();
        return value.length == 0 ? 0 : value.decodeUint256();
    }


    /// @notice Legge il valore di uno slot autenticato tramite una prova di inclusione.
    function readStorage(bytes32 root, bytes32 slot, bytes[] calldata proof) private pure returns(uint) {

        bytes memory key = abi.encodePacked(keccak256(abi.encode(slot)));
        return TrieProof.traverse(root, key, proof).decodeUint256();
    }


    /// @notice Legge un campo RLP di esattamente 32 byte.
    function readWord(Memory.Slice field) private pure returns(bytes32) {

        bytes memory value = field.readBytes();
        if (value.length != 32) revert InvalidProof();

        return bytes32(value);
    }
}
