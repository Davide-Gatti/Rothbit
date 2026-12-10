import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { JsonRpcProvider, Wallet, Contract, ContractFactory, getAddress, getCreateAddress, keccak256, formatEther } from 'ethers';


const directory = fileURLToPath(new URL('../', import.meta.url));
process.loadEnvFile(fileURLToPath(new URL('../../.env.ethereum', import.meta.url)));
const account = JSON.parse(readFileSync(`${directory}.deploy/sepolia/account.json`, 'utf8'));
const core = JSON.parse(readFileSync(`${directory}deployments/ethereum/sepolia/ITA03A-conversion-v1/manifest.json`, 'utf8'));
const artifact = JSON.parse(readFileSync(`${directory}out/Property.sol/Property.json`, 'utf8'));
const poolArtifactName = core.runtimeHashes.ConversionPool ? 'ConversionPool' : 'PropertyConversionPool';
const poolArtifact = JSON.parse(readFileSync(`${directory}deployments/ethereum/sepolia/ITA03A-conversion-v1/artifacts/${poolArtifactName}.json`, 'utf8'));
const source = readFileSync(`${directory}src/Tokens/Property.sol`, 'utf8');
const id = 'conversion-v1-property-500000-f692ff3297bc7f9a9d6b20df10ee7de97af5f492';
const local = `${directory}.deploy/sepolia/${id}.json`;
const output = `${directory}deployments/ethereum/sepolia/ITA03A-conversion-v1/properties/${id}`;
const config = {
    chainId: 11155111, category: 'ITA03A', name: 'Rothbit Demo Property', symbol: 'RDEMO',
    owner: getAddress(account.address), recipient: getAddress('0xF692ff3297BC7f9a9D6b20Df10EE7dE97af5F492'),
    valueUSD: '500000', valueUnits: '500000000000', pool: getAddress(core.pool),
};
const creationHash = keccak256(artifact.bytecode.object);
const sourceHash = createHash('sha256').update(source).digest('hex');
const provider = new JsonRpcProvider(process.env.ETHEREUM_RPC_URL);
const same = (left, right) => left.toLowerCase() === right.toLowerCase();
let journal;


function save() {
    writeFileSync(`${local}.tmp`, JSON.stringify(journal, null, 4) + '\n', { mode: 0o600 });
    renameSync(`${local}.tmp`, local);
}


async function confirmed(record) {
    const receipt = await provider.getTransactionReceipt(record.hash);
    assert(receipt?.status === 1, `Reconcile transaction before continuing: ${record.hash}`);
    assert(await receipt.confirmations() >= 2, `Wait for two confirmations: ${record.hash}`);
    record.status = 'confirmed';
    record.receipt = receipt.toJSON();
    return receipt;
}


try {
    assert.equal(process.env.ETHEREUM_CHAIN_ID, '11155111', 'Sepolia required');
    assert.equal((await provider.getNetwork()).chainId, 11155111n, 'RPC network mismatch');
    assert.equal(account.chainId, 11155111, 'Account network mismatch');
    assert.equal(core.chainId, 11155111, 'Pool network mismatch');
    assert.equal(account.category, config.category, 'Account category mismatch');
    assert.equal(core.category, config.category, 'Pool category mismatch');
    assert(same(core.owner, config.owner), 'Administrative owner mismatch');
    assert.equal(keccak256(await provider.getCode(config.pool)), core.runtimeHashes.TransparentUpgradeableProxy, 'Pool runtime mismatch');
    assert.equal(keccak256(await provider.getCode(core.tag)), core.runtimeHashes.TAG, 'TAG runtime mismatch');
    const pool = new Contract(config.pool, poolArtifact.abi, provider);
    assert(same(await pool.owner(), config.owner), 'Pool signer is not owner');
    assert.equal(await pool.poolTAG(), config.category, 'On-chain category mismatch');
    assert(same(await pool.TAG(), core.tag), 'On-chain TAG mismatch');
    const factory = new ContractFactory(artifact.abi, artifact.bytecode.object);
    const transaction = await factory.getDeployTransaction(config.name, config.symbol, config.category,
        config.owner, config.recipient, BigInt(config.valueUnits));

    if (existsSync(local)) {
        journal = JSON.parse(readFileSync(local, 'utf8'));
        assert.deepEqual(journal.config, config, 'Existing deployment configuration mismatch');
        assert.equal(journal.creationHash, creationHash, 'Existing build mismatch');
        assert.equal(journal.sourceHash, sourceHash, 'Existing source mismatch');
        for (const record of journal.transactions) await confirmed(record);
    }
    const nonce = journal?.startNonce ?? await provider.getTransactionCount(config.owner, 'latest');
    const nextNonce = nonce + (journal?.transactions.length ?? 0);
    assert.equal(await provider.getTransactionCount(config.owner, 'latest'), nextNonce, 'Unexpected confirmed nonce');
    assert.equal(await provider.getTransactionCount(config.owner, 'pending'), nextNonce, 'Pending transaction: reconcile before deploying');
    const address = getCreateAddress({ from: config.owner, nonce });

    async function limits(tx) {
        const gas = await provider.estimateGas({ ...tx, from: config.owner });
        const gasLimit = (gas * 120n + 99n) / 100n;
        const fees = await provider.getFeeData();
        assert(fees.maxFeePerGas != null && fees.maxPriorityFeePerGas != null, 'Missing EIP-1559 fees');
        const block = await provider.getBlock('latest');
        assert(block && gasLimit <= block.gasLimit, 'Transaction exceeds block gas limit');
        const maximumFee = gasLimit * fees.maxFeePerGas;
        assert(maximumFee <= 10000000000000000n, 'Administrative transaction exceeds 0.01 test ETH');
        assert(await provider.getBalance(config.owner) >= maximumFee, 'Insufficient Sepolia ETH');
        return { gasLimit, maxFeePerGas: fees.maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas };
    }

    if (!process.argv.includes('--broadcast')) {
        const estimate = journal ? undefined : await limits(transaction);
        console.log(JSON.stringify({ mode: 'check', ...config, predictedAddress: address, nonce: nextNonce,
            balanceETH: formatEther(await provider.getBalance(config.owner)),
            estimatedGasLimit: estimate?.gasLimit.toString(), maximumFeeETH: estimate ? formatEther(estimate.gasLimit * estimate.maxFeePerGas) : undefined,
            creationHash, sourceHash }, null, 4));
    } else {
        const wallet = await Wallet.fromEncryptedJson(readFileSync(`${directory}.deploy/sepolia/ita03a-admin`, 'utf8'),
            readFileSync(`${directory}.deploy/sepolia/password`, 'utf8').trim());
        assert(same(wallet.address, config.owner), 'Signer mismatch');
        journal ??= { config, startNonce: nonce, address, creationHash, sourceHash, startedAt: new Date().toISOString(), transactions: [] };
        save();

        async function send(name, tx) {
            const previous = journal.transactions.find(record => record.name === name);
            if (previous) return await confirmed(previous);
            const currentNonce = nonce + journal.transactions.length;
            assert.equal(await provider.getTransactionCount(config.owner, 'pending'), currentNonce, 'Unexpected pending nonce');
            const estimate = await limits(tx);
            const signed = await wallet.signTransaction({ ...tx, ...estimate, nonce: currentNonce, chainId: 11155111, type: 2 });
            const record = { name, nonce: currentNonce, hash: keccak256(signed), signedTransaction: signed,
                gasLimit: estimate.gasLimit.toString(), maxFeePerGas: estimate.maxFeePerGas.toString(), status: 'signed' };
            journal.transactions.push(record);
            save();
            console.log(`${name}: broadcasting ${record.hash}`);
            const response = await provider.broadcastTransaction(signed);
            assert.equal(response.hash, record.hash, 'Transaction hash mismatch');
            record.status = 'broadcast';
            save();
            const receipt = await response.wait(2, 180000);
            assert(receipt?.status === 1, `Transaction failed: ${record.hash}`);
            record.status = 'confirmed';
            record.receipt = receipt.toJSON();
            save();
            console.log(`${name}: confirmed at block ${receipt.blockNumber}`);
            return receipt;
        }

        const deployment = await send('Property', transaction);
        assert(same(deployment.contractAddress, address), 'Unexpected Property address');
        const property = new Contract(address, artifact.abi, provider);
        const code = await provider.getCode(address);
        let actual = code.slice(2);
        let expected = artifact.deployedBytecode.object.replace(/^0x/, '');
        for (const references of Object.values(artifact.deployedBytecode.immutableReferences ?? {})) {
            for (const { start, length } of references) {
                actual = actual.slice(0, start * 2) + '0'.repeat(length * 2) + actual.slice((start + length) * 2);
                expected = expected.slice(0, start * 2) + '0'.repeat(length * 2) + expected.slice((start + length) * 2);
            }
        }
        assert.equal(actual.toLowerCase(), expected.toLowerCase(), 'Property runtime bytecode mismatch');
        assert.equal(await property.name(), config.name);
        assert.equal(await property.symbol(), config.symbol);
        assert.equal(await property.getTAG(), config.category);
        assert(same(await property.owner(), config.owner), 'Unexpected Property owner');
        assert.equal(await property.decimals(), 6n);
        assert.equal(await property.INITIAL_SUPPLY(), 21000000000000n);
        assert.equal(await property.totalSupply(), 21000000000000n);
        assert.equal(await property.balanceOf(config.recipient), 21000000000000n);
        assert.equal(await property.getValue(), 500000000000n);
        await assert.rejects(new Contract(address, ['function mint(address,uint256)'], provider)
            .mint.staticCall(config.recipient, 1n, { from: config.owner }), /revert|CALL_EXCEPTION/);
        const block = await provider.getBlock(deployment.blockNumber);
        assert.equal(await property.deployedAt(), BigInt(block.timestamp));
        assert.equal(await property.lastValueUpdate(), BigInt(block.timestamp));

        await send('Pool.addAllowedProperty', { to: config.pool, data: pool.interface.encodeFunctionData('addAllowedProperty', [address]) });
        await send('Property.setPool', { to: address, data: property.interface.encodeFunctionData('setPool', [config.pool]) });
        assert(await pool.allowedProperties(address), 'Property missing from whitelist');
        assert(same(await property.pool(), config.pool), 'Property pool mismatch');
        assert.equal(await pool.depositedProperties(address), 0n, 'Unexpected collateral deposit');

        mkdirSync(`${output}/artifacts`, { recursive: true });
        const manifest = { ...config, address, initialSupplyUnits: '21000000000000', fixedSupply: true,
            creationHash, runtimeHash: keccak256(code), sourceHash, deploymentBlock: deployment.blockNumber,
            linkedBlock: journal.transactions.at(-1).receipt.blockNumber, verifiedAt: new Date().toISOString(),
            transactions: journal.transactions.map(({ name, hash, receipt }) => ({ name, hash, blockNumber: receipt.blockNumber })),
            verification: { receipts: true, runtimeBytecode: true, recipientBalance: true, value: true, issuanceLimits: true, poolLink: true, explorerSource: false } };
        for (const [path, value] of Object.entries({ 'manifest.json': JSON.stringify(manifest, null, 4) + '\n',
            'receipts.json': JSON.stringify(journal.transactions.map(({ name, hash, receipt }) => ({ name, hash, receipt })), null, 4) + '\n',
            'artifacts/Property.json': JSON.stringify(artifact) + '\n', 'artifacts/Property.sol': source })) {
            const target = `${output}/${path}`;
            if (existsSync(target)) {
                if (path !== 'manifest.json') assert.equal(readFileSync(target, 'utf8'), value, 'Archived artifact mismatch');
            } else writeFileSync(target, value, { flag: 'wx' });
        }
        journal.status = 'verified';
        save();
        console.log(JSON.stringify(manifest, null, 4));
    }
} catch (error) {
    console.error('Property deployment stopped:', error.code ?? 'VALIDATION', error.code ? '' : error.message);
    process.exitCode = 1;
} finally {
    provider.destroy();
}
