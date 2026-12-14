import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { JsonRpcProvider } from 'ethers';
import { read } from './governance-sepolia.mjs';


async function checkFork() {

    const directory = 'deployments/ethereum/sepolia/ITA03A-governance-v3';
    const { addresses, config, transactions } = read(directory + '/manifest.json');
    if (!process.env.ETHEREUM_RPC_URL) process.loadEnvFile('../.env.ethereum');
    const provider = new JsonRpcProvider(process.env.ETHEREUM_RPC_URL);
    assert.equal((await provider.getNetwork()).chainId, 11155111n);
    const receipt = await provider.getTransactionReceipt(transactions.resign.hash);
    assert.equal(receipt.to, addresses.Governance);

    const result = spawnSync('forge', ['script', 'script/CheckGovernanceFork.s.sol:CheckGovernanceFork',
        '--fork-url', process.env.ETHEREUM_RPC_URL, '--fork-block-number', String(receipt.blockNumber)], {
        encoding: 'utf8',
        env: {
            ...process.env,
            FORK_GOVERNANCE: addresses.Governance,
            FORK_CLAIMANT: config.owner,
        },
    });
    console.log((result.stdout + result.stderr).replaceAll(process.env.ETHEREUM_RPC_URL, '[rpc]'));
    assert.equal(result.status, 0, 'Sepolia fork failed');
}

checkFork().catch(error => {
    console.error(error.shortMessage ?? error.code ?? error.name);
    process.exitCode = 1;
});
