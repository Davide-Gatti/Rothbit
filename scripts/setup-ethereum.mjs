import { randomBytes } from 'node:crypto'
import { readFile, writeFile, chmod } from 'node:fs/promises'


const target = new URL('../.env.ethereum', import.meta.url)
try {
    const template = await readFile(new URL('../.env.ethereum.example', import.meta.url), 'utf8')
    await writeFile(target, template.replace('ETHEREUM_PROXY_TOKEN=', 'ETHEREUM_PROXY_TOKEN=' + randomBytes(32).toString('hex')), { flag: 'wx', mode: 0o600 })
    console.log('Creato .env.ethereum: configurare RPC, Pimlico, paymaster e token test verificati.')
} catch (error) {
    if (error.code !== 'EEXIST') throw error
    await chmod(target, 0o600)
    console.log('.env.ethereum esiste già; valori conservati.')
}
