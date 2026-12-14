import assert from 'node:assert/strict';
import { existsSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { Contract, ContractFactory, Interface, id, keccak256 } from 'ethers';
import { artifact, connect, read } from './governance-sepolia.mjs';


// Solo fixture Sepolia. Il token di prova ha mint libero.
async function integration() {

    const { provider, owner, category, send, confirm } = await connect();
    const file = '.deploy/sepolia/governance-v3.json';
    const deed = 'Rothbit Governance V3 Sepolia integration test';
    const config = { chainId: 11155111, owner, category, deed, testOnly: true };
    const journal = existsSync(file) ? read(file) : { config, transactions: {} };
    assert.deepEqual(journal.config, config);
    if (!process.argv.includes('--broadcast')) {
        console.log(config, 'Test wei', String(await provider.getBalance(owner)));
        return;
    }

    async function execute(name, request) {

        const data = await request;
        const inputs = { to: data.to ?? null, hash: keccak256(data.data) };
        let record = journal.transactions[name];
        if (record && process.env.RETRY_REVERTED === record.hash) {
            assert.deepEqual(record.inputs, inputs);
            const failed = await provider.getTransactionReceipt(record.hash);
            assert.equal(failed?.status, 0, 'Only confirmed reverted transactions can be retried');
            journal.reverted ??= [];
            journal.reverted.push({ name, ...record });
            record = undefined;
        }
        if (!record) {
            await send(data, hash => {
                record = journal.transactions[name] = { inputs, hash };
                writeFileSync(file + '.tmp', JSON.stringify(journal, null, 4));
                renameSync(file + '.tmp', file);
                console.log(name, hash);
            });
        }
        assert.deepEqual(record.inputs, inputs, 'Changed deployment inputs');
        const receipt = await confirm(record.hash);
        return receipt.contractAddress;
    }

    const addresses = {};
    async function deploy(name, args, label = name) {

        const { abi, bytecode } = artifact(name);
        const factory = new ContractFactory(abi, bytecode.object);
        const address = await execute(label, factory.getDeployTransaction(...args));
        assert.notEqual(await provider.getCode(address), '0x');
        addresses[label] = address;
        return new Contract(address, abi, provider);
    }

    async function proxy(name, args) {

        const implementation = await deploy(name, [], name + 'Implementation');
        const init = implementation.interface.encodeFunctionData('initialize', args);
        const instance = await deploy('TransparentUpgradeableProxy', [implementation.target, owner, init], name);
        return new Contract(instance.target, new Interface(artifact(name).abi), provider);
    }

    const tag = await deploy('TAG', [owner, category]);
    const pool = await proxy('ConversionPool', [tag.target, owner, category]);
    await execute('linkTag', tag.setPool.populateTransaction(pool.target));
    const property = await deploy('Property', ['Governance V3 Sepolia Test', 'TESTPROP', category, owner, owner, 500000000000n]);
    await execute('allow', pool.addAllowedProperty.populateTransaction(property.target));
    await execute('linkProperty', property.setPool.populateTransaction(pool.target));
    const usd = await deploy('FeesUSDT', []);
    assert.equal(await usd.decimals(), 6n);
    const fees = await proxy('PropertyFees', [property.target, usd.target, owner, owner]);
    const governance = await proxy('Governance', [property.target, id(deed), deed, fees.target, owner]);
    await execute('linkGovernance', fees.setGovernance.populateTransaction(governance.target));
    await execute('linkCustody', property.setCustody.populateTransaction(fees.target));
    const registry = await deploy('BeneficiaryRegistry', [owner]);
    await execute('linkRegistry', pool.setBeneficiaryRegistry.populateTransaction(registry.target));
    await execute('register', registry.register.populateTransaction(property.target));
    assert.equal(await fees.registry(), registry.target);
    assert.equal(await property.custody(), fees.target);
    assert.equal(await fees.governance(), governance.target);
    assert.equal(await governance.fees(), fees.target);
    const amount = await fees.collateral();
    assert.equal(amount, 2100000000000n);
    await execute('approve', property.approve.populateTransaction(fees.target, amount));
    await execute('deposit', fees.deposit.populateTransaction(amount));
    await execute('designation', governance.registerInitialDesignation.populateTransaction(owner));
    const direct = [owner, 0, '0x'];
    await execute('accept', governance.acceptInitialMandate.populateTransaction(1, id(deed), direct));
    await execute('resign', governance.resign.populateTransaction(1, direct));
    const debt = (await fees.position(owner)).debtUSDT;
    if (debt || journal.transactions.mintDebt) {
        const amountDue = journal.debt ?? String(debt);
        journal.debt = amountDue;
        await execute('mintDebt', usd.mint.populateTransaction(owner, amountDue));
        await execute('approveDebt', usd.approve.populateTransaction(fees.target, amountDue));
        await execute('payDebt', fees.pay.populateTransaction(amountDue));
    }
    await execute('claim', governance.claimMandate.populateTransaction(id(deed), direct));
    assert.equal(await governance.activeMandate(), 2n);
    assert.equal(await registry.activeCustody(id(category), owner), fees.target);
    assert.equal((await fees.position(owner)).active, true);

    const directory = 'deployments/ethereum/sepolia/ITA03A-governance-v3';
    mkdirSync(directory, { recursive: true });
    const output = directory + '/manifest.json';
    const manifest = { ...journal, addresses };
    if (existsSync(output)) assert.deepEqual(read(output), manifest);
    else writeFileSync(output, JSON.stringify(manifest, null, 4) + '\n', { flag: 'wx' });
    console.log('Governance', governance.target);
}

integration().catch(error => {
    console.error(error.code === 'ERR_ASSERTION' ? error.message : error.shortMessage ?? error.code ?? error.name, error.reason ?? '');
    process.exitCode = 1;
});
