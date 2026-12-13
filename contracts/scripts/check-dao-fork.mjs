import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { AbiCoder, JsonRpcProvider, keccak256, toQuantity } from 'ethers';
import { read } from './dao-sepolia.mjs';


async function checkFork() {

    const directory = 'deployments/ethereum/sepolia/ITA03A-dao-v2';
    const { addresses, config } = read(directory + '/manifest.json');
    const report = read(directory + '/verification.json');
    if (!process.env.ETHEREUM_RPC_URL) process.loadEnvFile('../.env.ethereum');
    const provider = new JsonRpcProvider(process.env.ETHEREUM_RPC_URL);
    assert.equal((await provider.getNetwork()).chainId, 11155111n);
    const receipt = await provider.getTransactionReceipt(report.snapshotTransaction);
    assert.equal(receipt.to, addresses.PropertyDAO);

    const abi = AbiCoder.defaultAbiCoder();
    const slot = keccak256(abi.encode(['address', 'uint256'], [config.owner, 0]));
    const proof = await provider.send('eth_getProof', [addresses.Property, [slot], toQuantity(report.snapshotBlock)]);
    const result = spawnSync('forge', ['script', 'script/CheckDAOFork.s.sol:CheckDAOFork',
        '--fork-url', process.env.ETHEREUM_RPC_URL, '--fork-block-number', String(receipt.blockNumber)], {
        encoding: 'utf8',
        env: {
            ...process.env,
            FORK_DAO: addresses.PropertyDAO,
            FORK_VOTER: config.owner,
            FORK_PROOF: abi.encode(['bytes[]'], [proof.storageProof[0].proof]),
        },
    });
    console.log((result.stdout + result.stderr).replaceAll(process.env.ETHEREUM_RPC_URL, '[rpc]'));
    assert.equal(result.status, 0, 'Sepolia fork failed');
}

checkFork().catch(error => {
    console.error(error.shortMessage ?? error.code ?? error.name);
    process.exitCode = 1;
});
