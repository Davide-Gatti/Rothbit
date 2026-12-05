import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { categoryCode, deploymentDirectory, initializerCall, preserveArtifact } from '../category-deployment.mjs';


test('Il deploy protegge il journal storico e richiede una directory dedicata', () => {

    assert.throws(() => deploymentDirectory({}, true), /storico protetto/);
    assert.throws(() => deploymentDirectory({ NILE_DEPLOYMENT_DIR: 'deployments/nile/../nile' }, true), /storico protetto/);
    assert.throws(() => deploymentDirectory({ NILE_DEPLOYMENT_DIR: '/tmp/new-deployment' }, true), /sottocartella/);
    assert.equal(deploymentDirectory({ NILE_DEPLOYMENT_DIR: 'deployments/nile/ita03a-v2' }, true), 'deployments/nile/ita03a-v2');
    assert.equal(deploymentDirectory({}), 'deployments/nile');
});


test('Il codice è obbligatorio e viene conservato senza normalizzazione', () => {

    assert.throws(() => categoryCode({}), /obbligatorio/);
    assert.throws(() => categoryCode({ TAG_CODE: '' }), /obbligatorio/);
    assert.equal(categoryCode({ TAG_CODE: 'ita03a ' }), 'ita03a ');
});


test('Gli artefatti archiviati sono idempotenti e non possono essere sostituiti', async() => {

    const directory = await mkdtemp(join(tmpdir(), 'rothbit-category-'));
    const path = join(directory, 'TAG.json');
    try {
        await preserveArtifact(path, { abi: ['old'] });
        const original = await readFile(path, 'utf8');
        await preserveArtifact(path, { abi: ['old'] });
        await assert.rejects(preserveArtifact(path, { abi: ['new'] }), /storico protetto/);
        assert.equal(await readFile(path, 'utf8'), original);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});


test('La verifica storica codifica la propria ABI e la nuova richiede il codice', async() => {

    const historical = JSON.parse(await readFile(new URL('../../deployments/nile/artifacts/LiquidityPool.json', import.meta.url), 'utf8'));
    const previous = initializerCall(historical.abi, 'usdt', 'tag', 'owner');
    assert.equal(previous.selector, 'initialize(address,address,address)');
    assert.deepEqual(previous.parameters, ['usdt', 'tag', 'owner']);

    const abi = [{ name: 'initialize', inputs: ['address', 'address', 'address', 'string'].map(type => ({ type })) }];
    const current = initializerCall(abi, 'usdt', 'tag', 'owner', 'ITA03A');
    assert.equal(current.selector, 'initialize(address,address,address,string)');
    assert.deepEqual(current.parameters, ['usdt', 'tag', 'owner', 'ITA03A']);
    assert.throws(() => initializerCall(abi, 'usdt', 'tag', 'owner'), /Categoria assente/);
});
