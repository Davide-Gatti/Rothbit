import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'


test('the account bridge suppresses only the matching Ethereum UserOperation lookup warning and still propagates it', async () => {
    const hash = '0x' + 'a'.repeat(64)
    const message = `No user operation found for '${hash}'.`
    let cause, context
    const dependencies = {
        './workletLifecycleService': { WorkletLifecycleService: { getGeneration: () => 1, assertSession() {} } },
        '../utils/validation': { validateNetworkName() {}, validateAccountIndex() {} },
        '../utils/errorHandling': { handleServiceError(error, component, operation, value) { context = value; throw error } },
        '../utils/storeHelpers': { requireInitialized: async () => ({ callMethod: async () => { throw cause } }) },
        '../utils/jsonUtils': { safeStringify: JSON.stringify },
        '../utils/schemas': {},
        '../utils/balanceUtils': {}
    }
    for (const file of ['src/services/accountService.ts', 'dist/services/accountService.js']) {
        const source = await readFile(new URL('../node_modules/@tetherto/wdk-react-native-core/' + file, import.meta.url), 'utf8')
        const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } })
        const exports = {}
        new Function('require', 'exports', outputText)(name => {
            const key = name.replace(/\.js$/, '')
            if (!(key in dependencies)) throw new Error('Unexpected dependency: ' + name)
            return dependencies[key]
        }, exports)
        const serialized = JSON.stringify({ code: 'UNKNOWN', message, error: message })
        for (const error of [new Error(message), { code: 'UNKNOWN', message }, message, serialized, new Error(serialized)]) {
            cause = error
            await assert.rejects(exports.AccountService.callAccountMethod('ethereum', 0, 'getTransaction', hash), value => value === cause)
            assert.equal(context.silent, true)
        }
        for (const [network, method, requestedHash, error] of [
            ['bitcoin', 'getTransaction', hash, new Error(message)],
            ['ethereum', 'waitForTransaction', hash, new Error(message)],
            ['ethereum', 'getTransaction', '0x' + 'b'.repeat(64), new Error(message)],
            ['ethereum', 'getTransaction', hash, new Error('RPC authentication failed')],
            ['ethereum', 'getTransaction', 'invalid', new Error("No user operation found for 'invalid'.")]
        ]) {
            cause = error
            await assert.rejects(exports.AccountService.callAccountMethod(network, 0, method, requestedHash), value => value === cause)
            assert.equal(context.silent, false)
        }
    }
})
