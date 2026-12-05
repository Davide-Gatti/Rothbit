import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { JsonRpcProvider, ContractFactory, Wallet, getCreateAddress, keccak256, formatEther } from 'ethers'


const root = fileURLToPath(new URL('../', import.meta.url))
process.loadEnvFile(root + '../.env.ethereum')
const plan = JSON.parse(readFileSync(root + 'verification/property-swap-guard/plan.json', 'utf8'))
const account = JSON.parse(readFileSync(root + '.deploy/sepolia/account.json', 'utf8'))
const artifact = JSON.parse(readFileSync(root + 'out/PropertySwapBalanceGuard.sol/PropertySwapBalanceGuard.json', 'utf8'))
const source = readFileSync(root + 'src/PropertySwapBalanceGuard.sol', 'utf8')
const provider = new JsonRpcProvider(process.env.ETHEREUM_RPC_URL)
const creationHash = keccak256(artifact.bytecode.object), runtimeHash = keccak256(artifact.deployedBytecode.object)
const sourceHash = createHash('sha256').update(source).digest('hex')
const journalPath = root + '.deploy/sepolia/property-swap-guard.json'
let journal = existsSync(journalPath) ? JSON.parse(readFileSync(journalPath, 'utf8')) : undefined
const save = () => {
    writeFileSync(journalPath + '.tmp', JSON.stringify(journal, null, 4) + '\n', { mode: 0o600 })
    renameSync(journalPath + '.tmp', journalPath)
}


async function limits(tx) {
    const gas = await provider.estimateGas({ ...tx, from: account.address })
    const gasLimit = (gas * 120n + 99n) / 100n, fees = await provider.getFeeData()
    assert(fees.maxFeePerGas != null && fees.maxPriorityFeePerGas != null, 'Missing EIP-1559 fees')
    assert(gasLimit * fees.maxFeePerGas <= BigInt(plan.proposedMaximumFeeWei), 'Deployment exceeds reviewed test ETH limit')
    assert(await provider.getBalance(account.address) >= gasLimit * fees.maxFeePerGas, 'Insufficient Sepolia ETH')
    return { gasLimit, maxFeePerGas: fees.maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas }
}


try {
    assert.equal(plan.status, 'prepared-not-deployed', 'Missing reviewed deployment plan')
    assert.equal(plan.chainId, 11155111, 'Plan chain mismatch')
    assert.equal(account.address.toLowerCase(), plan.signer.toLowerCase(), 'Plan signer mismatch')
    assert.equal(creationHash, plan.creationHash, 'Creation bytecode changed since review')
    assert.equal(runtimeHash, plan.runtimeHash, 'Runtime bytecode changed since review')
    assert.equal(sourceHash, plan.sourceHash, 'Source changed since review')
    assert.equal(process.env.ETHEREUM_CHAIN_ID, '11155111', 'Sepolia required')
    assert.equal((await provider.getNetwork()).chainId, 11155111n, 'RPC network mismatch')
    assert.equal(account.chainId, 11155111, 'Signer network mismatch')
    assert.equal(account.category, 'ITA03A', 'Signer category mismatch')
    const transaction = await new ContractFactory(artifact.abi, artifact.bytecode.object).getDeployTransaction()
    const nonce = journal?.nonce ?? await provider.getTransactionCount(account.address, 'latest')
    const address = getCreateAddress({ from: account.address, nonce })
    assert.equal(nonce, plan.nonce, 'Nonce moved since review: prepare a new deployment plan')
    assert.equal(address.toLowerCase(), plan.predictedAddress.toLowerCase(), 'Plan address mismatch')
    if (journal) {
        assert.equal(journal.creationHash, creationHash, 'Existing creation bytecode mismatch')
        assert.equal(journal.sourceHash, sourceHash, 'Existing source mismatch')
        assert.equal(journal.runtimeHash, runtimeHash, 'Existing runtime mismatch')
        assert.equal(journal.address.toLowerCase(), address.toLowerCase(), 'Existing address mismatch')
    }
    if (!process.argv.includes('--broadcast')) {
        assert(!journal?.hash, 'Existing deployment: reconcile receipt instead of preparing a new one')
        assert.equal(await provider.getTransactionCount(account.address, 'pending'), nonce, 'Pending transaction: reconcile first')
        const estimate = await limits(transaction)
        console.log(JSON.stringify({ mode: 'check', chainId: 11155111, signer: account.address, predictedAddress: address, nonce,
            gasLimit: estimate.gasLimit.toString(), maximumFeeETH: formatEther(estimate.gasLimit * estimate.maxFeePerGas),
            creationHash, runtimeHash, sourceHash }, null, 4))
    } else {
        if (!journal?.hash) {
            assert.equal(await provider.getTransactionCount(account.address, 'latest'), nonce, 'Confirmed nonce moved')
            assert.equal(await provider.getTransactionCount(account.address, 'pending'), nonce, 'Pending nonce moved')
            assert.equal(await provider.getCode(address), '0x', 'Predicted address already occupied')
            const estimate = await limits(transaction)
            const wallet = await Wallet.fromEncryptedJson(readFileSync(root + '.deploy/sepolia/ita03a-admin', 'utf8'),
                readFileSync(root + '.deploy/sepolia/password', 'utf8').trim())
            assert.equal(wallet.address.toLowerCase(), account.address.toLowerCase(), 'Signer mismatch')
            const signed = await wallet.signTransaction({ ...transaction, ...estimate, chainId: 11155111, nonce, type: 2 })
            journal = { chainId: 11155111, address, nonce, creationHash, runtimeHash, sourceHash, hash: keccak256(signed), signedTransaction: signed, status: 'signed' }
            save()
            await provider.broadcastTransaction(signed)
            journal.status = 'pending'; save()
            await provider.waitForTransaction(journal.hash, 2, 180000)
        }
        const receipt = await provider.getTransactionReceipt(journal.hash)
        assert(receipt?.status === 1 && receipt.contractAddress?.toLowerCase() === address.toLowerCase(), 'Deployment receipt unavailable or failed: reconcile manually')
        assert(await receipt.confirmations() >= 2, 'Wait for two confirmations')
        assert.equal((await provider.getBlock(receipt.blockNumber))?.hash, receipt.blockHash, 'Noncanonical deployment receipt')
        assert.equal(keccak256(await provider.getCode(address)), runtimeHash, 'Deployed runtime mismatch')
        journal.status = 'confirmed'; journal.receipt = receipt.toJSON(); save()
        const manifest = { chainId: 11155111, address, deploymentBlock: receipt.blockNumber, runtimeHash,
            creationHash, sourceHash, transactionHash: journal.hash, blockHash: receipt.blockHash }
        const output = root + 'deployments/ethereum/sepolia/ITA03A/property-swap-guard/'
        mkdirSync(output, { recursive: true })
        writeFileSync(output + 'manifest.json', JSON.stringify(manifest, null, 4) + '\n')
        writeFileSync(output + 'receipt.json', JSON.stringify(receipt.toJSON(), null, 4) + '\n')
        writeFileSync(output + 'PropertySwapBalanceGuard.json', JSON.stringify(artifact, null, 4) + '\n')
        writeFileSync(output + 'PropertySwapBalanceGuard.sol', source)
        const descriptor = { chainId: 11155111, address, deploymentBlock: receipt.blockNumber, runtimeHash }
        writeFileSync(root + '../runtime/propertySwapGuardDeployment.ts',
            '// Deployment verificato: contracts/deployments/ethereum/sepolia/ITA03A/property-swap-guard/manifest.json.\n' +
            'export type PropertySwapGuardDeployment = { chainId: number; address: string; deploymentBlock: number; runtimeHash: string }\n' +
            'export const verifiedPropertySwapGuard: PropertySwapGuardDeployment | null = ' + JSON.stringify(descriptor, null, 4) + '\n')
        console.log(JSON.stringify({ mode: 'verified', ...manifest }, null, 4))
    }
} catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    console.error(message.replaceAll(process.env.ETHEREUM_RPC_URL ?? '[not configured]', '[RPC configurato]'))
    process.exitCode = 1
} finally { provider.destroy() }
