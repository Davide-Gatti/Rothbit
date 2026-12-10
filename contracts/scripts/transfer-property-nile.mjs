import assert from 'node:assert/strict';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { TronWeb } from 'tronweb';
import { deploymentDirectory } from './category-deployment.mjs';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const directory = deploymentDirectory(process.env, true);
const endpoint = 'https://nile.trongrid.io';
const wallet = JSON.parse(await readFile('.deploy/nile-wallet.json', 'utf8'));
assert.equal(wallet.network, 'nile');
assert.equal(wallet.chainId, 3448148188);
assert.equal(TronWeb.address.fromPrivateKey(wallet.privateKey), wallet.address);
const tron = new TronWeb({ fullHost: endpoint });
tron.setAddress(wallet.address);
const deployment = JSON.parse(await readFile(`${directory}/property.json`, 'utf8'));
assert.equal(deployment.status, 'verified');
assert.equal(deployment.chainId, 3448148188);
assert.equal(deployment.config.tagCode, 'ITA03A');
assert.equal(deployment.config.valueUnits, '300000000000');
const artifact = JSON.parse(await readFile(`${directory}/artifacts/Property.json`, 'utf8'));
const config = { contract: deployment.address, sender: wallet.address,
    recipient: 'TXyANctgR92QW4RAGpHSYkPJ39GPcyo63U', amountUnits: '21000000000000' };
assert.ok(TronWeb.isAddress(config.recipient));
assert.notEqual(config.sender, config.recipient);
let state;
try { state = JSON.parse(await readFile(`${directory}/property-transfer.json`, 'utf8')); }
catch(error) {
    if(error.code !== 'ENOENT') throw error;
    state = { config, chainId: 3448148188, transactions: {}, createdAt: new Date().toISOString() };
}
assert.deepEqual(state.config, config);
async function save() {
    await writeFile(`${directory}/property-transfer.json.tmp`, JSON.stringify(state, null, 4) + '\n');
    await rename(`${directory}/property-transfer.json.tmp`, `${directory}/property-transfer.json`);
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
const property = await tron.contract(artifact.abi, config.contract);
assert.equal(await property.symbol().call(), deployment.config.symbol);
assert.equal(await property.getTAG().call(), deployment.config.tagCode);
assert.equal(String(await property.getValue().call()), deployment.config.valueUnits);
assert.ok(sameAddress(await property.pool().call(), deployment.config.pool));
assert.ok(sameAddress(await property.owner().call(), deployment.config.owner));
if(!state.transactions['Property.transfer']) {
    state.before = { sender: String(await property.balanceOf(config.sender).call()),
        recipient: String(await property.balanceOf(config.recipient).call()) };
    assert.equal(state.before.sender, config.amountUnits);
    await save();
}
await send('Property.transfer', async() => {
    const result = await tron.transactionBuilder.triggerSmartContract(config.contract, 'transfer(address,uint256)',
        { feeLimit: await feeLimit(), callValue: 0 }, [
            { type: 'address', value: config.recipient }, { type: 'uint256', value: config.amountUnits }
        ], config.sender);
    assert.ok(result.result?.result);
    return result.transaction;
});
// Letture sullo stato solidificato, dopo la conferma della receipt.
state.after = { sender: String(await property.balanceOf(config.sender).call({ confirmed: true })),
    recipient: String(await property.balanceOf(config.recipient).call({ confirmed: true })),
    owner: TronWeb.address.fromHex(await property.owner().call({ confirmed: true })),
    valueUnits: String(await property.getValue().call({ confirmed: true })) };
assert.equal(BigInt(state.after.sender), BigInt(state.before.sender) - BigInt(config.amountUnits));
assert.equal(BigInt(state.after.recipient), BigInt(state.before.recipient) + BigInt(config.amountUnits));
assert.ok(sameAddress(state.after.owner, deployment.config.owner));
assert.equal(state.after.valueUnits, deployment.config.valueUnits);
state.status = 'verified';
state.verifiedAt = new Date().toISOString();
state.totalFeeSun = state.transactions['Property.transfer'].receipt.fee ?? 0;
await save();
console.log(JSON.stringify({ config, after: state.after, txId: state.transactions['Property.transfer'].txId,
    feeTRX: state.totalFeeSun / 1000000, status: state.status }, null, 4));
