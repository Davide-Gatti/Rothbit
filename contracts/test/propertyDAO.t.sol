// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {TrieProof} from "@openzeppelin/contracts/utils/cryptography/TrieProof.sol";
import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {Test} from "forge-std/Test.sol";
import {Property} from "../src/Tokens/Property.sol";
import {AbstractDAO, IPropertySuspension} from "../src/DAO/AbstractDAO.sol";
import {PropertySnapshot} from "../src/DAO/Snapshot.sol";



contract DAOPoolFixture {

    function allowedProperties(address) external pure returns(bool) { return true; }
    function poolTAG() external pure returns(string memory) { return "ITA03A"; }
}


contract DAOWalletFixture {

    function isValidSignature(bytes32 digest, bytes calldata signature) external pure returns(bytes4) {
        return keccak256(signature) == keccak256(abi.encode(digest)) ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
    }
}



contract DAOSuspensionFixture is IPropertySuspension {

    mapping(address => mapping(address => mapping(uint => Status))) private history;

    function setStatus(address property, address wallet, uint timestamp, Status status) external {
        history[property][wallet][timestamp] = status;
    }

    function statusAt(address property, address wallet, uint timestamp) external view returns(Status) {
        return history[property][wallet][timestamp];
    }
}



contract AbstractDAOFixture is AbstractDAO {}



contract PropertyDAOTest is Test {

    uint constant UNIT = 10**6;
    bytes32 constant DEED = keccak256("Atto");

    Property property;
    AbstractDAO dao;
    DAOSuspensionFixture suspension;

    address alice = vm.addr(101);
    address bob;
    address carol;
    address pool;

    uint usedBranches;
    bytes header;
    bytes rootBranch;
    bytes accountLeaf;
    mapping(uint => bytes) slotLeaves;



    function setUp() public {

        uint supplyBranch = branchIndex(storageKey(2));
        uint aliceBranch = branchIndex(storageKey(balanceSlot(alice)));
        assertNotEq(supplyBranch, aliceBranch);
        usedBranches = (1 << supplyBranch) | (1 << aliceBranch);

        // Indirizzi distinti nei primi nibble per costruire un trie di prova leggibile.
        address fixturePool = walletWithNewBranch(1000);
        vm.etch(fixturePool, type(DAOPoolFixture).runtimeCode);
        property = new Property("Property", "PROP", "ITA03A", address(this), address(this), 1);
        property.setPool(fixturePool);
        pool = fixturePool;

        bob = walletWithNewBranch(2000);
        carol = walletWithNewBranch(3000);
        vm.etch(carol, type(DAOWalletFixture).runtimeCode);

        property.transfer(alice, 5_250_000 * UNIT);
        property.transfer(bob, 5_250_000 * UNIT);
        property.transfer(carol, 5_250_000 * UNIT);
        property.transfer(pool, 5_250_000 * UNIT);

        suspension = new DAOSuspensionFixture();
        dao = deployDAO(address(property), address(this));
        installAndResignInitialBeneficiary(bob);
    }



    function test_registrarMayRecordProprietorAsBeneficiaryWhoAcceptsDeed() public {

        dao = deployDAO(address(property), address(this));
        assertEq(dao.activeMandate(), 0);
        dao.syncDAO();
        assertEq(dao.consultationCount(), 0);

        vm.expectRevert("Only registrar may record designation");
        vm.prank(alice);
        dao.registerInitialDesignation(alice);

        dao.registerInitialDesignation(alice);
        assertEq(dao.activeMandate(), 0);

        vm.expectRevert("Deed mismatch");
        vm.prank(alice);
        dao.acceptInitialMandate(1, bytes32(uint(1)), direct(alice));

        vm.prank(alice);
        dao.acceptInitialMandate(1, DEED, direct(alice));

        (address beneficiary,,) = dao.mandates(1);
        assertEq(beneficiary, alice);
        assertEq(dao.activeMandate(), 1);
        assertEq(dao.consultationCount(), 0);

        dao.syncDAO();
        assertEq(dao.consultationCount(), 0);
    }


    function test_onlyRegistrarMayRecordDesignationOnlyForFirstMandate() public {

        dao = deployDAO(address(property), address(this));

        vm.expectRevert("Only registrar may record designation");
        vm.prank(bob);
        dao.registerInitialDesignation(bob);

        dao.registerInitialDesignation(bob);

        vm.expectRevert("Wallet not designated");
        vm.prank(alice);
        dao.acceptInitialMandate(1, DEED, direct(alice));

        installAndResignInitialBeneficiary(bob);

        vm.expectRevert("Initial mandate already installed");
        dao.registerInitialDesignation(alice);

        uint designation = dao.designationNumber();
        vm.expectRevert("Initial mandate already installed");
        vm.prank(bob);
        dao.acceptInitialMandate(designation, DEED, direct(bob));

        openConsultation();
        assertEq(dao.consultationCount(), 1);
    }


    function test_initialDesigneeMustMeetMinimumAndUseCurrentDesignation() public {

        dao = deployDAO(address(property), address(this));

        vm.prank(bob);
        property.transfer(pool, 1);

        dao.registerInitialDesignation(bob);
        vm.expectRevert("Candidate balance below minimum");
        vm.prank(bob);
        dao.acceptInitialMandate(1, DEED, direct(bob));

        dao.registerInitialDesignation(address(0));
        vm.expectRevert("Designation unavailable");
        vm.prank(bob);
        dao.acceptInitialMandate(1, DEED, direct(bob));

        dao.registerInitialDesignation(carol);

        uint deadline = block.timestamp + 1 days;
        bytes32 digest = authorizationDigest(carol, AbstractDAO.Action.AcceptInitialMandate, 3, DEED, deadline);
        AbstractDAO.Authorization memory auth = AbstractDAO.Authorization(carol, deadline, abi.encode(digest));

        dao.acceptInitialMandate(3, DEED, auth);

        (address beneficiary,,) = dao.mandates(1);
        assertEq(beneficiary, carol);
    }


    function test_snapshotQuorumAndLateTransfers() public {

        openConsultation();
        AbstractDAO.Consultation memory consultation = dao.getConsultation(1);
        assertEq(consultation.eligibleWeight, 21_000_000 * UNIT);
        assertEq(consultation.snapshotBlock, block.number - 1);

        vm.prank(bob);
        property.transfer(pool, 1_000_000 * UNIT);

        castVote(1, alice, alice);
        castVote(1, bob, alice);

        (, uint weight) = dao.ballots(1, bob);
        assertEq(weight, 5_250_000 * UNIT);

        vm.warp(consultation.closesAt + 1);
        assertEq(uint(dao.recordOutcome(1)), uint(AbstractDAO.Outcome.Elected));
    }


    function test_threeWayTieUsesLastVoteInSameBlock() public {

        openConsultation();
        nominate(1, bob);
        nominate(1, carol);

        castVote(1, alice, alice);
        castVote(1, bob, bob);
        castVote(1, carol, carol);

        closeVoting(1);
        assertEq(uint(dao.recordOutcome(1)), uint(AbstractDAO.Outcome.Elected));
        (address beneficiary,,) = dao.mandates(2);
        assertEq(beneficiary, carol);
    }


    function test_winnerMustStillMeetMinimum() public {

        openConsultation();
        castVote(1, alice, alice);
        castVote(1, bob, alice);

        vm.prank(alice);
        property.transfer(pool, 1);

        closeVoting(1);
        assertEq(uint(dao.recordOutcome(1)), uint(AbstractDAO.Outcome.CandidateBelowMinimum));
        assertEq(dao.activeMandate(), 0);
    }


    function test_exactQuorumAndNoElectionDuringMandate() public {

        openConsultation();
        castVote(1, alice, alice);
        castVote(1, bob, alice);

        AbstractDAO.Consultation memory consultation = dao.getConsultation(1);
        assertEq(consultation.participation * 2, consultation.eligibleWeight);

        vm.warp(consultation.closesAt);
        vm.expectRevert("Voting closed");
        vm.prank(carol);
        dao.vote(1, alice, proof(balanceSlot(carol)), direct(carol));

        dao.syncDAO();
        assertEq(dao.activeMandate(), 2);
        dao.syncDAO();
        assertEq(dao.consultationCount(), 1);
    }


    function test_thresholdsAndNoQuorum() public {

        vm.prank(alice);
        property.transfer(pool, 4_250_000 * UNIT + 1);
        buildSnapshot();
        vm.prank(address(998));
        dao.syncDAO();
        vm.expectRevert("Candidate balance below minimum");
        nominate(1, alice);
        bindSnapshot(1);

        nominate(1, carol);
        castVote(1, alice, carol);
        closeVoting(1);
        assertEq(uint(dao.recordOutcome(1)), uint(AbstractDAO.Outcome.NoQuorum));
        assertEq(dao.activeMandate(), 0);
    }


    function test_snapshotMustMatchRecordedBlockAndBeAvailableBeforeCounting() public {

        buildSnapshot();
        vm.prank(alice);
        dao.syncDAO();

        bytes[] memory accountProof = new bytes[](1);
        accountProof[0] = accountLeaf;
        bytes[] memory supplyProof = proof(2);
        bytes memory wrongHeader = bytes.concat(header, hex"80");

        vm.expectRevert(PropertySnapshot.InvalidProof.selector);
        dao.recordSnapshot(1, wrongHeader, accountProof, supplyProof);

        closeVoting(1);

        assertEq(uint(dao.recordOutcome(1)), uint(AbstractDAO.Outcome.TechnicallyInvalid));
        vm.expectRevert("Snapshot unavailable");
        bindSnapshot(1);
    }


    function test_noCandidatesRetryAfterThirtyDays() public {

        buildSnapshot();
        dao.syncDAO();
        bindSnapshot(1);
        closeVoting(1);
        dao.syncDAO();
        uint next = dao.nextElectionAt();
        assertEq(next, dao.getConsultation(1).closesAt + 30 days);
        vm.warp(next - 1);
        dao.syncDAO();
        assertEq(dao.consultationCount(), 1);
        vm.warp(next);
        openConsultation();
        dao.syncDAO();
        assertEq(dao.consultationCount(), 2);
    }


    function test_zeroPoolReservesRequireNoBalanceProof() public {

        vm.prank(pool);
        property.transfer(carol, 5_250_000 * UNIT);

        openConsultation();

        assertEq(dao.getConsultation(1).eligibleWeight, property.totalSupply());
    }


    function test_truncatedSupplyProofCannotRegisterSnapshot() public {

        buildSnapshot();

        vm.prank(alice);
        dao.syncDAO();

        bytes[] memory accountProof = new bytes[](1);
        accountProof[0] = accountLeaf;
        bytes[] memory truncatedSupplyProof = new bytes[](1);
        truncatedSupplyProof[0] = rootBranch;

        vm.expectPartialRevert(TrieProof.TrieProofTraversalError.selector);
        dao.recordSnapshot(1, header, accountProof, truncatedSupplyProof);
        assertFalse(dao.getConsultation(1).snapshotReady);

        bindSnapshot(1);
        assertEq(dao.getConsultation(1).eligibleWeight, property.totalSupply());
    }


    function test_poolReservesIncreaseQuorumButCannotVote() public {

        vm.prank(bob);
        property.transfer(pool, 1_000_000 * UNIT);

        openConsultation();
        castVote(1, alice, alice);
        castVote(1, bob, alice);

        bytes[] memory poolProof = proof(balanceSlot(pool));
        AbstractDAO.Authorization memory auth = direct(pool);
        vm.expectRevert("Wallet not eligible");
        vm.prank(pool);
        dao.vote(1, alice, poolProof, auth);

        AbstractDAO.Consultation memory consultation = dao.getConsultation(1);
        assertEq(consultation.participation, 9_500_000 * UNIT);
        assertEq(consultation.eligibleWeight, 21_000_000 * UNIT);

        closeVoting(1);
        assertEq(uint(dao.recordOutcome(1)), uint(AbstractDAO.Outcome.NoQuorum));
    }


    function test_authenticatedAbsentBalanceHasNoVote() public {

        openConsultation();

        address emptyWallet = walletWithNewBranch(4000);
        bytes[] memory balanceProof = proof(balanceSlot(emptyWallet));
        AbstractDAO.Authorization memory auth = direct(emptyWallet);

        vm.expectRevert();
        vm.prank(emptyWallet);
        dao.vote(1, alice, balanceProof, auth);

        assertEq(dao.getConsultation(1).participation, 0);
    }


    function test_rejectsBadProofAndInvalidOptionWithoutConsumingVote() public {

        openConsultation();

        bytes[] memory bobProof = proof(balanceSlot(bob));
        AbstractDAO.Authorization memory auth = direct(alice);

        vm.expectRevert("Choice unavailable");
        vm.prank(alice);
        dao.vote(1, address(0), bobProof, auth);

        vm.expectPartialRevert(TrieProof.TrieProofTraversalError.selector);
        vm.prank(alice);
        dao.vote(1, alice, bobProof, auth);

        castVote(1, alice, alice);
    }


    function test_relayedEOAAndERC1271VotesCannotBeRepeated() public {

        openConsultation();

        bytes32 choice = bytes32(uint(uint160(alice)));
        uint deadline = block.timestamp + 1 hours;

        bytes32 digest = voteDigest(alice, choice, deadline);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(101, digest);
        AbstractDAO.Authorization memory auth = AbstractDAO.Authorization(alice, deadline, abi.encodePacked(r, s, v));
        bytes[] memory aliceProof = proof(balanceSlot(alice));
        dao.vote(1, alice, aliceProof, auth);

        vm.expectRevert("Invalid authorization");
        vm.prank(address(0x1234));
        dao.vote(1, alice, aliceProof, auth);

        auth = AbstractDAO.Authorization(carol, deadline, abi.encode(voteDigest(carol, choice, deadline)));
        dao.vote(1, alice, proof(balanceSlot(carol)), auth);

        closeVoting(1);
        assertEq(uint(dao.recordOutcome(1)), uint(AbstractDAO.Outcome.Elected));
    }



    function deployDAO(address propertyAddress, address registrar) private returns(AbstractDAO) {
        return AbstractDAO(address(new TransparentUpgradeableProxy(
            address(new AbstractDAOFixture()),
            address(this),
            abi.encodeCall(AbstractDAO.initialize, (propertyAddress, DEED, "ipfs://atto", address(suspension), registrar))
        )));
    }


    function installAndResignInitialBeneficiary(address wallet) private {

        dao.registerInitialDesignation(wallet);
        uint designation = dao.designationNumber();

        vm.startPrank(wallet);
        dao.acceptInitialMandate(designation, DEED, direct(wallet));
        dao.resign(1, direct(wallet));
        vm.stopPrank();
    }


    function openConsultation() private {

        buildSnapshot();

        vm.prank(alice);
        dao.syncDAO();
        uint id = dao.consultationCount();
        nominate(id, alice);

        bindSnapshot(id);
    }


    function bindSnapshot(uint id) private {

        bytes[] memory accountProof = new bytes[](1);
        accountProof[0] = accountLeaf;
        dao.recordSnapshot(id, header, accountProof, proof(2));
    }


    function nominate(uint id, address wallet) private {

        vm.prank(wallet);
        dao.nominate(id, DEED, direct(wallet));
    }


    function castVote(uint id, address wallet, address choice) private {

        bytes[] memory balanceProof = proof(balanceSlot(wallet));
        vm.prank(wallet);
        dao.vote(id, choice, balanceProof, direct(wallet));
    }


    function closeVoting(uint id) private {
        vm.warp(dao.getConsultation(id).closesAt + 1);
    }


    function voteDigest(address wallet, bytes32 choice, uint deadline) private view returns(bytes32) {

        return authorizationDigest(wallet, AbstractDAO.Action.Vote, 1, choice, deadline);
    }


    function authorizationDigest(
        address wallet,
        AbstractDAO.Action action,
        uint referenceId,
        bytes32 dataHash,
        uint deadline
    ) private view returns(bytes32) {

        bytes32 payload = keccak256(abi.encode(dao.AUTHORIZATION_TYPEHASH(), wallet, action, referenceId, dataHash, dao.nonces(wallet), deadline));
        return keccak256(abi.encodePacked(hex"1901", dao.domainSeparator(), payload));
    }


    function direct(address wallet) private pure returns(AbstractDAO.Authorization memory) {
        return AbstractDAO.Authorization(wallet, 0, "");
    }



    function buildSnapshot() private {

        bytes[16] memory children;
        addLeaf(children, 2, property.totalSupply());
        addLeaf(children, balanceSlot(alice), property.balanceOf(alice));
        addLeaf(children, balanceSlot(bob), property.balanceOf(bob));
        addLeaf(children, balanceSlot(carol), property.balanceOf(carol));
        addLeaf(children, balanceSlot(pool), property.balanceOf(pool));

        bytes memory branch;
        for (uint i; i < children.length; i++) {
            branch = bytes.concat(branch, children[i].length == 0 ? abi.encodePacked(hex"80") : children[i]);
        }
        rootBranch = list(bytes.concat(branch, hex"80"));

        bytes memory account = list(bytes.concat(
            hex"8080", item(abi.encode(keccak256(rootBranch))), item(abi.encode(address(property).codehash))
        ));
        accountLeaf = list(bytes.concat(
            item(abi.encodePacked(hex"20", keccak256(abi.encodePacked(address(property))))), item(account)
        ));

        uint snapshotBlock = vm.getBlockNumber();
        vm.roll(snapshotBlock + 1);
        header = list(bytes.concat(
            hex"808080", item(abi.encode(keccak256(accountLeaf))), hex"80808080",
            number(snapshotBlock), hex"808080808080"
        ));
        vm.setBlockhash(snapshotBlock, keccak256(header));
    }


    function addLeaf(bytes[16] memory children, uint slot, uint value) private {

        if (value == 0) {
            delete slotLeaves[slot];
            return;
        }

        bytes32 key = storageKey(slot);
        bytes32 compact = bytes32((uint(key) & (type(uint).max >> 4)) | (uint(3) << 252));
        bytes memory leaf = list(bytes.concat(item(abi.encode(compact)), item(number(value))));

        slotLeaves[slot] = leaf;
        children[branchIndex(key)] = item(abi.encode(keccak256(leaf)));
    }


    function proof(uint slot) private view returns(bytes[] memory nodes) {

        bytes memory leaf = slotLeaves[slot];
        nodes = new bytes[](leaf.length == 0 ? 1 : 2);
        nodes[0] = rootBranch;
        if (leaf.length != 0) nodes[1] = leaf;
    }


    function walletWithNewBranch(uint first) private returns(address) {

        for (uint i = first; i < first + 100; i++) {
            address wallet = address(uint160(i));
            uint branch = 1 << branchIndex(storageKey(balanceSlot(wallet)));
            if (usedBranches & branch == 0) {
                usedBranches |= branch;
                return wallet;
            }
        }

        revert("No unused branch");
    }


    function balanceSlot(address wallet) private pure returns(uint) {
        return uint(keccak256(abi.encode(wallet, uint(0))));
    }


    function storageKey(uint slot) private pure returns(bytes32) {
        return keccak256(abi.encode(slot));
    }


    function branchIndex(bytes32 key) private pure returns(uint) {
        return uint(key) >> 252;
    }


    function number(uint value) private pure returns(bytes memory) {

        bytes memory raw;
        for (; value != 0; value >>= 8) raw = bytes.concat(bytes1(uint8(value)), raw);
        return item(raw);
    }


    function item(bytes memory raw) private pure returns(bytes memory) {

        if (raw.length == 1 && uint8(raw[0]) < 128) return raw;
        if (raw.length < 56) return bytes.concat(bytes1(uint8(128 + raw.length)), raw);
        return bytes.concat(hex"b8", bytes1(uint8(raw.length)), raw);
    }


    function list(bytes memory raw) private pure returns(bytes memory) {

        if (raw.length < 56) return bytes.concat(bytes1(uint8(192 + raw.length)), raw);
        return bytes.concat(hex"f8", bytes1(uint8(raw.length)), raw);
    }
}
