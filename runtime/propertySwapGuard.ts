import { Interface } from 'ethers'
import { verifiedPropertySwapGuard } from './propertySwapGuardDeployment'
import { ethereumChainId, type WalletNetwork } from './walletConfig'


export const propertySwapGuardAbi = new Interface([
    'function checkpoint(address)', 'function requireIncrease(address,uint256)',
    'event BalanceIncreaseChecked(address indexed account,address indexed token,uint256 beforeBalance,uint256 afterBalance,uint256 minimumIncrease)'
])


export function propertySwapGuard(network: WalletNetwork) {

    if (network !== 'testnet' || !verifiedPropertySwapGuard || verifiedPropertySwapGuard.chainId !== ethereumChainId(network)) {
        throw new Error('Vendita immobile non ancora disponibile su questa rete')
    }
    return verifiedPropertySwapGuard
}
