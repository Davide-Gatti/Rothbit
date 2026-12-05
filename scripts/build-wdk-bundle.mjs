import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { cp, mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { networks, protocols, options: { targets } } = require('../wdk.config.cjs')
const { dependencies } = require('../package.json')

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const generatedDir = path.join(projectRoot, '.wdk')
const bundleDir = path.join(projectRoot, '.wdk-bundle')
const entry = path.join(generatedDir, 'wdk-worklet.generated.js')
const imports = path.join(generatedDir, 'pack.imports.json')
const generatedPackage = path.join(generatedDir, 'package.json')
const bundle = path.join(bundleDir, 'wdk-worklet.bundle.js')
const bundlerCli = path.join(
  projectRoot,
  'node_modules',
  '@tetherto',
  'wdk-worklet-bundler',
  'bin',
  'wdk-worklet-bundler.js'
)
const barePackCli = path.join(projectRoot, 'node_modules', 'bare-pack', 'bin.js')

function runNode(script, args) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: projectRoot,
    stdio: 'inherit'
  })

  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`${path.basename(script)} terminato con codice ${result.status}`)
  }
}

// npm può installare file: come copie: incorpora sempre i moduli locali aggiornati.
for (const { package: name } of [...Object.values(networks), ...Object.values(protocols)]) {
  const dependency = dependencies[name]
  if (!dependency?.startsWith('file:')) continue
  const source = path.resolve(projectRoot, dependency.slice(5))
  const installed = path.join(projectRoot, 'node_modules', name)
  if (await realpath(source) !== await realpath(installed)) {
    await cp(source, installed, { recursive: true, filter: source => !source.includes('/node_modules/') })
  }
}

await mkdir(generatedDir, { recursive: true })
await mkdir(bundleDir, { recursive: true })

// beta.6 normally shells out through `npx`, which can fail with EPERM on a
// Windows-mounted WSL workspace. Source generation plus the same bare-pack
// invocation through the current Node executable is deterministic.
runNode(bundlerCli, ['generate', '--source-only'])
// The generated entry uses require(), even when the application package is ESM.
await writeFile(generatedPackage, '{"type":"commonjs"}\n', 'utf8')
await writeFile(imports, '{}\n', 'utf8')
runNode(barePackCli, [
  ...targets.flatMap(target => ['--host', target]),
  // ws uses pure JavaScript fallbacks when these optional Node addons are absent.
  '--defer',
  'bufferutil',
  '--defer',
  'utf-8-validate',
  '--linked',
  '--imports',
  imports,
  '--out',
  bundle,
  entry
])

// bare-worker prepara un secondo bundle: i binding devono restare risolvibili
// anche quando il loader del thread non eredita la mappa del worklet principale.
const serialized = { exports: {} }
Function('module', await readFile(bundle, 'utf8'))(serialized)
const packed = require('bare-bundle').from(serialized.exports)
for (const [filename, source, mode] of packed) {
  const imports = packed.resolutions[filename]
  const addons = Object.entries(imports ?? {}).filter(([, resolution]) =>
    typeof resolution?.addon === 'string' && resolution.addon.startsWith('linked:'))
  if (addons.length === 0) continue
  if (addons.length !== 1) throw new Error('Binding con più addon: ' + filename)
  const [specifier, { addon }] = addons[0]
  const binding = source.toString().trim()
  const direct = binding.match(/^module\.exports = require\.addon\((?:'([^']*)'|"([^"]*)")?\)$/)
  const nodeBinding = specifier === '.' && binding ===
    "require.addon = require('require-addon')\nmodule.exports = require.addon('.', __filename)"
  if ((!direct || (direct[1] ?? direct[2] ?? '.') !== specifier) && !nodeBinding) {
    throw new Error('Binding nativo inatteso: ' + filename)
  }
  const resolved = { ...imports, [addon]: { addon } }
  delete resolved[specifier]
  packed.write(filename, Buffer.from('module.exports = require.addon(' + JSON.stringify(addon) + ')\n'), {
    mode, imports: resolved
  })
}
packed.id = require('bare-bundle-id')(packed).toString('hex')
await writeFile(bundle, 'module.exports = ' + JSON.stringify(packed.toBuffer().toString()) + '\n')

await writeFile(
  path.join(generatedDir, 'index.js'),
  "const bundle = require('../.wdk-bundle/wdk-worklet.bundle.js')\nmodule.exports = { bundle }\n",
  'utf8'
)
await writeFile(
  path.join(generatedDir, 'index.d.ts'),
  'export const bundle: string\n',
  'utf8'
)

const { size } = await stat(bundle)
if (size === 0) {
  throw new Error(`Bundle WDK inatteso: ${size} byte`)
}

console.log(`[WDK] bundle Android arm64 e x64 generato (${size} byte)`)
