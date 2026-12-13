import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { Contract, encodeRlp, keccak256, toBeHex, toQuantity } from 'ethers';
import { artifact, connect, read } from './dao-sepolia.mjs';


function integer(value) {
    return BigInt(value) === 0n ? '0x' : toBeHex(BigInt(value));
}


// Ricostruisce l'intestazione dalle risposte JSON-RPC e ne verifica l'hash prima della firma.
export function header(block) {

    const fields = [block.parentHash, block.sha3Uncles, block.miner, block.stateRoot,
        block.transactionsRoot, block.receiptsRoot, block.logsBloom, integer(block.difficulty),
        integer(block.number), integer(block.gasLimit), integer(block.gasUsed), integer(block.timestamp),
        block.extraData, block.mixHash, block.nonce, integer(block.baseFeePerGas), block.withdrawalsRoot];

    if (block.blobGasUsed != null) fields.push(integer(block.blobGasUsed), integer(block.excessBlobGas), block.parentBeaconBlockRoot);
    if (block.requestsHash != null) fields.push(block.requestsHash);
    if (block.blockAccessListHash != null) fields.push(block.blockAccessListHash);
    if (block.slotNumber != null) fields.push(integer(block.slotNumber));

    const encoded = encodeRlp(fields);
    assert.equal(keccak256(encoded), block.hash, 'Unknown block header');
    return encoded;
}


async function run() {

    const { provider, send, confirm } = await connect(process.env.DAO_SIGNER_DIR);
    const target = process.env.DAO_ADDRESS ?? read('deployments/ethereum/sepolia/ITA03A-dao-v2/manifest.json').addresses.PropertyDAO;
    const dao = new Contract(target, artifact('PropertyDAO').abi, provider);
    const fees = new Contract(await dao.fees(), artifact('PropertyFees').abi, provider);
    const property = await dao.property();
    assert.equal(await fees.dao(), dao.target);
    assert.equal(await fees.property(), property);
    const broadcast = process.argv.includes('--broadcast');

    async function submit(action, ...args) {

        const tx = await action.populateTransaction(...args);
        await provider.call(tx);
        console.log(action.name, 'gas', String(await provider.estimateGas(tx)));
        if (!broadcast) return;
        const hash = await send(tx);
        console.log(hash);
        await confirm(hash);
    }

    // Recupera gli arretrati in gruppi di 24 prima di leggere la sospensione.
    const now = BigInt((await provider.getBlock('latest')).timestamp);
    const next = await fees.nextTermsAt();
    const end = await dao.mandateExpiration();
    if (next && next < end && next <= now) await submit(fees.refreshTerms);

    const state = Number(await dao.mandateStatus());
    console.log('DAO', target, 'status', state);
    if ([4, 5, 7].includes(state) || (state === 9 && !(await dao.terminated()))) await submit(dao.syncDAO);

    const index = await dao.consultationCount();
    if (!index || Number(await dao.mandateStatus()) !== 6) return;
    const vote = await dao.getConsultation(index);
    if (vote.snapshotReady) return;

    const height = toQuantity(vote.snapshotBlock);
    const block = await provider.send('eth_getBlockByNumber', [height, false]);
    assert.equal(block.hash, vote.snapshotHash);
    let proof;
    for (let attempt = 0; ; attempt++) {
        try {
            proof = await provider.send('eth_getProof', [property, [toBeHex(2, 32)], height]);
            break;
        } catch (error) {
            if (attempt >= 3 || error.error?.message !== 'header not found') throw error;
            await wait(12000);
        }
    }
    assert.equal(proof.codeHash, await dao.propertyCodeHash());
    await submit(dao.recordSnapshot, index, header(block), proof.accountProof, proof.storageProof[0].proof);
    if (broadcast) {
        const updated = await dao.getConsultation(index);
        assert(updated.snapshotReady && updated.eligibleWeight === BigInt(proof.storageProof[0].value));
        console.log('Snapshot', height, updated.eligibleWeight.toString());
    }
}

if (process.argv[1]?.endsWith('/sync-dao.mjs')) run().catch(error => {
    console.error(error.code === 'ERR_ASSERTION' ? error.message : error.shortMessage ?? error.code ?? error.name, error.reason ?? '');
    process.exitCode = 1;
});
