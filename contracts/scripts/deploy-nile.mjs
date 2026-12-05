import { createHash } from 'node:crypto';
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { TronWeb, utils } from 'tronweb';
import { categoryCode, deploymentDirectory, preserveArtifact, initializerCall } from './category-deployment.mjs';


process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const endpoint = 'https://nile.trongrid.io';
const usdt = 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf';
const directory = deploymentDirectory(process.env, true);
const tagCode = categoryCode();
const wallet = JSON.parse(await readFile('.deploy/nile-wallet.json', 'utf8'));

if(wallet.network !== 'nile' || wallet.chainId !== 3448148188
    || TronWeb.address.fromPrivateKey(wallet.privateKey) !== wallet.address) {
    throw new Error('Wallet locale Nile non valido.');
}

await chmod('.deploy/nile-wallet.json', 0o600);
await mkdir('.deploy/transactions', { recursive: true, mode: 0o700 });
await mkdir(directory, { recursive: true });

const tron = new TronWeb({ fullHost: endpoint });
tron.setAddress(wallet.address);

const manifest = JSON.parse(await readFile('out-tron/deploy/manifest.json', 'utf8'));
const artifacts = {};
for(const name of ['TAG', 'LiquidityPool', 'TransparentUpgradeableProxy', 'ProxyAdmin']) {
    artifacts[name] = JSON.parse(await readFile(`out-tron/deploy/${name}.json`, 'utf8'));
    const digest = createHash('sha256').update(Buffer.from(artifacts[name].bytecode, 'hex')).digest('hex');
    if(digest !== manifest.contracts[name].sha256
        || artifacts[name].compiler !== '0.8.31+commit.c2812a3d'
        || artifacts[name].evmVersion !== 'paris') {
        throw new Error(`Artefatto TRON non valido: ${name}`);
    }
}

let state;
try {
    state = JSON.parse(await readFile(`${directory}/deployment.json`, 'utf8'));
} catch(error) {
    if(error.code !== 'ENOENT') throw error;
    state = { network: 'nile', chainId: 3448148188, endpoint, owner: wallet.address,
        usdt, tagCode, scope: 'TAG e pool, senza Property e senza liquidita iniziale',
        createdAt: new Date().toISOString(), build: manifest, transactions: {}, contracts: {} };
}

if(state.status === 'verified') {
    throw new Error('Deployment già verificato: usare npm run verify:nile con la stessa NILE_DEPLOYMENT_DIR.');
}

if(state.tagCode !== tagCode
    || state.owner !== wallet.address || state.usdt !== usdt || state.chainId !== 3448148188
    || JSON.stringify(state.build) !== JSON.stringify(manifest)) {
    throw new Error('Il deployment salvato non corrisponde a wallet, rete o build corrente.');
}

await mkdir(`${directory}/artifacts`, { recursive: true });
for(const [name, artifact] of Object.entries(artifacts)) {
    await preserveArtifact(`${directory}/artifacts/${name}.json`, artifact);
}
await preserveArtifact(`${directory}/artifacts/manifest.json`, manifest);

async function save() {
    const temporary = `${directory}/deployment.json.tmp`;
    await writeFile(temporary, JSON.stringify(state, null, 4) + '\n');
    await rename(temporary, `${directory}/deployment.json`);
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

async function deploy(name, parameters) {
    const artifact = artifacts[name];
    const record = await send(name, async() => tron.transactionBuilder.createSmartContract({
        name, abi: artifact.abi, bytecode: artifact.bytecode, parameters,
        feeLimit: await feeLimit(), callValue: 0, userFeePercentage: 100,
        originEnergyLimit: 10000000
    }, wallet.address));
    if(!record.contractAddress) throw new Error(`Indirizzo mancante nella receipt: ${name}`);
    state.contracts[name] = record.contractAddress;
    await save();
    return record.contractAddress;
}

async function verifyCode(name, address) {
    const source = name === 'LiquidityPool' ? 'liquidityPool.sol' : `${name}.sol`;
    const artifact = JSON.parse(await readFile(`out-tron/${source}/${name}.json`, 'utf8'));
    // getContract restituisce il codice di creazione, non il runtime TVM.
    const bytecode = (await rpc('eth_getCode', [
        `0x${TronWeb.address.toHex(address).slice(2)}`, 'latest'
    ])).replace(/^0x/, '');
    const expected = Buffer.from(artifact.deployedBytecode.object.replace(/^0x/, ''), 'hex');
    const actual = Buffer.from(bytecode, 'hex');
    if(expected.length !== actual.length) throw new Error(`Dimensione bytecode inattesa: ${name}`);
    for(const references of Object.values(artifact.deployedBytecode.immutableReferences ?? {})) {
        for(const { start, length } of references) {
            expected.fill(0, start, start + length);
            actual.fill(0, start, start + length);
        }
    }
    if(!actual.equals(expected)) throw new Error(`Bytecode on-chain diverso dal build: ${name}`);
    return createHash('sha256').update(Buffer.from(bytecode, 'hex')).digest('hex');
}

if(BigInt(await rpc('eth_chainId', [])) !== 3448148188n) throw new Error('Il nodo non e Nile.');
const parameters = await tron.trx.getChainParameters();
for(const gate of ['getAllowTvmConstantinople', 'getAllowTvmIstanbul']) {
    if(parameters.find(parameter => parameter.key === gate)?.value !== 1) throw new Error(`Gate TVM assente: ${gate}`);
}

const quoteInfo = await tron.trx.getContract(usdt);
const quote = await tron.contract(quoteInfo.abi.entrys, usdt);
if(!quoteInfo.bytecode || await quote.symbol().call() !== 'USDT' || Number(await quote.decimals().call()) !== 6) {
    throw new Error('USDT Nile non verificato.');
}

state.usdtMetadata = { name: await quote.name().call(), symbol: 'USDT', decimals: 6,
    source: 'https://nileex.io/join/getJoinPage' };
state.initialBalanceSun ??= await tron.trx.getBalance(wallet.address);
await save();
console.log(`Nile, owner ${wallet.address}, saldo ${await tron.trx.getBalance(wallet.address) / 1000000} TRX`);

const tagAddress = await deploy('TAG', [wallet.address, tagCode]);
const tag = await tron.contract(artifacts.TAG.abi, tagAddress);
if(!sameAddress(await tag.owner().call(), wallet.address)) throw new Error('Owner TAG inatteso.');

const implementation = await deploy('LiquidityPool', []);
const initialization = initializerCall(artifacts.LiquidityPool.abi, usdt, tagAddress, wallet.address, tagCode);
const data = TronWeb.sha3(initialization.selector).slice(0, 10)
    + utils.abi.encodeParamsV2ByABI(initialization.initializer, initialization.parameters).slice(2);
const proxyAddress = await deploy('TransparentUpgradeableProxy', [implementation, wallet.address, data]);
const pool = await tron.contract(artifacts.LiquidityPool.abi, proxyAddress);

if(!sameAddress(await pool.owner().call(), wallet.address)
    || !sameAddress(await pool.USDT().call(), usdt)
    || !sameAddress(await pool.TAG().call(), tagAddress)
    || await tag.getTAG().call() !== tagCode
    || await tag.symbol().call() !== tagCode
    || await pool.poolTAG().call() !== tagCode) {
    throw new Error('Inizializzazione del proxy inattesa: non collegare TAG.');
}

async function slot(label) {
    const position = `0x${(BigInt(TronWeb.sha3(label)) - 1n).toString(16).padStart(64, '0')}`;
    const address = `0x${TronWeb.address.toHex(proxyAddress).slice(2)}`;
    const value = await rpc('eth_getStorageAt', [address, position, 'latest']);
    return TronWeb.address.fromHex(`41${value.slice(-40)}`);
}

const adminAddress = await slot('eip1967.proxy.admin');
if(!sameAddress(await slot('eip1967.proxy.implementation'), implementation)) {
    throw new Error('Slot implementazione inatteso.');
}
const admin = await tron.contract(artifacts.ProxyAdmin.abi, adminAddress);
if(!sameAddress(await admin.owner().call(), wallet.address)) throw new Error('Owner ProxyAdmin inatteso.');
state.contracts.ProxyAdmin = adminAddress;

state.runtimeSha256 = {};
for(const [name, address] of Object.entries(state.contracts)) {
    state.runtimeSha256[name] = await verifyCode(name, address);
}
await save();

await send('TAG.setPool', async() => {
    const transaction = await tron.transactionBuilder.triggerSmartContract(tagAddress, 'setPool(address)', {
        feeLimit: await feeLimit(), callValue: 0
    }, [{ type: 'address', value: proxyAddress }], wallet.address);
    if(!transaction.result?.result) throw new Error('Simulazione setPool non riuscita.');
    return transaction.transaction;
});

if(!sameAddress(await tag.pool().call(), proxyAddress)) throw new Error('Collegamento TAG inatteso.');
state.finalState = { tagSupply: String(await tag.totalSupply().call()), tagValue: String(await tag.getValue().call()),
    reserveUSDT: String(await pool.reserveUSDT().call()), reserveTAG: String(await pool.reserveTAG().call()),
    totalLiquidity: String(await pool.totalLiquidity().call()), tagPool: proxyAddress,
    poolOwner: wallet.address, adminOwner: wallet.address, tagCode };
if(Object.entries(state.finalState).some(([key, value]) =>
    ['tagSupply', 'tagValue', 'reserveUSDT', 'reserveTAG', 'totalLiquidity'].includes(key) && value !== '0')) {
    throw new Error('Stato iniziale economico inatteso.');
}

state.finalBalanceSun = await tron.trx.getBalance(wallet.address);
state.totalFeeSun = Object.values(state.transactions).reduce((total, record) => total + Number(record.receipt.fee ?? 0), 0);
state.status = 'verified';
state.verifiedAt = new Date().toISOString();
await save();
console.log(JSON.stringify({ status: state.status, contracts: state.contracts,
    totalFeeTRX: state.totalFeeSun / 1000000, finalBalanceTRX: state.finalBalanceSun / 1000000 }, null, 4));
