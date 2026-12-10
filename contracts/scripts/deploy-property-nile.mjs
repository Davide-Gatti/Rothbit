import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmod, readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { TronWeb } from 'tronweb';
import { categoryCode, deploymentDirectory, preserveArtifact } from './category-deployment.mjs';


process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const directory = deploymentDirectory(process.env, true);
const tagCode = categoryCode();
const core = JSON.parse(await readFile(`${directory}/deployment.json`, 'utf8'));
const endpoint = 'https://nile.trongrid.io';
const wallet = JSON.parse(await readFile('.deploy/nile-wallet.json', 'utf8'));
assert.equal(core.status, 'verified');
assert.equal(core.tagCode, tagCode, 'Categoria del core differente');
assert.equal(wallet.network, 'nile');
assert.equal(wallet.chainId, 3448148188);
assert.equal(wallet.address, core.owner);
assert.equal(TronWeb.address.fromPrivateKey(wallet.privateKey), wallet.address);
await chmod('.deploy/nile-wallet.json', 0o600);

const tron = new TronWeb({ fullHost: endpoint });
tron.setAddress(wallet.address);
const config = { tagCode, name: 'Rothbit Demo Property', symbol: 'RDEMO', valueUSD: '300000',
    valueUnits: '300000000000', owner: wallet.address, recipient: wallet.address,
    demo: true, pool: core.contracts.TransparentUpgradeableProxy };
const artifact = JSON.parse(await readFile('out-tron/deploy/Property.json', 'utf8'));
const manifest = JSON.parse(await readFile('out-tron/deploy/manifest.json', 'utf8'));
const digest = createHash('sha256').update(Buffer.from(artifact.bytecode, 'hex')).digest('hex');
assert.equal(digest, core.build.contracts.Property.sha256);
assert.equal(digest, manifest.contracts.Property.sha256);
assert.equal(artifact.compiler, '0.8.31+commit.c2812a3d');
assert.equal(artifact.evmVersion, 'paris');

let state;
try {
    state = JSON.parse(await readFile(`${directory}/property.json`, 'utf8'));
} catch(error) {
    if(error.code !== 'ENOENT') throw error;
    state = { chainId: 3448148188, endpoint, config, creationSha256: digest,
        createdAt: new Date().toISOString(), transactions: {} };
}
assert.deepEqual(state.config, config);
assert.equal(state.creationSha256, digest);
if(state.status === 'verified') {
    // Il saldo iniziale può essere già stato trasferito: verificare lo stato corrente, senza ridistribuire.
    await import('./verify-nile.mjs');
    process.exit(0);
}

async function save() {
    const temporary = `${directory}/property.json.tmp`;
    await writeFile(temporary, JSON.stringify(state, null, 4) + '\n');
    await rename(temporary, `${directory}/property.json`);
}

async function rpc(method, params) {
    const response = await fetch(`${endpoint}/jsonrpc`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(20000)
    });
    if(!response.ok) throw new Error(`Nile JSON-RPC: HTTP ${response.status}`);
    const result = await response.json();
    if(result.error) throw new Error(`Nile JSON-RPC: ${result.error.message}`);
    return result.result;
}

function sameAddress(left, right) {
    return TronWeb.address.toHex(left).toLowerCase() === TronWeb.address.toHex(right).toLowerCase();
}

async function feeLimit() {
    const balance = await tron.trx.getBalance(wallet.address);
    if(balance < 10000000) throw new Error('Saldo TRX Nile insufficiente: finanziare il wallet tramite faucet.');
    return Math.min(750000000, balance - 1000000);
}

async function send(key, create) {

    let record = state.transactions[key];
    if(!record) {
        const transaction = await create();
        const signed = await tron.trx.sign(transaction, wallet.privateKey);
        // Salvare prima del broadcast: una risposta di rete incerta non crea un secondo deploy.
        await writeFile(`.deploy/transactions/${transaction.txID}.json`, JSON.stringify(signed), {
            mode: 0o600, flag: 'wx'
        });
        record = { txId: transaction.txID, status: 'prepared',
            predictedContract: transaction.contract_address
                ? TronWeb.address.fromHex(transaction.contract_address) : undefined,
            feeLimitSun: transaction.raw_data.fee_limit };
        state.transactions[key] = record;
        await save();
    }

    if(record.status !== 'confirmed') {
        let receipt = await tron.trx.getTransactionInfo(record.txId);
        const included = receipt.id ? receipt : await tron.trx.getUnconfirmedTransactionInfo(record.txId);
        if(!included.id) {
            const signed = JSON.parse(await readFile(`.deploy/transactions/${record.txId}.json`, 'utf8'));
            if(signed.raw_data.expiration <= Date.now()) {
                throw new Error(`Transazione scaduta: verificare ${record.txId} prima di ricrearla.`);
            }
            const result = await tron.trx.sendRawTransaction(signed);
            if(!result.result && result.code !== 'DUP_TRANSACTION_ERROR') {
                throw new Error(`Broadcast ${key} respinto: ${result.code ?? 'errore sconosciuto'}`);
            }
            record.status = 'broadcast';
            await save();
            console.log(`${key}: inviata ${record.txId}`);
        }

        const deadline = Date.now() + 180000;
        while(!receipt.id && Date.now() < deadline) {
            await new Promise(resolve => setTimeout(resolve, 2000));
            receipt = await tron.trx.getTransactionInfo(record.txId);
        }
        if(!receipt.id) throw new Error(`Receipt ancora assente: ${record.txId}. Riprendere lo stesso deployment.`);

        const transaction = await tron.trx.getTransaction(record.txId);
        record.receipt = receipt;
        record.result = transaction.ret?.[0]?.contractRet;
        record.status = record.result === 'SUCCESS' && (!receipt.receipt?.result
            || receipt.receipt.result === 'SUCCESS') ? 'confirmed' : 'failed';
        if(receipt.contract_address) record.contractAddress = TronWeb.address.fromHex(receipt.contract_address);
        await save();
        if(record.status !== 'confirmed') throw new Error(`${key} fallita on-chain: ${record.result}`);
    }

    console.log(`${key}: confermata, costo ${Number(record.receipt.fee ?? 0) / 1000000} TRX`);
    return record;
}

assert.equal(BigInt(await rpc('eth_chainId', [])), 3448148188n);
const poolArtifact = JSON.parse(await readFile(`${directory}/artifacts/LiquidityPool.json`, 'utf8'));
const pool = await tron.contract(poolArtifact.abi, config.pool);
assert.ok(sameAddress(await pool.owner().call(), wallet.address));
assert.ok(sameAddress(await pool.TAG().call(), core.contracts.TAG));
assert.equal(await pool.poolTAG().call(), tagCode);
const tagArtifact = JSON.parse(await readFile(`${directory}/artifacts/TAG.json`, 'utf8'));
const tag = await tron.contract(tagArtifact.abi, core.contracts.TAG);
assert.equal(await tag.getTAG().call(), tagCode);
await preserveArtifact(`${directory}/artifacts/Property.json`, artifact);
state.initialBalanceSun ??= await tron.trx.getBalance(wallet.address);
await save();

const deployment = await send('Property', async() => tron.transactionBuilder.createSmartContract({
    name: 'Property', abi: artifact.abi, bytecode: artifact.bytecode,
    parameters: [config.name, config.symbol, config.tagCode, config.owner, config.recipient, config.valueUnits],
    feeLimit: await feeLimit(), callValue: 0, userFeePercentage: 100, originEnergyLimit: 10000000
}, wallet.address));
assert.ok(deployment.contractAddress);
state.address = deployment.contractAddress;
await save();

const property = await tron.contract(artifact.abi, state.address);
assert.equal(await property.name().call(), config.name);
assert.equal(await property.symbol().call(), config.symbol);
assert.equal(await property.getTAG().call(), tagCode);
assert.equal(Number(await property.decimals().call()), 6);
assert.ok(sameAddress(await property.owner().call(), config.owner));
assert.equal(String(await property.getValue().call()), config.valueUnits);
assert.equal(String(await property.totalSupply().call()), '21000000000000');
assert.equal(String(await property.balanceOf(config.recipient).call()), '21000000000000');

const runtime = (await rpc('eth_getCode', [`0x${TronWeb.address.toHex(state.address).slice(2)}`, 'latest'])).slice(2);
const full = JSON.parse(await readFile('out-tron/Property.sol/Property.json', 'utf8'));
const expected = Buffer.from(full.deployedBytecode.object.slice(2), 'hex');
const actual = Buffer.from(runtime, 'hex');
assert.equal(actual.length, expected.length);
for(const references of Object.values(full.deployedBytecode.immutableReferences ?? {})) {
    for(const { start, length } of references) {
        assert.equal(BigInt('0x' + actual.subarray(start, start + length).toString('hex')),
            BigInt(await property.deployedAt().call()));
        expected.fill(0, start, start + length);
        actual.fill(0, start, start + length);
    }
}
assert.ok(actual.equals(expected), 'Bytecode Property diverso dal build');
state.runtimeSha256 = createHash('sha256').update(Buffer.from(runtime, 'hex')).digest('hex');
await save();

async function call(address, selector, value) {
    const result = await tron.transactionBuilder.triggerSmartContract(address, selector,
        { feeLimit: await feeLimit(), callValue: 0 }, [{ type: 'address', value }], wallet.address);
    assert.ok(result.result?.result);
    return result.transaction;
}

await send('Pool.addAllowedProperty', async() => call(config.pool, 'addAllowedProperty(address)', state.address));
assert.equal(await pool.allowedProperties(state.address).call(), true);
await send('Property.setPool', async() => call(state.address, 'setPool(address)', config.pool));
assert.ok(sameAddress(await property.pool().call(), config.pool));
assert.equal(String(await property.remainingMintAllowance().call()), '0');
assert.equal(String(await pool.depositedProperties(state.address).call()), '0');

state.finalState = { totalSupplyUnits: String(await property.totalSupply().call()),
    ownerBalanceUnits: String(await property.balanceOf(config.recipient).call()),
    valueUnits: String(await property.getValue().call()), decimals: 6, whitelisted: true,
    pool: config.pool, depositedUnits: '0', deployedAt: String(await property.deployedAt().call()),
    nextMintPeriodStart: String(await property.nextMintPeriodStart().call()) };
state.finalBalanceSun = await tron.trx.getBalance(wallet.address);
state.totalFeeSun = Object.values(state.transactions).reduce((total, tx) => total + Number(tx.receipt.fee ?? 0), 0);
state.status = 'verified';
state.verifiedAt = new Date().toISOString();
await save();
console.log(JSON.stringify({ address: state.address, config, status: state.status,
    totalFeeTRX: state.totalFeeSun / 1000000, balanceTRX: state.finalBalanceSun / 1000000 }, null, 4));
