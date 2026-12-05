import { fromBase58Check, fromBech32 } from 'bitcoinjs-lib/src/address'
import { isValidEthereumAddress } from './ethereumAddress'


export function isValidBitcoinAddress(value: string, walletNetwork: 'mainnet' | 'testnet' = 'mainnet'): boolean {

    const address = value.trim()
    try {
        const decoded = fromBase58Check(address)
        return walletNetwork === 'mainnet' ? decoded.version === 0 || decoded.version === 5
            : decoded.version === 111 || decoded.version === 196
    } catch {
        try {
            const decoded = fromBech32(address)
            if (decoded.prefix !== (walletNetwork === 'mainnet' ? 'bc' : 'tb')) return false
            if (decoded.version === 0) return decoded.data.length === 20 || decoded.data.length === 32
            return decoded.version >= 1 && decoded.version <= 16 && decoded.data.length >= 2 && decoded.data.length <= 40
        } catch {
            return false
        }
    }
}


export function canSendAsset(asset: string | undefined, network: string | null, address: string,
    walletNetwork: 'mainnet' | 'testnet' = 'mainnet'): boolean {

    if (asset === 'bitcoin' && network === 'blockchain') return isValidBitcoinAddress(address, walletNetwork)
    if ((asset === 'usdt' || asset === 'real-estate') && network === 'ethereum') return isValidEthereumAddress(address)
    return false
}


export function bitcoinAddressNotice(address: string, walletNetwork: 'mainnet' | 'testnet'): string {

    if (!address.trim() || isValidBitcoinAddress(address, walletNetwork)) return ''
    const otherNetwork = walletNetwork === 'mainnet' ? 'testnet' : 'mainnet'
    if (isValidBitcoinAddress(address, otherNetwork)) {
        return walletNetwork === 'testnet'
            ? 'Questo indirizzo è Bitcoin Mainnet. Il wallet usa Bitcoin Testnet: inserisci un indirizzo Testnet.'
            : 'Questo indirizzo è Bitcoin Testnet. Il wallet usa Bitcoin Mainnet: inserisci un indirizzo Mainnet.'
    }
    return 'Inserisci un indirizzo Bitcoin valido.'
}
