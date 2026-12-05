import { sha256 } from '@noble/hashes/sha2.js'


const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'


// Base58Check TRON: prefisso 0x41, 20 byte di indirizzo e 4 byte di checksum.
export function isValidTronAddress(value: string): boolean {

    const address = value.trim()
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) return false
    let number = 0n
    for (const character of address) number = number * 58n + BigInt(alphabet.indexOf(character))
    const bytes = new Uint8Array(25)
    for (let index = 24; index >= 0; index--) {
        bytes[index] = Number(number & 255n)
        number >>= 8n
    }
    if (number !== 0n || bytes[0] !== 0x41) return false
    const checksum = sha256(sha256(bytes.subarray(0, 21)))
    return bytes.subarray(21).every((byte, index) => byte === checksum[index])
}


// Indirizzo EVM a 20 byte per il parametro ABI, senza prefisso TRON né checksum.
export function tronAddressParameter(address: string): string {

    if (!isValidTronAddress(address)) throw new Error('Indirizzo TRON non valido')
    let number = 0n
    for (const character of address) number = number * 58n + BigInt(alphabet.indexOf(character))
    return ((number >> 32n) & ((1n << 160n) - 1n)).toString(16).padStart(64, '0')
}
