import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { JsonRpcProvider, Wallet, getAddress, keccak256, Transaction } from 'ethers';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));

export function read(file) {
    return JSON.parse(readFileSync(file, 'utf8'));
}

export function artifact(name) {
    const source = name === 'FeesUSDT' ? 'propertyFees.t' : name;
    return read(`out/${source}.sol/${name}.json`);
}


export async function connect(directory = ".deploy/sepolia") {

    if (!process.env.ETHEREUM_RPC_URL) process.loadEnvFile('../.env.ethereum');
    const provider = new JsonRpcProvider(process.env.ETHEREUM_RPC_URL, undefined, { cacheTimeout: -1 });
    assert.equal((await provider.getNetwork()).chainId, 11155111n, 'Sepolia required');
    const account = read(directory + '/account.json');
    assert.equal(account.chainId, 11155111);
    const owner = getAddress(account.address);
    let signer;

    async function send(request, save = () => {}) {

        if (!signer) {
            signer = await Wallet.fromEncryptedJson(readFileSync(directory + '/' + account.keystore, 'utf8'),
                readFileSync(directory + '/password', 'utf8').trim());
            assert.equal(signer.address, owner);
        }
        const nonce = await provider.getTransactionCount(owner, 'latest');
        assert.equal(await provider.getTransactionCount(owner, 'pending'), nonce, 'Pending account transaction');
        // La prima contabilizzazione del debito può scrivere nuovi slot nel blocco successivo.
        const estimate = await provider.estimateGas({ ...request, from: owner });
        const gasLimit = estimate * 125n / 100n + (request.to ? 600000n : 0n);
        const { maxFeePerGas, maxPriorityFeePerGas } = await provider.getFeeData();
        assert(maxFeePerGas && gasLimit * maxFeePerGas <= 1000000000000000n, 'Exceeds 0.001 test ETH');
        assert(gasLimit <= (await provider.getBlock('latest')).gasLimit, 'Gas limit ' + gasLimit);
        assert(await provider.getBalance(owner) >= gasLimit * maxFeePerGas, 'Insufficient test ETH');
        const signed = await signer.signTransaction({ ...request, chainId: 11155111, type: 2, nonce,
            gasLimit, maxFeePerGas, maxPriorityFeePerGas });
        const hash = keccak256(signed);
        assert.equal(Transaction.from(signed).from, owner);
        save(hash);
        await provider.broadcastTransaction(signed);
        return hash;
    }

    async function confirm(hash) {
        const receipt = await provider.waitForTransaction(hash, 1, 180000);
        assert.equal(receipt?.status, 1, `Check transaction ${hash}`);
        return receipt;
    }
    return { provider, owner, category: account.category, send, confirm };
}
