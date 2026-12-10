import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { TronWeb, utils } from 'tronweb';
import { deploymentDirectory, initializerCall } from './category-deployment.mjs';


process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const directory = deploymentDirectory();
const state = JSON.parse(await readFile(`${directory}/deployment.json`, 'utf8'));
assert.equal(state.status, 'verified');
assert.equal(state.chainId, 3448148188);
assert.equal(state.endpoint, 'https://nile.trongrid.io');

const tron = new TronWeb({ fullHost: state.endpoint });
tron.setAddress(state.owner);
const report = { checkedAt: new Date().toISOString(), chainId: state.chainId, transactions: {}, checks: {} };

async function request(path, body) {
    const response = await fetch(state.endpoint + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(20000)
    });
    if(!response.ok) throw new Error(`Nile: HTTP ${response.status}`);
    return response.json();
}

async function rpc(method, params) {
    const result = await request('/jsonrpc', { jsonrpc: '2.0', id: 1, method, params });
    if(result.error) throw new Error(`Nile JSON-RPC: ${result.error.message}`);
    return result.result;
}

function sameAddress(left, right) {
    assert.equal(TronWeb.address.toHex(left).toLowerCase(), TronWeb.address.toHex(right).toLowerCase());
}

assert.equal(BigInt(await rpc('eth_chainId', [])), 3448148188n);
let totalFee = 0;
for(const [name, saved] of Object.entries(state.transactions)) {
    const receipt = await tron.trx.getTransactionInfo(saved.txId);
    const transaction = await tron.trx.getConfirmedTransaction(saved.txId);
    assert.equal(receipt.id, saved.txId);
    assert.equal(transaction.ret[0].contractRet, 'SUCCESS');
    if(receipt.receipt?.result) assert.equal(receipt.receipt.result, 'SUCCESS');
    totalFee += Number(receipt.fee ?? 0);
    report.transactions[name] = { txId: receipt.id, block: receipt.blockNumber,
        feeSun: receipt.fee ?? 0, energy: receipt.receipt?.energy_usage_total, result: 'SUCCESS' };
}
assert.equal(totalFee, state.totalFeeSun);
report.totalFeeSun = totalFee;
report.coreDeploymentFeeSun = totalFee;

for(const [name, address] of Object.entries(state.contracts)) {
    const code = await rpc('eth_getCode', [`0x${TronWeb.address.toHex(address).slice(2)}`, 'latest']);
    assert.equal(createHash('sha256').update(Buffer.from(code.slice(2), 'hex')).digest('hex'), state.runtimeSha256[name]);
}
report.checks.runtimeHashes = 'passed';

const tagArtifact = JSON.parse(await readFile(`${directory}/artifacts/TAG.json`, 'utf8'));
const poolArtifact = JSON.parse(await readFile(`${directory}/artifacts/LiquidityPool.json`, 'utf8'));
const adminArtifact = JSON.parse(await readFile(`${directory}/artifacts/ProxyAdmin.json`, 'utf8'));
const tag = await tron.contract(tagArtifact.abi, state.contracts.TAG);
const pool = await tron.contract(poolArtifact.abi, state.contracts.TransparentUpgradeableProxy);
const admin = await tron.contract(adminArtifact.abi, state.contracts.ProxyAdmin);
sameAddress(await tag.owner().call(), state.owner);
sameAddress(await pool.owner().call(), state.owner);
sameAddress(await admin.owner().call(), state.owner);
sameAddress(await tag.pool().call(), state.contracts.TransparentUpgradeableProxy);
sameAddress(await pool.USDT().call(), state.usdt);
sameAddress(await pool.TAG().call(), state.contracts.TAG);
report.checks.ownersAndLinks = 'passed';
if(state.tagCode !== undefined) {
    assert.equal(await tag.getTAG().call(), state.tagCode);
    assert.equal(await tag.symbol().call(), state.tagCode);
    assert.equal(await pool.poolTAG().call(), state.tagCode);
    report.checks.category = state.tagCode;
}

for(const [key, method] of [ ['tagSupply', tag.totalSupply], ['tagValue', tag.getValue],
    ['reserveUSDT', pool.reserveUSDT], ['reserveTAG', pool.reserveTAG], ['totalLiquidity', pool.totalLiquidity] ]) {
    const value = String(await method().call());
    assert.equal(value, '0');
    report.checks[key] = value;
}

for(const label of ['admin', 'implementation']) {
    const position = `0x${(BigInt(TronWeb.sha3(`eip1967.proxy.${label}`)) - 1n).toString(16).padStart(64, '0')}`;
    const proxy = `0x${TronWeb.address.toHex(state.contracts.TransparentUpgradeableProxy).slice(2)}`;
    const value = await rpc('eth_getStorageAt', [proxy, position, 'latest']);
    sameAddress(`41${value.slice(-40)}`, state.contracts[label === 'admin' ? 'ProxyAdmin' : 'LiquidityPool']);
}
report.checks.proxySlots = 'passed';

// Simulazioni senza firma o broadcast: verificare anche il motivo del revert.
async function expectRevert(name, address, abi, values, selector, expectedPrefix) {
    const result = await request('/wallet/triggerconstantcontract', {
        owner_address: TronWeb.address.toHex(state.owner),
        contract_address: TronWeb.address.toHex(address), function_selector: selector,
        parameter: utils.abi.encodeParamsV2ByABI(abi, values).slice(2), visible: false
    });
    // result.result riguarda la richiesta; il revert TVM e nel messaggio e nei dati.
    assert.equal(TronWeb.toUtf8(result.result?.message ?? ''), 'REVERT opcode executed',
        `${name} deve essere rifiutata`);
    assert.ok(result.constant_result?.[0]?.startsWith(expectedPrefix), `${name}: motivo del revert inatteso`);
    report.checks[name] = { result: 'rejected as expected', revertData: result.constant_result[0] };
}

const initialization = initializerCall(poolArtifact.abi, state.usdt, state.contracts.TAG, state.owner, state.tagCode);
const initializationError = TronWeb.sha3('InvalidInitialization()').slice(2, 10);
for(const [name, address] of [
    ['proxyCannotReinitialize', state.contracts.TransparentUpgradeableProxy],
    ['implementationCannotInitialize', state.contracts.LiquidityPool]
]) {
    await expectRevert(name, address, initialization.initializer, initialization.parameters,
        initialization.selector, initializationError);
}

const mint = tagArtifact.abi.find(entry => entry.name === 'mint');
const poolOnly = '08c379a0' + utils.abi.encodeParams(['string'], ['Caller must be pool']).slice(2);
await expectRevert('ownerCannotMintTAG', state.contracts.TAG, mint, [state.owner, '1'],
    'mint(address,uint256)', poolOnly);

let propertyState;
try {
    propertyState = JSON.parse(await readFile(`${directory}/property.json`, 'utf8'));
} catch(error) {
    if(error.code !== 'ENOENT') throw error;
}

if(propertyState) {
    assert.equal(propertyState.status, 'verified', 'Deployment Property ancora incompleto');
    const propertyArtifact = JSON.parse(await readFile(`${directory}/artifacts/Property.json`, 'utf8'));
    const property = await tron.contract(propertyArtifact.abi, propertyState.address);
    const config = propertyState.config;

    let propertyFee = 0;
    for(const [name, saved] of Object.entries(propertyState.transactions)) {
        const receipt = await tron.trx.getTransactionInfo(saved.txId);
        const transaction = await tron.trx.getConfirmedTransaction(saved.txId);
        assert.equal(receipt.id, saved.txId);
        assert.equal(transaction.ret[0].contractRet, 'SUCCESS');
        if(receipt.receipt?.result) assert.equal(receipt.receipt.result, 'SUCCESS');
        propertyFee += Number(receipt.fee ?? 0);
        report.transactions[name] = { txId: receipt.id, block: receipt.blockNumber,
            feeSun: receipt.fee ?? 0, energy: receipt.receipt?.energy_usage_total, result: 'SUCCESS' };
    }
    assert.equal(propertyFee, propertyState.totalFeeSun);
    report.propertyDeploymentFeeSun = propertyFee;
    report.totalFeeSun = totalFee + propertyFee;

    const code = await rpc('eth_getCode', [`0x${TronWeb.address.toHex(propertyState.address).slice(2)}`, 'latest']);
    assert.equal(createHash('sha256').update(Buffer.from(code.slice(2), 'hex')).digest('hex'), propertyState.runtimeSha256);
    assert.equal(await property.name().call(), config.name);
    assert.equal(await property.symbol().call(), config.symbol);
    if(state.tagCode !== undefined) {
        assert.equal(config.tagCode, state.tagCode);
        assert.equal(await property.getTAG().call(), state.tagCode);
    }
    assert.equal(Number(await property.decimals().call()), 6);
    assert.equal(String(await property.totalSupply().call()), propertyState.finalState.totalSupplyUnits);
    let transfer;
    try { transfer = JSON.parse(await readFile(`${directory}/property-transfer.json`, 'utf8')); }
    catch(error) { if(error.code !== 'ENOENT') throw error; }
    if(transfer) {
        assert.equal(transfer.status, 'verified');
        assert.equal(transfer.config.contract, propertyState.address);
        const saved = transfer.transactions['Property.transfer'];
        const receipt = await tron.trx.getTransactionInfo(saved.txId);
        const transaction = await tron.trx.getConfirmedTransaction(saved.txId);
        assert.equal(receipt.id, saved.txId);
        assert.equal(transaction.ret[0].contractRet, 'SUCCESS');
        assert.equal(receipt.receipt.result, 'SUCCESS');
        assert.equal(String(await property.balanceOf(transfer.config.sender).call({ confirmed: true })), transfer.after.sender);
        assert.equal(String(await property.balanceOf(transfer.config.recipient).call({ confirmed: true })), transfer.after.recipient);
        report.transactions['Property.transfer'] = { txId: saved.txId, block: receipt.blockNumber,
            feeSun: receipt.fee, result: 'SUCCESS' };
        report.propertyTransferFeeSun = receipt.fee;
        report.totalFeeSun += receipt.fee;
        report.checks.propertyTransfer = { ...transfer.config, after: transfer.after, result: 'passed' };
    } else {
        assert.equal(String(await property.balanceOf(config.recipient).call()), propertyState.finalState.ownerBalanceUnits);
    }
    assert.equal(String(await property.getValue().call()), config.valueUnits);
    assert.equal(String(await property.deployedAt().call()), propertyState.finalState.deployedAt);
    sameAddress(await property.owner().call(), config.owner);
    sameAddress(await property.pool().call(), config.pool);
    assert.equal(await pool.allowedProperties(propertyState.address).call(), true);
    assert.equal(String(await pool.depositedProperties(propertyState.address).call()), '0');
    report.checks.property = { address: propertyState.address, config, result: 'passed' };

    const annualMint = propertyArtifact.abi.find(entry => entry.name === 'mint');
    const annualLimit = '08c379a0' + utils.abi.encodeParams(['string'], ['Annual mint limit exceeded']).slice(2);
    await expectRevert('propertyCannotMintBeforeFirstYear', propertyState.address, annualMint,
        [config.recipient, '1'], 'mint(address,uint256)', annualLimit);

    const setPool = propertyArtifact.abi.find(entry => entry.name === 'setPool');
    const alreadySet = '08c379a0' + utils.abi.encodeParams(['string'], ['Pool already set']).slice(2);
    await expectRevert('propertyCannotRelinkPool', propertyState.address, setPool,
        [config.pool], 'setPool(address)', alreadySet);
}

report.walletBalanceSun = await tron.trx.getBalance(state.owner);
report.status = 'passed';
await writeFile(process.env.NILE_VERIFICATION_REPORT ?? `${directory}/verification.json`, JSON.stringify(report, null, 4) + '\n');
console.log(JSON.stringify(report, null, 4));
