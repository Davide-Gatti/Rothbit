import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { prepareMoonpay } from './dev-moonpay.mjs'
import { readLocalEnv, prepareEthereum, connectAndroid, keepAndroidConnected } from './dev-ethereum.mjs'


// Un solo comando prepara il backend, collega Android e avvia l'app.
try {
    const root = fileURLToPath(new URL('../', import.meta.url))
    const [mode = 'start', ...args] = process.argv.slice(2)
    if (!['start', 'android', 'services'].includes(mode)) throw new Error('Comando di sviluppo non valido.')
    let env = { ...await readLocalEnv(new URL('../.env.local', import.meta.url)), ...process.env }
    try { env = await prepareEthereum(root, env) }
    catch (error) { console.error('Ethereum non configurato: ' + error.message) }
    try { env = await prepareMoonpay(root, env) }
    catch (error) { console.error('MoonPay non configurato: ' + error.message) }
    try { await connectAndroid(env) }
    catch (error) { console.error('Collegamento Android: ' + error.message) }
    console.log('Preparazione servizi completata; consultare gli eventuali errori di configurazione.')
    if (mode !== 'services') {
        const stopAndroidConnection = keepAndroidConnected(env)
        const child = spawn(process.execPath, ['node_modules/expo/bin/cli',
            ...(mode === 'android' ? ['run:android', '--device'] : ['start', '--dev-client']), ...args
        ], { cwd: root, env, stdio: 'inherit' })
        child.on('error', () => { stopAndroidConnection(); console.error('Impossibile avviare Expo.'); process.exitCode = 1 })
        child.on('exit', code => { stopAndroidConnection(); process.exitCode = code ?? 1 })
        for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
    }
} catch (error) {
    console.error(error.message)
    process.exitCode = 1
}
