import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { JsonRpcProvider, Wallet, Contract, ContractFactory, getCreateAddress, keccak256, toUtf8Bytes } from 'ethers';

const directory = fileURLToPath(new URL('../', import.meta.url));
process.loadEnvFile(fileURLToPath(new URL('../../.env.ethereum', import.meta.url)));
const account = JSON.parse(readFileSync(`${directory}.deploy/sepolia/account.json`, 'utf8'));
const provider = new JsonRpcProvider(process.env.ETHEREUM_RPC_URL);
const local = `${directory}.deploy/sepolia/rpc-deployment.json`;
const output = `${directory}deployments/ethereum/sepolia/ITA03A`;
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const artifact = (file, name) => JSON.parse(readFileSync(`${directory}out/${file}/${name}.json`, 'utf8'));
const artifacts = {
    TAG: artifact('TAG.sol', 'TAG'),
    LiquidityPool: artifact('liquidityPool.sol', 'LiquidityPool'),
    TransparentUpgradeableProxy: artifact('TransparentUpgradeableProxy.sol', 'TransparentUpgradeableProxy'),
    ProxyAdmin: artifact('ProxyAdmin.sol', 'ProxyAdmin'),
};

function save() {
    writeFileSync(local, JSON.stringify(journal, null, 4) + '\n', { mode: 0o600 });
}

function assert(value, message) {
    if (!value) throw new Error(message);
}

let journal;

try {
    assert(process.env.ETHEREUM_CHAIN_ID === '11155111' && (await provider.getNetwork()).chainId === 11155111n, 'Sepolia required');
    assert(account.chainId === 11155111 && account.category === 'ITA03A', 'Unexpected account configuration');
    assert(!existsSync(`${output}/manifest.json`), 'Deployment already verified');
    if (existsSync(local)) {
        assert(process.argv.includes('--resume'), 'Existing deployment journal; use --resume after checking receipts');
        journal = JSON.parse(readFileSync(local, 'utf8'));
        assert(journal.chainId === 11155111 && journal.category === 'ITA03A' && same(journal.owner, account.address), 'Journal configuration mismatch');
        for (const transaction of journal.transactions) {
            const receipt = await provider.getTransactionReceipt(transaction.hash);
            assert(transaction.status === 'confirmed' && receipt?.status === 1, 'Unresolved transaction; reconcile before resuming');
        }
    }
    const failed = JSON.parse(readFileSync(`${directory}.deploy/sepolia/failed-first-attempt.json`, 'utf8'));
    const failure = await provider.getTransactionReceipt(failed.transactions[0].hash);
    assert(failure?.status === 0 && await provider.getCode(failed.transactions[0].contractAddress) === '0x', 'First attempt must be confirmed failed');
    const nonce = 1;
    assert(await provider.getTransactionCount(account.address, 'pending') === nonce + (journal?.transactions.length ?? 0), 'Unexpected deployer nonce');
    const usdt = process.env.ETHEREUM_TEST_USDT_ADDRESS;
    const token = new Contract(usdt, ['function decimals() view returns(uint8)'], provider);
    assert(await token.decimals() === 6n, 'Unexpected USDT decimals');
    const wallet = await Wallet.fromEncryptedJson(
        readFileSync(`${directory}.deploy/sepolia/ita03a-admin`, 'utf8'),
        readFileSync(`${directory}.deploy/sepolia/password`, 'utf8').trim()
    );
    assert(same(wallet.address, account.address), 'Signer mismatch');
    if (journal) assert(same(journal.usdt, usdt), 'Journal token mismatch');
    journal ??= { chainId: 11155111, category: 'ITA03A', owner: wallet.address, usdt, previousFailedTransaction: failure.hash, startedAt: new Date().toISOString(), transactions: [] };
    save();

    async function send(name, transaction) {

        const existing = journal.transactions.find(item => item.name === name);
        if (existing) return await provider.getTransactionReceipt(existing.hash);
        const currentNonce = nonce + journal.transactions.length;
        assert(await provider.getTransactionCount(wallet.address, 'pending') === currentNonce, 'Unexpected pending nonce');
        const gas = await provider.estimateGas({ ...transaction, from: wallet.address });
        const gasLimit = (gas * 120n + 99n) / 100n;
        const fees = await provider.getFeeData();
        assert(fees.maxFeePerGas != null && fees.maxPriorityFeePerGas != null, 'Missing EIP-1559 fees');
        const block = await provider.getBlock('latest');
        assert(block && gasLimit <= block.gasLimit, 'Administrative transaction exceeds block gas limit');
        assert(gasLimit * fees.maxFeePerGas <= 10000000000000000n, 'Administrative transaction cost exceeds 0.01 ETH');
        assert(await provider.getBalance(wallet.address) >= gasLimit * fees.maxFeePerGas, 'Insufficient Sepolia ETH');
        const signed = await wallet.signTransaction({ ...transaction, nonce: currentNonce, chainId: 11155111, type: 2, gasLimit, maxFeePerGas: fees.maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas });
        const record = { name, nonce: currentNonce, hash: keccak256(signed), signedTransaction: signed, estimatedGas: gas.toString(), gasLimit: gasLimit.toString(), status: 'signed' };
        journal.transactions.push(record);
        save();
        console.log(`${name}: RPC gas estimate ${gas}; broadcasting ${record.hash}`);
        const response = await provider.broadcastTransaction(signed);
        assert(response.hash === record.hash, 'Transaction hash mismatch');
        record.status = 'broadcast';
        save();
        const receipt = await response.wait(2, 180000);
        assert(receipt?.status === 1, 'Transaction not confirmed successful');
        record.receipt = receipt.toJSON();
        record.status = 'confirmed';
        save();
        console.log(`${name}: confirmed at block ${receipt.blockNumber}`);
        return receipt;
    }

    async function deploy(name, args) {
        const existing = journal.transactions.find(item => item.name === name);
        if (existing) {
            const address = getCreateAddress({ from: wallet.address, nonce: existing.nonce });
            assert(await provider.getCode(address) !== '0x', 'Previously deployed contract missing');
            return address;
        }
        const factory = new ContractFactory(artifacts[name].abi, artifacts[name].bytecode.object);
        const address = getCreateAddress({ from: wallet.address, nonce: nonce + journal.transactions.length });
        const receipt = await send(name, await factory.getDeployTransaction(...args));
        assert(same(receipt.contractAddress, address) && await provider.getCode(address) !== '0x', 'Deployment address mismatch');
        return address;
    }

    const tag = await deploy('TAG', [wallet.address, account.category]);
    const implementation = await deploy('LiquidityPool', []);
    const poolInterface = new Contract(implementation, artifacts.LiquidityPool.abi, provider).interface;
    const pool = await deploy('TransparentUpgradeableProxy', [implementation, wallet.address,
        poolInterface.encodeFunctionData('initialize', [usdt, tag, wallet.address, account.category])]);
    const tagContract = new Contract(tag, artifacts.TAG.abi, provider);
    await send('TAG.setPool', { to: tag, data: tagContract.interface.encodeFunctionData('setPool', [pool]) });
    const poolContract = new Contract(pool, artifacts.LiquidityPool.abi, provider);
    const adminSlot = BigInt(keccak256(toUtf8Bytes('eip1967.proxy.admin'))) - 1n;
    const implementationSlot = BigInt(keccak256(toUtf8Bytes('eip1967.proxy.implementation'))) - 1n;
    const admin = '0x' + (await provider.getStorage(pool, adminSlot)).slice(-40);
    assert(same('0x' + (await provider.getStorage(pool, implementationSlot)).slice(-40), implementation), 'Implementation slot mismatch');
    assert(same(await tagContract.owner(), wallet.address) && same(await poolContract.owner(), wallet.address), 'Unexpected owners');
    assert(same(await new Contract(admin, artifacts.ProxyAdmin.abi, provider).owner(), wallet.address), 'Unexpected ProxyAdmin owner');
    assert(same(await tagContract.pool(), pool) && same(await poolContract.TAG(), tag) && same(await poolContract.USDT(), usdt), 'Unexpected token links');
    assert(await tagContract.getTAG() === 'ITA03A' && await poolContract.poolTAG() === 'ITA03A', 'Category mismatch');
    assert(await tagContract.totalSupply() === 0n && await tagContract.getValue() === 0n && await poolContract.totalLiquidity() === 0n, 'Pool must be empty');

    mkdirSync(`${output}/artifacts`, { recursive: true });
    const runtimeHashes = {};
    for (const [name, address] of Object.entries({ TAG: tag, LiquidityPool: implementation, TransparentUpgradeableProxy: pool, ProxyAdmin: admin })) {
        const code = await provider.getCode(address);
        const expected = artifacts[name].deployedBytecode;
        let actual = code.slice(2);
        let compiled = expected.object.replace(/^0x/, '');
        for (const references of Object.values(expected.immutableReferences ?? {})) {
            for (const { start, length } of references) {
                actual = actual.slice(0, start * 2) + '0'.repeat(length * 2) + actual.slice((start + length) * 2);
                compiled = compiled.slice(0, start * 2) + '0'.repeat(length * 2) + compiled.slice((start + length) * 2);
            }
        }
        assert(actual.toLowerCase() === compiled.toLowerCase(), `${name} runtime bytecode mismatch`);
        runtimeHashes[name] = keccak256(code);
        writeFileSync(`${output}/artifacts/${name}.json`, JSON.stringify(artifacts[name]) + '\n', { flag: 'wx' });
    }
    const receipts = journal.transactions.map(({ name, hash, receipt }) => ({ name, hash, receipt }));
    const manifest = { chainId: 11155111, network: 'sepolia', category: 'ITA03A', owner: wallet.address, usdt, tag, implementation, pool, proxyAdmin: admin,
        deploymentBlock: journal.transactions[2].receipt.blockNumber, linkedBlock: journal.transactions[3].receipt.blockNumber,
        verifiedAt: new Date().toISOString(), runtimeHashes, transactions: receipts.map(({ name, hash }) => ({ name, hash })), previousFailedTransaction: failure.hash,
        verification: { receipts: true, runtimeBytecode: true, tokenLinks: true, emptyPool: true, explorerSource: false } };
    writeFileSync(`${output}/receipts.json`, JSON.stringify(receipts, null, 4) + '\n', { flag: 'wx' });
    for (const source of ['src/Tokens/TAG.sol', 'src/liquidityPool.sol']) {
        copyFileSync(`${directory}${source}`, `${output}/artifacts/${source.split('/').at(-1)}`);
    }
    manifest.sourceHashes = Object.fromEntries(['src/Tokens/TAG.sol', 'src/liquidityPool.sol'].map(source => [source, createHash('sha256').update(readFileSync(`${directory}${source}`)).digest('hex')]));
    writeFileSync(`${output}/manifest.json`, JSON.stringify(manifest, null, 4) + '\n', { flag: 'wx' });
    journal.status = 'verified';
    save();
    console.log(JSON.stringify(manifest, null, 4));
} catch (error) {
    console.error('Deployment stopped:', error.shortMessage ?? (error.message?.includes('https://') ? 'RPC request failed; inspect local journal' : error.message));
    process.exitCode = 1;
} finally {
    provider.destroy();
}
