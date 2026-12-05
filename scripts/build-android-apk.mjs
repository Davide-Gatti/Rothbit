import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readLocalEnv } from './dev-ethereum.mjs'
import { androidBundleInputScript, verifyAndroidApkConfig } from './android-apk-config.mjs'
import branding from './android-branding.cjs'


// Il file pubblico è separato dai servizi locali: una build incompleta si ferma.
try {
    const root = fileURLToPath(new URL('../', import.meta.url))
    const settings = await readLocalEnv(join(root, '.env.android'))
    const { env: client, fingerprint } = await verifyAndroidApkConfig(settings, { requireMoonpay: true })
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('EXPO_PUBLIC_')))
    Object.assign(env, client, { EXPO_NO_DOTENV: '1', NODE_ENV: 'production' })
    env.ANDROID_HOME ??= env.ANDROID_SDK_ROOT ?? join(homedir(), 'Android/Sdk')
    const output = join(root, '.expo/apk')
    await mkdir(output, { recursive: true })
    const init = join(output, 'public-config.gradle')
    // Il digest invalida anche la cache Gradle quando cambia solo l'endpoint.
    await writeFile(init, androidBundleInputScript(fingerprint))
    const run = (command, args, cwd = root) => {
        const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' })
        if (result.error) throw result.error
        if (result.status !== 0) throw new Error('Preparazione APK interrotta')
    }
    console.log('Ethereum Sepolia e MoonPay sandbox online verificati; nessuna transazione inviata.')
    run('npm', ['run', 'android:prepare'])
    await branding.prepareAndroidBranding(root)
    run('./gradlew', [':app:assembleRelease', '-PreactNativeArchitectures=arm64-v8a,x86_64',
        '--init-script', init, '--console=plain', '--no-daemon', '--max-workers=4'], join(root, 'android'))
    const { expo } = JSON.parse(await readFile(join(root, 'app.json'), 'utf8'))
    const apk = join(output, 'rothbit-wallet-testnet-' + expo.version + '.apk')
    await cp(join(root, 'android/app/build/outputs/apk/release/app-release.apk'), apk)
    const checksum = createHash('sha256').update(await readFile(apk)).digest('hex')
    await writeFile(apk + '.sha256', checksum + '  ' + apk.slice(apk.lastIndexOf('/') + 1) + '\n')
    console.log('APK creato: ' + apk)
} catch (error) {
    console.error('APK non creato: ' + error.message)
    process.exitCode = 1
}
