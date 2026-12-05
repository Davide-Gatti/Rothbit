import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { loadTypescript } from './helpers/load-typescript.mjs'
import { keccak256 } from 'ethers'
import { createHash } from 'node:crypto'


const { sepoliaITA03A, localEthereumPools } = await loadTypescript(new URL('../runtime/ethereumDeployments.ts', import.meta.url))
const manifest = JSON.parse(await readFile(new URL('../contracts/deployments/ethereum/sepolia/ITA03A/manifest.json', import.meta.url)))


test('app deployment matches verified Sepolia receipt manifest and never enables mainnet', () => {

    for (const key of ['chainId', 'usdt', 'tag', 'pool', 'category', 'deploymentBlock', 'linkedBlock']) {
        assert.equal(sepoliaITA03A[key], manifest[key])
    }
    assert.equal(manifest.verification.receipts, true)
    assert.equal(manifest.verification.runtimeBytecode, true)
    assert.equal(manifest.verification.tokenLinks, true)
    assert.deepEqual(localEthereumPools('mainnet'), [])
    assert.deepEqual(localEthereumPools('testnet'), [{ address: manifest.pool, category: 'ITA03A', deploymentBlock: manifest.deploymentBlock }])
})


test('property sale enables only Sepolia with a guard matching its deployment receipt and bytecode', async () => {

    const { propertySwapGuard } = await loadTypescript(new URL('../runtime/propertySwapGuard.ts', import.meta.url))
    const path = '../contracts/deployments/ethereum/sepolia/ITA03A/property-swap-guard/'
    const read = async name => JSON.parse(await readFile(new URL(path + name, import.meta.url)))
    const deployed = await read('manifest.json'), receipt = await read('receipt.json')
    const artifact = await read('PropertySwapBalanceGuard.json'), guard = propertySwapGuard('testnet')
    for (const key of ['chainId', 'address', 'deploymentBlock', 'runtimeHash']) assert.equal(guard[key], deployed[key])
    assert.equal(guard.chainId, 11155111)
    assert.equal(receipt.status, 1)
    assert.equal(receipt.contractAddress.toLowerCase(), guard.address.toLowerCase())
    assert.equal(receipt.blockNumber, guard.deploymentBlock)
    assert.equal(receipt.hash, deployed.transactionHash)
    assert.equal(receipt.blockHash, deployed.blockHash)
    assert.equal(keccak256(artifact.bytecode.object), deployed.creationHash)
    assert.equal(keccak256(artifact.deployedBytecode.object), guard.runtimeHash)
    const source = await readFile(new URL('../contracts/src/PropertySwapBalanceGuard.sol', import.meta.url))
    assert.equal(createHash('sha256').update(source).digest('hex'), deployed.sourceHash)
    assert.throws(() => propertySwapGuard('mainnet'), /non ancora disponibile/)
})
