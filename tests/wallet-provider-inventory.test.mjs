import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'


async function load(file, dependencies) {
    const source = await readFile(new URL('../node_modules/@tetherto/wdk-react-native-core/src/' + file, import.meta.url), 'utf8')
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React }
    })
    const exports = {}
    new Function('require', 'exports', outputText)(name => {
        if (!(name in dependencies)) throw new Error('Missing dependency: ' + name)
        return dependencies[name]
    }, exports)
    return exports
}


test('provider recovers wallet inventory after render and does not notify again on remount', async () => {
    let rendering = false, updates = 0
    let walletState = { walletList: [{ identifier: 'original-wallet', exists: true }] }
    const store = {
        getState: () => walletState,
        setState(value) {
            assert.equal(rendering, false, 'inventory must not update subscribers during provider render')
            updates++
            walletState = { ...walletState, ...value }
        }
    }
    const { WalletSetupService } = await load('services/walletSetupService.ts', {
        '../store/walletStore': { getWalletStore: () => store },
        './workletLifecycleService': {},
        '../utils/constants': {},
        '../utils/logger': { log() {} }
    })
    const effects = []
    const hooks = {
        createContext: () => ({ Provider: 'Context' }),
        useMemo: factory => factory(),
        useRef: value => ({ current: value }),
        useEffect: callback => effects.push(callback),
        createElement: (type, props, ...children) => ({ type, props, children })
    }
    class QueryClient {}
    const { WdkAppProvider } = await load('provider/WdkAppProvider.tsx', {
        react: { default: hooks, ...hooks },
        '@tanstack/react-query': { QueryClient, QueryClientProvider: 'Query' },
        '@tetherto/wdk-react-native-secure-storage': { createSecureStorage() { throw new Error('injected storage must be retained') } },
        '../hooks/internal/useAppLifecycle': { useAppLifecycle() {} },
        '../hooks/internal/useWalletOrchestrator': { useWalletOrchestrator: () => ({ state: { status: 'LOCKED' }, retry() {} }) },
        '../hooks/internal/useWorkletInitializer': { useWorkletInitializer: () => ({}) },
        '../services/walletSetupService': { WalletSetupService },
        '../utils/errorUtils': {},
        '../utils/logger': {},
        '../utils/validation': { validateWdkConfigs() {} },
        '../utils/constants': {}
    })
    const storage = { listWalletIdentifiers: () => ['original-wallet', 'recovered-wallet'] }
    for (let mount = 0; mount < 2; mount++) {
        rendering = true
        WdkAppProvider({ secureStorage: storage, bundle: {}, wdkConfigs: { networks: {} }, children: 'onboarding' })
        rendering = false
        assert.equal(updates, mount === 0 ? 0 : 1)
        for (const effect of effects.splice(0)) effect()
        assert.equal(updates, 1)
        assert.deepEqual(walletState.walletList.map(wallet => wallet.identifier), ['original-wallet', 'recovered-wallet'])
    }
})
