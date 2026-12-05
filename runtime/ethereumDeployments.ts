import type { EthereumPool, WalletNetwork } from './walletConfig'


// Deployment verificato: contracts/deployments/ethereum/sepolia/ITA03A/manifest.json.
export const sepoliaITA03A = {
    chainId: 11155111,
    usdt: '0xd077A400968890Eacc75cdc901F0356c943e4fDb',
    tag: '0x2c576091649dc83ea0c62F0e13967ea3b53112fB',
    pool: '0xb0a5F23C7C748A973203578bF56543751279dd15',
    category: 'ITA03A',
    deploymentBlock: 11884064,
    linkedBlock: 11884066,
} as const


export function localEthereumPools(network: WalletNetwork): EthereumPool[] {

    if (network !== 'testnet') return []
    return [{ address: sepoliaITA03A.pool, category: sepoliaITA03A.category,
        deploymentBlock: sepoliaITA03A.deploymentBlock }]
}
