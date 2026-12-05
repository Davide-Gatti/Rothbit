import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';


process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const historical = JSON.parse(await readFile('deployments/nile/artifacts/LiquidityPool.json', 'utf8')).storageLayout;
const current = JSON.parse(await readFile('out/liquidityPool.sol/LiquidityPool.json', 'utf8')).storageLayout;

// Il layout lineare storico deve restare identico; poolTAG occupa soltanto il nuovo slot finale.
for(let i = 0; i < historical.storage.length; i++) {

    const previous = historical.storage[i];
    const next = current.storage[i];
    for(const key of ['label', 'slot', 'offset', 'type']) {
        assert.equal(next[key], previous[key], `Storage incompatibile: ${previous.label}.${key}`);
    }
    assert.deepEqual(current.types[next.type], historical.types[previous.type]);
}
assert.equal(current.storage.length, historical.storage.length + 1);
const category = current.storage.at(-1);
assert.equal(category.label, 'poolTAG');
assert.equal(category.slot, '8');
assert.equal(category.offset, 0);
assert.equal(current.types[category.type].label, 'string');
console.log('Layout lineare confrontato con il riferimento storico; poolTAG aggiunto in coda allo slot 8.');
