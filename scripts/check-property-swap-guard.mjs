// Solo letture pubbliche: nessun wallet, firma, chiave privata o invio di transazioni.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { JsonRpcProvider, getCreateAddress, keccak256, formatEther } from 'ethers'


const root = fileURLToPath(new URL('../', import.meta.url))
process.loadEnvFile(root + '.env.ethereum')
const account = JSON.parse(readFileSync(root + 'contracts/.deploy/sepolia/account.json', 'utf8'))
const artifact = JSON.parse(readFileSync(root + 'contracts/out/PropertySwapBalanceGuard.sol/PropertySwapBalanceGuard.json', 'utf8'))
const source = readFileSync(root + 'contracts/src/PropertySwapBalanceGuard.sol', 'utf8')
const provider = new JsonRpcProvider(process.env.ETHEREUM_RPC_URL)


try {
    assert.equal(process.env.ETHEREUM_CHAIN_ID, '11155111', 'Sepolia required')
    assert.equal((await provider.getNetwork()).chainId, 11155111n, 'RPC network mismatch')
    assert.equal(account.chainId, 11155111, 'Public account network mismatch')
    assert.equal(account.category, 'ITA03A', 'Public account category mismatch')
    const nonce = await provider.getTransactionCount(account.address, 'latest')
    assert.equal(await provider.getTransactionCount(account.address, 'pending'), nonce, 'Pending transaction: reconcile first')
    const predictedAddress = getCreateAddress({ from: account.address, nonce })
    assert.equal(await provider.getCode(predictedAddress), '0x', 'Predicted address already occupied')
    const estimate = await provider.estimateGas({ from: account.address, data: artifact.bytecode.object })
    const gasLimit = (estimate * 120n + 99n) / 100n
    const fees = await provider.getFeeData()
    assert(fees.maxFeePerGas != null, 'Missing network fees')
    const maximumFee = gasLimit * fees.maxFeePerGas
    assert(maximumFee <= 10000000000000000n, 'Deployment exceeds 0.01 test ETH')
    assert(await provider.getBalance(account.address) >= maximumFee, 'Insufficient Sepolia ETH')
    console.log(JSON.stringify({ mode: 'read-only', chainId: 11155111, signer: account.address, nonce, predictedAddress,
        gasLimit: gasLimit.toString(), maximumFeeETH: formatEther(maximumFee), creationHash: keccak256(artifact.bytecode.object),
        runtimeHash: keccak256(artifact.deployedBytecode.object), sourceHash: createHash('sha256').update(source).digest('hex') }, null, 4))
} catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    console.error(message.replaceAll(process.env.ETHEREUM_RPC_URL ?? '[not configured]', '[RPC configurato]'))
    process.exitCode = 1
} finally { provider.destroy() }
