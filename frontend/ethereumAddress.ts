import { getAddress } from 'ethers'


export function isValidEthereumAddress(address: string): boolean {

    try { return /^0x[0-9a-fA-F]{40}$/.test(address) && getAddress(address) !== '0x0000000000000000000000000000000000000000' }
    catch { return false }
}


export function ethereumAddressParameter(address: string): string {

    if (!isValidEthereumAddress(address)) throw new Error('Indirizzo Ethereum non valido')
    return address.slice(2).toLowerCase().padStart(64, '0')
}
