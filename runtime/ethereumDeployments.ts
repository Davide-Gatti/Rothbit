import type { EthereumPool, WalletNetwork } from './walletConfig'


export type ConversionDeployment = {
    chainId: number; tag: string; pool: string; category: string; deploymentBlock: number; linkedBlock: number
}

// Popolato soltanto con un deployment verificato su Sepolia.
export const sepoliaConversionDeployments: readonly ConversionDeployment[] = [{
    "chainId": 11155111,
    "tag": "0xd3A6790BA272932171F394cBee947e00eeF8DC10",
    "pool": "0x6f4de692A7375dc14D12BA636bE567a6F93844a2",
    "category": "ITA03A",
    "deploymentBlock": 12310330,
    "linkedBlock": 12310332
}]

export function localEthereumPools(network: WalletNetwork): EthereumPool[] {

    if (network !== 'testnet') return []
    return sepoliaConversionDeployments.map(deployed => ({
        address: deployed.pool, category: deployed.category, deploymentBlock: deployed.deploymentBlock
    }))
}
