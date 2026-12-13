import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));

const slots = {
    Property: { _balances: 0, _totalSupply: 2, supplies: 7, pool: 13, custody: 14 },
    TAG: { _balances: 0, _totalSupply: 2, supplies: 7 },
    ConversionPool: { TAG: 0, allowedProperties: 1, depositedProperties: 2, poolTAG: 3 },
    PropertyDAO: { property: 0, consultations: 11, mandates: 12, candidates: 13, ballots: 14,
        choiceWeight: 15, destinationEnd: 16, successor: 17, nextElectionAt: 18, burnBlock: 19, nonces: 20, fees: 66 },
    PropertyFees: { property: 0, initialExtra: 4, dao: 5, mandate: 7, accounts: 13, deposits: 14,
        suspensionHistory: 15, propertyCustody: 17, tagCustody: 18, initialSupply: 19 },
};

const write = process.argv.includes('--write');
if (write) mkdirSync('abi/dao-v2', { recursive: true });
for (const [name, expected] of Object.entries(slots)) {

    const { storageLayout, abi, deployedBytecode } = JSON.parse(readFileSync(`out/${name}.sol/${name}.json`));
    for (const [label, slot] of Object.entries(expected)) {
        const field = storageLayout.storage.find(item => item.label === label);
        assert.equal(field?.slot, String(slot), name + '.' + label);
        assert.equal(field.offset, 0, name + '.' + label);
    }
    const size = (deployedBytecode.object.length - 2) / 2;
    assert(size <= 24576, name);
    console.log(name, size, 'bytes');
    const functions = abi.filter(item => item.type === 'function').map(item => item.name);
    if (name === 'PropertyDAO') {
        for (const removed of ['propose', 'PROPOSAL_MINIMUM', 'CANDIDATE_MINIMUM']) assert(!functions.includes(removed));
        for (const method of ['syncDAO', 'transferMandate', 'acceptSuccession', 'renewMandate']) assert(functions.includes(method));
    }
    if (name === 'Property') assert(!functions.includes('mint') && !functions.includes('burn'));
    const output = `abi/dao-v2/${name}.json`;
    const content = JSON.stringify(abi, null, 2) + '\n';
    if (write) writeFileSync(output, content);
    else assert.equal(readFileSync(output, 'utf8'), content, output);
}
