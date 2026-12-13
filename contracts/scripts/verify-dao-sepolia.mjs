import assert from 'node:assert/strict';
import { writeFileSync, existsSync } from 'node:fs';
import { Contract, JsonRpcProvider, getAddress, id, keccak256, toBeHex } from 'ethers';
import { read, artifact } from './dao-sepolia.mjs';


async function verify() {

    const directory = 'deployments/ethereum/sepolia/ITA03A-dao-v2';
    const { addresses, transactions, config } = read(directory + '/manifest.json');
    if (!process.env.ETHEREUM_RPC_URL) process.loadEnvFile('../.env.ethereum');
    const provider = new JsonRpcProvider(process.env.ETHEREUM_RPC_URL);
    assert.equal((await provider.getNetwork()).chainId, 11155111n);
    const report = { chainId: 11155111, runtimeHashes: {}, gasUsed: {} };
    const proxySlot = toBeHex(BigInt(id('eip1967.proxy.implementation')) - 1n, 32);

    for (const [label, address] of Object.entries(addresses)) {

        const proxy = addresses[label + 'Implementation'];
        if (proxy) assert.equal(getAddress('0x' + (await provider.getStorage(address, proxySlot)).slice(-40)), proxy);
        const name = proxy ? 'TransparentUpgradeableProxy' : label.replace(/Implementation$/, '');
        const { deployedBytecode } = artifact(name);
        const runtime = await provider.getCode(address);
        report.runtimeHashes[label] = keccak256(runtime);
        let normalized = runtime;
        for (const { start, length } of Object.values(deployedBytecode.immutableReferences ?? {}).flat()) {
            const offset = 2 + start * 2;
            normalized = normalized.slice(0, offset) + '00'.repeat(length) + normalized.slice(offset + length * 2);
        }
        assert.equal(keccak256(normalized), keccak256(deployedBytecode.object), label);
    }

    for (const [label, { hash, inputs }] of Object.entries(transactions)) {
        const [tx, receipt] = await Promise.all([provider.getTransaction(hash), provider.getTransactionReceipt(hash)]);
        assert.equal(receipt.status, 1, label);
        assert.equal(tx.from, config.owner);
        assert.equal(tx.to, inputs.to);
        assert.equal(keccak256(tx.data), inputs.hash);
        if (!tx.to) assert.equal(receipt.contractAddress, addresses[label]);
        report.gasUsed[label] = receipt.gasUsed.toString();
    }

    const dao = new Contract(addresses.PropertyDAO, artifact('PropertyDAO').abi, provider);
    const vote = await dao.getConsultation(1);
    const output = directory + '/verification.json';
    const snapshotHash = process.env.SNAPSHOT_TX ?? read(output).snapshotTransaction;
    const receipt = await provider.getTransactionReceipt(snapshotHash);
    assert.equal(receipt.to, dao.target);
    assert.equal(receipt.status, 1);
    const event = receipt.logs.map(log => dao.interface.parseLog(log)).find(log => log?.name === 'SnapshotRecorded');
    assert.equal(event.args.id, 1n);
    assert.equal(event.args.blockHash, vote.snapshotHash);
    assert.equal(event.args.eligibleWeight, vote.eligibleWeight);
    assert(vote.snapshotReady && vote.eligibleWeight === 21000000000000n);
    report.snapshotTransaction = snapshotHash;
    report.snapshotBlock = Number(vote.snapshotBlock);
    report.snapshotHash = vote.snapshotHash;
    report.snapshotSupply = String(vote.eligibleWeight);
    report.gasUsed.recordSnapshot = String(receipt.gasUsed);
    report.closesAt = Number(vote.closesAt);
    if (existsSync(output)) assert.deepEqual(read(output), report);
    else if (process.argv.includes('--write')) writeFileSync(output, JSON.stringify(report, null, 4) + '\n', { flag: 'wx' });
    console.log(report);
}

verify().catch(error => {
    console.error(error.code === 'ERR_ASSERTION' ? error.message : error.shortMessage ?? error.code ?? error.name);
    process.exitCode = 1;
});
