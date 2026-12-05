import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'


const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const patch = JSON.parse(await readFile(path.join(root, 'patches/custody-v2.json'), 'utf8'))
const hash = value => createHash('sha256').update(value).digest('hex')

// Controlla tutto prima di mutare: versioni inattese o patch divergenti fermano npm.
for (const [name, version] of Object.entries(patch.versions)) {
    const installed = JSON.parse(await readFile(path.join(root, 'node_modules', name, 'package.json'), 'utf8'))
    if (installed.version !== version) throw new Error('Versione inattesa per la patch: ' + name)
}
const pending = []
for (const item of patch.changes) {
    const target = path.join(root, 'node_modules', item.file)
    const current = await readFile(target, 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error
        return ''
    })
    if (hash(current) === hash(item.after)) continue
    if (hash(current) !== item.before && !item.previous?.includes(hash(current))) throw new Error('Patch custody incompatibile: ' + item.file)
    pending.push({ target, content: item.after })
}
for (const { target, content } of pending) {
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, content)
}
console.log('Patch custody v2 verificate: ' + patch.changes.length + ' file')
