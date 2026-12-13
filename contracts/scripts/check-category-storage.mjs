import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';


process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const historical = JSON.parse(await readFile('verification/legacy/LiquidityPool.sepolia-ita03a.storage.json', 'utf8')).storageLayout;
const current = JSON.parse(await readFile('out/liquidityPool.sol/LiquidityPool.json', 'utf8')).storageLayout;

// Il layout lineare deve corrispondere al deployment Sepolia ITA03A.
assert.equal(current.storage.length, historical.storage.length);
for(let i = 0; i < historical.storage.length; i++) {

    const previous = historical.storage[i];
    const next = current.storage[i];
    for(const key of ['label', 'slot', 'offset', 'type']) {
        assert.equal(next[key], previous[key], `Storage incompatibile: ${previous.label}.${key}`);
    }
    assert.deepEqual(current.types[next.type], historical.types[previous.type]);
}
console.log('Layout lineare uguale al riferimento Sepolia ITA03A, incluso poolTAG.');
