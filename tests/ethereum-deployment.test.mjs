import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { sepoliaConversionDeployments, localEthereumPools } = await loadTypescript(new URL('../runtime/ethereumDeployments.ts', import.meta.url))
const manifest = JSON.parse(await readFile(new URL('../contracts/deployments/ethereum/sepolia/ITA03A-conversion-v1/manifest.json', import.meta.url)))


test('app deployment matches verified Sepolia receipt manifest and never enables mainnet', () => {

    for (const key of ['chainId', 'tag', 'pool', 'category', 'deploymentBlock', 'linkedBlock']) {
        assert.equal(sepoliaConversionDeployments[0][key], manifest[key])
    }
    assert.equal(manifest.verification.receipts, true)
    assert.equal(manifest.verification.runtimeBytecode, true)
    assert.equal(manifest.verification.tokenLinks, true)
    assert.deepEqual(localEthereumPools('mainnet'), [])
    assert.deepEqual(localEthereumPools('testnet'), [{ address: manifest.pool, category: 'ITA03A', deploymentBlock: manifest.deploymentBlock }])
})
