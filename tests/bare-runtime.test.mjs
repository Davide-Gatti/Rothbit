import assert from 'node:assert/strict'
import { readFile, readdir, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import test from 'node:test'


const require = createRequire(import.meta.url)
const root = new URL('../', import.meta.url)

test('WDK bundles Bitcoin and ERC-4337 Ethereum for Android arm64 and x64', async () => {

    const config = require('../wdk.config.cjs')
    assert.equal(config.transport, 'hrpc')
    assert.deepEqual(Object.keys(config.networks), ['bitcoin', 'ethereum'])
    assert.equal(config.networks.bitcoin.package, '@rothbit/wdk-bitcoin')
    assert.equal(config.networks.ethereum.package, '@tetherto/wdk-wallet-evm-erc-4337')
    assert.deepEqual(config.options.targets, ['android-arm64', 'android-x64'])
    assert.deepEqual(config.options.platforms, ['android'])
    const adapter = await readFile(new URL('modules/rothbit-wdk-bitcoin/index.cjs', root), 'utf8')
    assert.match(adapter, /require\('@tetherto\/wdk-wallet-btc'/)

})

test('runtime dependencies use pinned official WDK modules', async () => {

    const manifest = JSON.parse(await readFile(new URL('package.json', root), 'utf8'))
    assert.equal(manifest.dependencies['@tetherto/wdk'], '1.0.0-beta.14')
    assert.equal(manifest.dependencies['@tetherto/wdk-react-native-core'], '1.0.0-beta.14')
    assert.equal(manifest.dependencies['@tetherto/wdk-wallet-btc'], '1.0.0-beta.17')
    assert.equal(manifest.dependencies['@tetherto/wdk-wallet-evm-erc-4337'], '1.0.0-beta.20')
    assert.match(manifest.scripts.android, /android:prepare && node scripts\/start-dev\.mjs android$/)
    assert.equal(manifest.scripts['link:bare:android'], 'node scripts/link-bare-android.mjs')
})

test('the generated bundle resolves both managers and all its linked addons exist', async () => {

    const path = new URL('.wdk-bundle/wdk-worklet.bundle.js', root)
    assert.ok((await stat(path)).size > 0)
    const module = { exports: {} }
    // bare-pack writes a CommonJS export containing its serialized module bundle.
    Function('module', await readFile(path, 'utf8'))(module)
    const bundle = module.exports
    assert.match(bundle, /@rothbit\/wdk-bitcoin/)
    assert.match(bundle, /@tetherto\/wdk-wallet-evm-erc-4337/)
    const metadata = JSON.parse(bundle.split('\n')[1])
    const channel = metadata.resolutions['/node_modules/bare-channel/binding.js']['linked:libbare-channel.5.2.4.so']
    assert.equal(typeof channel, 'object', 'Bare module 7 requires the addon import condition')
    assert.match(channel.addon, /^linked:libbare-channel\./)
    const packed = require('bare-bundle').from(bundle)
    const binding = packed.read('/node_modules/bare-channel/binding.js').toString()
    assert.match(binding, /require\.addon\("linked:libbare-channel\.5\.2\.4\.so"\)/)
    for (const [filename, imports] of Object.entries(metadata.resolutions)) {
        for (const [specifier, resolution] of Object.entries(imports)) {
            if (!resolution?.addon?.startsWith('linked:')) continue
            assert.equal(specifier, resolution.addon, filename + ': native imports must survive thread repacking')
            assert.ok(packed.read(filename).toString().includes('require.addon(' + JSON.stringify(specifier) + ')'))
        }
    }
    const linked = [...new Set(bundle.match(/linked:[^"\\\s]+\.so/g))]
    assert.ok(linked.length > 0)
    for (const abi of ['arm64-v8a', 'x86_64']) {
        const directory = new URL('node_modules/react-native-bare-kit/android/src/main/addons/' + abi + '/', root)
        const files = await readdir(directory)
        assert.ok(files.length >= linked.length)
        for (const addon of linked) {
            assert.ok((await stat(new URL(addon.slice('linked:'.length), directory))).size > 0)
        }
    }
})

test('generated CommonJS entry is independent from app ESM mode', async () => {

    const manifest = JSON.parse(await readFile(new URL('.wdk/package.json', root), 'utf8'))
    assert.equal(manifest.type, 'commonjs')
})

test('React Native uses the official WDK provider and account proxies', async () => {

    const provider = await readFile(new URL('runtime/RothbitWdkProvider.tsx', root), 'utf8')
    assert.match(provider, /<WdkAppProvider/)
    assert.match(provider, /useAccount<BitcoinAccount>/)
    assert.match(provider, /useAccount<WalletAccountEvmErc4337>/)
    assert.match(provider, /bundle=\{\{ bundle \}\}/)
})

test('Android grants network access to the worklet', async () => {

    const { expo } = JSON.parse(await readFile(new URL('app.json', root), 'utf8'))
    assert.deepEqual(expo.plugins[1][1].android.buildArchs, ['arm64-v8a', 'x86_64'])
    assert.deepEqual(expo.android.permissions, ['android.permission.INTERNET'])
})

test('the packaged Bare runtime supports the minimum Android version advertised by the app', async () => {

    const { expo } = JSON.parse(await readFile(new URL('app.json', root), 'utf8'))
    const minimum = expo.plugins[1][1].android.minSdkVersion
    const directory = new URL('node_modules/react-native-bare-kit/android/libs/bare-kit/', root)
    const manifest = await readFile(new URL('AndroidManifest.xml', directory), 'utf8')
    const runtimeMinimum = Number(manifest.match(/android:minSdkVersion="(\d+)"/)?.[1])
    assert.ok(runtimeMinimum > 0 && runtimeMinimum <= minimum,
        'Bare Kit must not require a newer Android version than the APK declares')
    for (const abi of expo.plugins[1][1].android.buildArchs) {
        const library = await readFile(new URL('jni/' + abi + '/libbare-kit.so', directory))
        if (minimum < 31) assert.equal(library.includes(Buffer.from('LIBNATIVEHELPER_S')), false,
            abi + ': the runtime must not import the Android 12 JVM API on Android 10 or 11')
    }
})
