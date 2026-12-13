import assert from 'node:assert/strict';
import { existsSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { Contract, ContractFactory, Interface, id, keccak256 } from 'ethers';
import { artifact, connect, read } from './dao-sepolia.mjs';


// Solo fixture Sepolia. Il token di prova ha mint libero.
async function integration() {

    const { provider, owner, category, send, confirm } = await connect();
    const file = '.deploy/sepolia/dao-v2.json';
    const deed = 'Rothbit DAO V2 Sepolia integration test';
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
    const property = await deploy('Property', ['DAO V2 Sepolia Test', 'TESTPROP', category, owner, owner, 500000000000n]);
    await execute('allow', pool.addAllowedProperty.populateTransaction(property.target));
    await execute('linkProperty', property.setPool.populateTransaction(pool.target));
    const usd = await deploy('FeesUSDT', []);
    assert.equal(await usd.decimals(), 6n);
    const fees = await proxy('PropertyFees', [property.target, usd.target, owner, 1000000000000n, owner]);
    const dao = await proxy('PropertyDAO', [property.target, id(deed), deed, fees.target, owner]);
    await execute('linkDAO', fees.setDAO.populateTransaction(dao.target));
    await execute('linkCustody', property.setCustody.populateTransaction(fees.target));
    assert.equal(await property.custody(), fees.target);
    assert.equal(await fees.dao(), dao.target);
    assert.equal(await dao.fees(), fees.target);
    assert.equal(await dao.candidateMinimum(), 5250000000000n);
    const amount = await dao.candidateMinimum() + await fees.minimumExtra();
    await execute('approve', property.approve.populateTransaction(fees.target, amount));
    await execute('deposit', fees.deposit.populateTransaction(amount));
    await execute('designation', dao.registerInitialDesignation.populateTransaction(owner));
    const direct = [owner, 0, '0x'];
    await execute('accept', dao.acceptInitialMandate.populateTransaction(1, id(deed), direct));
    await execute('resign', dao.resign.populateTransaction(1, direct));
    await execute('open', dao.syncDAO.populateTransaction());
    assert.equal(await dao.consultationCount(), 1n);
    assert.equal(await dao.activeMandate(), 0n);

    const directory = 'deployments/ethereum/sepolia/ITA03A-dao-v2';
    mkdirSync(directory, { recursive: true });
    const output = directory + '/manifest.json';
    const manifest = { ...journal, addresses };
    if (existsSync(output)) assert.deepEqual(read(output), manifest);
    else writeFileSync(output, JSON.stringify(manifest, null, 4) + '\n', { flag: 'wx' });
    console.log('DAO', dao.target);
}

integration().catch(error => {
    console.error(error.code === 'ERR_ASSERTION' ? error.message : error.shortMessage ?? error.code ?? error.name, error.reason ?? '');
    process.exitCode = 1;
});
