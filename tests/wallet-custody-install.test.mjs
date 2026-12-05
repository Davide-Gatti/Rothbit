import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, readFile, writeFile, rm, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'


test('custody installation is idempotent and rejects divergent files or versions before mutation', async t => {

    const patch = JSON.parse(await readFile(new URL('../patches/custody-v2.json', import.meta.url), 'utf8'))
    const root = await mkdtemp(path.join(tmpdir(), 'rothbit-custody-install-'))
    t.after(() => rm(root, { recursive: true, force: true }))
    for (const folder of ['scripts', 'patches']) await mkdir(path.join(root, folder))
    await copyFile(new URL('../scripts/apply-custody-patches.mjs', import.meta.url), path.join(root, 'scripts/apply-custody-patches.mjs'))
    await writeFile(path.join(root, 'patches/custody-v2.json'), JSON.stringify(patch))
    for (const [name, version] of Object.entries(patch.versions)) {
        const directory = path.join(root, 'node_modules', name)
        await mkdir(directory, { recursive: true })
        await writeFile(path.join(directory, 'package.json'), JSON.stringify({ name, version }))
    }
    for (const entry of patch.changes) {
        const target = path.join(root, 'node_modules', entry.file)
        await mkdir(path.dirname(target), { recursive: true })
        await writeFile(target, entry.after)
    }
    const run = () => spawnSync(process.execPath, [path.join(root, 'scripts/apply-custody-patches.mjs')], { encoding: 'utf8' })
    assert.equal(run().status, 0)
    assert.equal(run().status, 0)
    const changed = path.join(root, 'node_modules', patch.changes[0].file)
    await writeFile(changed, 'divergent dependency')
    const rejected = run()
    assert.notEqual(rejected.status, 0)
    assert.match(rejected.stderr, /Patch custody incompatibile/)
    assert.equal(await readFile(changed, 'utf8'), 'divergent dependency')
    await writeFile(changed, patch.changes[0].after)
    const name = Object.keys(patch.versions)[0]
    await writeFile(path.join(root, 'node_modules', name, 'package.json'), JSON.stringify({ version: 'unexpected' }))
    assert.match(run().stderr, /Versione inattesa/)
})
