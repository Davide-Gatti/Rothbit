import assert from 'node:assert/strict';
import { Contract, TypedDataEncoder } from 'ethers';
import { artifact, connect, read } from './governance-sepolia.mjs';


async function run() {

    const { provider, send, confirm } = await connect(process.env.GOVERNANCE_SIGNER_DIR);
    const target = process.env.GOVERNANCE_ADDRESS ?? read('deployments/ethereum/sepolia/ITA03A-governance-v3/manifest.json').addresses.Governance;
    const governance = new Contract(target, artifact('Governance').abi, provider);
    const domain = TypedDataEncoder.hashDomain({
        name: 'Governance', version: '3', chainId: 11155111, verifyingContract: target,
    });
    assert.equal(await governance.domainSeparator(), domain, 'Expected Governance V3');
    const fees = new Contract(await governance.fees(), artifact('PropertyFees').abi, provider);
    const property = await governance.property();
    assert.equal(await fees.governance(), governance.target);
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

    // Se rimangono troppe variazioni, registra un gruppo e prosegui alla prossima invocazione.
    if (!await fees.refreshTerms.staticCall()) {
        await submit(fees.refreshTerms);
        return;
    }

    const state = Number(await governance.mandateStatus());
    console.log('Governance', target, 'status', state);
    // Expired sincronizza il saldo libero. AwaitingPayment attende la firma del subentrante.
    if (state === 4 || (state === 6 && !(await governance.terminated()))) await submit(governance.syncGovernance);
}

if (process.argv[1]?.endsWith('/sync-governance.mjs')) run().catch(error => {
    console.error(error.code === 'ERR_ASSERTION' ? error.message : error.shortMessage ?? error.code ?? error.name, error.reason ?? '');
    process.exitCode = 1;
});
