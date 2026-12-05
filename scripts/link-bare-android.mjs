import { createRequire } from 'node:module'
import path from 'node:path'
import { rm, rename, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import link from 'bare-link'


const require = createRequire(import.meta.url)
const { options: { targets } } = require('../wdk.config.cjs')

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const staging = path.join(projectRoot, '.wdk-bundle', 'native-addons')
const destination = path.join(projectRoot, 'node_modules/react-native-bare-kit/android/src/main/addons')

// Rigenera soltanto gli artefatti nativi della build, senza conservare addon obsoleti.
await rm(staging, { recursive: true, force: true })
await mkdir(staging, { recursive: true })

for await (const resource of link(projectRoot, { hosts: targets, out: staging })) {
    console.log('[Bare Android]', resource)
}

await rm(destination, { recursive: true, force: true })
await rename(staging, destination)
