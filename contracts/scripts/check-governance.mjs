import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));

const slots = {
    BeneficiaryRegistry: { category: 1, assignments: 2, lending: 3, linkedAt: 4 },
    LendingPool: { USDT: 0, TAG: 1, tagPriceMaxAge: 9, feeHistory: 10 },
    Property: { _balances: 0, _totalSupply: 2, supplies: 7, pool: 13, custody: 14, expiringWallet: 15 },
    TAG: { _balances: 0, _totalSupply: 2, supplies: 7 },
    ConversionPool: { TAG: 0, allowedProperties: 1, depositedProperties: 2, poolTAG: 3, beneficiaryRegistry: 4 },
    Governance: { property: 0, fees: 1, pool: 2, designationRegistrar: 3, deedHash: 4, deedReference: 5,
        mandateCount: 6, initialDesignee: 7, designationNumber: 8, mandates: 9, destinationEnd: 10, successor: 11,
        nonces: 12, vacant: 13, __gap: 14 },
    PropertyFees: { property: 0, tag: 1, USDT: 2, treasury: 3, governance: 4, mandate: 5, accounts: 10, registry: 11 },
};

const write = process.argv.includes('--write');
if (write) mkdirSync('abi/governance-v3', { recursive: true });
for (const [name, expected] of Object.entries(slots)) {

    const { storageLayout, abi, deployedBytecode } = JSON.parse(readFileSync(`out/${name}.sol/${name}.json`));
    for (const [label, slot] of Object.entries(expected)) {
        const field = storageLayout.storage.find(item => item.label === label);
        assert.equal(field?.slot, String(slot), name + '.' + label);
        assert.equal(field.offset, 0, name + '.' + label);
    }
    if (name === 'Property' || name === 'Governance') {
        const [label, slot, offset] = name === 'Property' ? ['burnAt', '15', 20] : ['awaitingPayment', '13', 1];
        const field = storageLayout.storage.find(item => item.label === label);
        assert.equal(field?.slot, slot, label);
        assert.equal(field.offset, offset, label);
    }
    if (name === 'LendingPool') {
        for (const [label, value] of [['struct BalanceHistory.Checkpoint', 'balance'], ['struct LendingFeeHistory.Point', 'shares']]) {

            const point = Object.values(storageLayout.types).find(item => item.label === label);
            assert.equal(point?.numberOfBytes, '64', label);
            assert.deepEqual(point.members.map(item => [item.label, item.slot, item.offset]), [['timestamp', '0', 0], [value, '1', 0]]);
        }
    }
    const size = (deployedBytecode.object.length - 2) / 2;
    assert(size <= 24576, name);
    console.log(name, size, 'bytes');
    const functions = abi.filter(item => item.type === 'function').map(item => item.name);
    if (name === 'Governance') {
        for (const removed of ['suspension', 'candidateMinimum', 'removeSuccessor', 'vote', 'nominate', 'recordOutcome', 'recordSnapshot', 'getConsultation', 'propose', 'PROPOSAL_MINIMUM', 'CANDIDATE_MINIMUM']) assert(!functions.includes(removed));
        for (const method of ['claimExpiredMandate', 'liquidateMandate', 'setSuccessor', 'claimMandate', 'syncGovernance', 'transferMandate', 'acceptSuccession', 'renewMandate', 'renewAfterPayment']) assert(functions.includes(method));
    }
    if (name === 'ConversionPool') assert(!functions.includes('onPropertyMint') && functions.includes('onPropertyBurn'));
    if (name === 'LendingPool' || name === 'BeneficiaryRegistry') assert(!functions.includes('feeIntegral') && functions.includes('feeBalanceAt'));
    if (name === 'PropertyFees') {
        for (const removed of ['depositedAt', 'canStartMandate', 'statusAt', 'baseCollateral', 'depositTAG', 'withdrawTAG']) assert(!functions.includes(removed));
        for (const method of ['takeoverQuote', 'collateral', 'position', 'depositedBalance']) assert(functions.includes(method));
        assert.deepEqual(storageLayout.storage.map(field => field.label), Object.keys(expected));
        const mandate = storageLayout.storage.find(field => field.label === 'mandate');
        assert.deepEqual(storageLayout.types[mandate.type].members.map(field => field.label),
            ['wallet', 'updatedAt', 'endsAt', 'value', 'supply', 'rate']);
    }
    if (name === 'Property') assert(!functions.includes('mint') && !functions.includes('burn') && functions.includes('burnExpiredBalance') && !functions.includes('burnExpiredCollateral'));
    const output = `abi/governance-v3/${name}.json`;
    const content = JSON.stringify(abi, null, 2) + '\n';
    if (write) writeFileSync(output, content);
    else assert.equal(readFileSync(output, 'utf8'), content, output);
}
