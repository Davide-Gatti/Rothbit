import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { shouldShowWalletWelcome, normalizeRecoveryPhrase } = await loadTypescript(new URL('../frontend/walletWelcome.ts', import.meta.url))
const invitations = await loadTypescript(new URL('../runtime/walletInvitation.ts', import.meta.url))
const addresses = await loadTypescript(new URL('../frontend/ethereumAddress.ts', import.meta.url))
const source = await readFile(new URL('../frontend/WalletOnboarding.tsx', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React }
})


// Esegue il coordinatore reale con hook e servizi locali controllati, senza un dispositivo.
function onboarding({ preferences = new Map(), wallets = [], generate, restore, unlock, configurationError = null,
    authenticating = false, appState = 'active', activeWalletId = null, status = 'NO_WALLET', authorized = false,
    showDialogs = true } = {}) {

    const slots = []
    let cursor = 0
    let dirty = false
    let effects = []
    let tree
    let background
    let calls = 0
    let modalVisible = false
    const unlocks = []
    const wallet = {
        wallets, walletStatus: status, activeWalletId, configurationError,
        restoreWalletFromSeed: async (seed, identifier) => {
            calls++
            if (restore) await restore(seed, identifier)
            wallet.wallets = [{ exists: true, identifier }]
            wallet.walletStatus = 'UNLOCKED'
            wallet.activeWalletId = identifier
            authorized = true
            return identifier
        },
        unlockWallet: async identifier => {
            unlocks.push(identifier)
            if (unlock) await unlock(identifier)
            wallet.walletStatus = 'UNLOCKED'
            wallet.activeWalletId = identifier
            authorized = true
        }
    }
    const hooks = {
        createContext: value => ({ value, Provider: 'Provider' }),
        useContext: context => context.value,
        useState: initial => {
            const index = cursor++
            if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial }
            return [slots[index].value, value => {
                const next = typeof value === 'function' ? value(slots[index].value) : value
                if (next !== slots[index].value) { slots[index].value = next; dirty = true }
            }]
        },
        useRef: value => {
            const index = cursor++
            slots[index] ??= { current: value }
            return slots[index]
        },
        useEffect: (effect, deps) => {
            const index = cursor++
            const previous = slots[index]
            if (!previous || deps.some((value, i) => value !== previous.deps[i])) {
                effects.push(() => {
                    previous?.cleanup?.()
                    slots[index] = { deps, cleanup: effect() }
                })
            }
        },
        createElement: (type, props, ...children) => ({ type, props: { ...props, children } })
    }
    const native = Object.fromEntries(['ActivityIndicator', 'Image', 'ImageBackground', 'KeyboardAvoidingView', 'Modal', 'Pressable', 'ScrollView', 'Text', 'TextInput', 'View'].map(name => [name, name]))
    Object.assign(native, {
        AccessibilityInfo: { isReduceMotionEnabled: async () => true },
        Animated: { Value: class { setValue() {} stopAnimation() {} }, View: 'AnimatedView', timing: () => ({ start() {} }) },
        AppState: { currentState: appState, addEventListener: (_, listener) => { background = listener; return { remove() {} } } },
        Platform: { OS: 'android', select: options => options.android ?? options.default }, StyleSheet: { create: styles => styles, absoluteFill: {} }
    })
    const dependencies = {
        './useResponsiveStyles': { useResponsiveStyles: styles => styles },
        react: { default: hooks, ...hooks }, 'react-native': native,
        'expo-linear-gradient': { LinearGradient: 'Gradient' },
        'react-native-mmkv': { createMMKV: () => ({ getBoolean: key => preferences.get(key), getString: key => preferences.get(key), set: (key, value) => preferences.set(key, value) }) },
        '@tetherto/wdk-react-native-core': { useWalletManager: () => ({ generateMnemonic: generate ?? (async () => Array(24).fill('abandon').join(' ')) }) },
        '../runtime/androidCustody': { androidCustody: { isAuthenticating: () => authenticating },
            walletSession: { get authorized() { return authorized } } },
        '../runtime/useRothbitWallet': { useRothbitWallet: () => wallet },
        '../runtime/walletInvitation': invitations,
        './ethereumAddress': addresses,
        './walletWelcome': { shouldShowWalletWelcome, normalizeRecoveryPhrase }
    }
    const module = { exports: {} }
    new Function('require', 'exports', outputText)(name => dependencies[name] ?? name, module.exports)
    const render = () => {
        let iterations = 0
        do {
            assert.ok(iterations++ < 20, 'render must stabilize')
            dirty = false; cursor = 0; effects = []
            tree = module.exports.WalletOnboardingProvider({ children: 'home' })
            for (const effect of effects) effect()
            const modal = tree.props.children?.find(node => node?.type === 'Modal')
            const shown = Boolean(modal?.props.visible)
            const opening = shown && !modalVisible
            modalVisible = shown
            if (opening && showDialogs) modal.props.onShow?.()
        } while (dirty)
        return tree
    }
    const nodes = (node = tree) => {
        if (Array.isArray(node)) return node.flatMap(item => nodes(item))
        if (!node || typeof node !== 'object') return []
        if (node.type === 'Modal' && !node.props.visible) return []
        return [node, ...nodes(node.props.children)]
    }
    const text = node => typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(text).join('') : node && typeof node === 'object' ? text(node.props.children) : String(node ?? '')
    const press = label => {
        const node = nodes().find(node => node.type === 'Pressable' && text(node) === label)
        assert.ok(node, 'button exists: ' + label)
        assert.ok(!node.props.disabled, 'button enabled: ' + label)
        node.props.onPress()
        render()
    }
    const settle = async () => { for (let i = 0; i < 8; i++) { await Promise.resolve(); render() } }
    render()
    return { render, press, settle, nodes, wallet, unlocks,
        getInvitationCode: () => tree.props.value.getInvitationCode(),
        background: state => { native.AppState.currentState = state; background(state); render() },
        expire: () => { authorized = false; wallet.walletStatus = 'LOCKED'; render() },
        setAuthenticating: value => { authenticating = value },
        showModal: () => { nodes().find(node => node.type === 'Modal').props.onShow(); render() },
        input: (value, index = 0) => { nodes().filter(node => node.type === 'TextInput')[index].props.onChangeText(value); render() },
        blur: index => { nodes().filter(node => node.type === 'TextInput')[index].props.onBlur(); render() },
        checkbox: () => { nodes().find(node => node.props.accessibilityRole === 'checkbox').props.onPress(); render() },
        open: () => { tree.props.value.openWalletSetup(); render() },
        get calls() { return calls }, get visible() { return nodes().some(node => node.type === 'Modal') } }
}


test('welcome is shown only without a saved wallet or a persisted dismissal', async () => {

    assert.equal(shouldShowWalletWelcome([], false), true)
    assert.equal(shouldShowWalletWelcome([{ exists: false }], false), true)
    assert.equal(shouldShowWalletWelcome([{ exists: true }], false), false)
    assert.equal(shouldShowWalletWelcome([], true), false)
    const preferences = new Map()
    const app = onboarding({ preferences })
    assert.equal(app.visible, true)
    app.press('Esplora prima')
    assert.equal(app.visible, false)
    assert.equal(onboarding({ preferences }).visible, false)
    const saved = onboarding({ wallets: [{ exists: true, identifier: 'saved' }] })
    await saved.settle()
    assert.equal(saved.visible, false)
})


test('creation requires backup confirmation and does not recur after restart', async () => {

    const preferences = new Map()
    const app = onboarding({ preferences })
    app.press('Crea il tuo wallet')
    app.press('Non mi ha invitato nessuno')
    await app.settle()
    assert.equal(app.calls, 0)
    const create = app.nodes().find(node => node.type === 'Pressable' && node.props.disabled)
    assert.ok(create)
    app.checkbox()
    app.press('Conferma backup e crea wallet')
    await app.settle()
    assert.equal(app.calls, 1)
    app.press('Entra in Rothbit')
    assert.equal(app.visible, false)
    assert.equal(onboarding({ preferences }).visible, false)
})


test('recovery normalizes spaces, clears input and reports failure without completing', async () => {

    let received
    const preferences = new Map()
    const app = onboarding({ preferences, restore: async seed => { received = seed; throw new Error('invalid seed') } })
    app.press('Recupera il wallet')
    app.input('  abandon\n  ability\t able  ')
    app.press('Recupera il mio wallet')
    await app.settle()
    assert.equal(received, 'abandon ability able')
    assert.equal(app.nodes().find(node => node.type === 'TextInput').props.value, '')
    assert.equal(preferences.get('dismissed'), undefined)
    assert.equal(app.visible, true)
    assert.equal(normalizeRecoveryPhrase('   '), '')
})


test('recovery provides 24 numbered cells and preserves words entered individually in order', async () => {

    let received
    const app = onboarding({ restore: async seed => { received = seed } })
    app.press('Recupera il wallet')
    const inputs = app.nodes().filter(node => node.type === 'TextInput')
    assert.equal(inputs.length, 24)
    inputs.forEach((input, index) => {
        assert.equal(input.props.accessibilityLabel, 'Parola di recupero ' + (index + 1))
        assert.equal(input.props.autoCorrect, false)
        assert.equal(input.props.autoComplete, 'off')
    })
    const words = [...Array(23).fill('abandon'), 'art']
    words.forEach((word, index) => app.input(word.toUpperCase(), index))
    app.press('Recupera il mio wallet')
    await app.settle()
    assert.equal(received, words.join(' '))
    assert.equal(app.calls, 1)
})


test('missing intermediate recovery words cannot shift subsequent words into the wrong position', () => {

    const app = onboarding()
    app.press('Recupera il wallet')
    app.input('abandon', 0)
    app.input('able', 2)
    const recover = app.nodes().find(node => node.type === 'Pressable' &&
        node.props.children.some(child => child?.props?.children?.includes('Recupera il mio wallet')))
    assert.equal(recover.props.disabled, true)
    assert.equal(app.calls, 0)
    app.background('background')
    assert.ok(app.nodes().filter(node => node.type === 'TextInput').every(input => input.props.value === ''))
})


test('recovery preserves composing input until blur and normalizes it before saving', async () => {

    let received
    const app = onboarding({ restore: async seed => { received = seed } })
    app.press('Recupera il wallet')
    for (const value of ['A', 'Ab', 'Abandon ']) {
        app.input(value)
        assert.equal(app.nodes().find(node => node.type === 'TextInput').props.value, value)
    }
    app.blur(0)
    assert.equal(app.nodes().find(node => node.type === 'TextInput').props.value, 'abandon')
    app.input('ABILITY ', 1)
    app.press('Recupera il mio wallet')
    await app.settle()
    assert.equal(received, 'abandon ability')
})


test('background removes backup words and ignores late mnemonic generation', async () => {

    let resolve
    const app = onboarding({ generate: () => new Promise(done => { resolve = done }) })
    app.press('Crea il tuo wallet')
    app.press('Non mi ha invitato nessuno')
    app.background('inactive')
    resolve(Array(24).fill('secret').join(' '))
    await app.settle()
    assert.equal(app.nodes().some(node => node.props.accessibilityRole === 'checkbox'), false)
    assert.equal(app.calls, 0)
    app.press('Crea il tuo wallet')
    app.press('Non mi ha invitato nessuno')
    resolve(Array(24).fill('secret').join(' '))
    await app.settle()
    assert.equal(app.nodes().some(node => node.props.accessibilityRole === 'checkbox'), true)
    app.background('background')
    assert.equal(app.nodes().some(node => node.props.accessibilityRole === 'checkbox'), false)
})


test('storage write failure keeps the welcome open for retry', () => {

    const preferences = new Map()
    const write = preferences.set.bind(preferences)
    preferences.set = () => { throw new Error('storage unavailable') }
    const app = onboarding({ preferences })
    app.press('Esplora prima')
    assert.equal(app.visible, true)
    preferences.set = write
    app.press('Esplora prima')
    assert.equal(app.visible, false)
})


test('dismissed welcome can be opened manually and recovery completes', async () => {

    const preferences = new Map([['dismissed', true]])
    const app = onboarding({ preferences })
    assert.equal(app.visible, false)
    app.open()
    app.press('Recupera il wallet')
    app.input('abandon ability able')
    app.press('Recupera il mio wallet')
    await app.settle()
    assert.equal(app.calls, 1)
    app.press('Entra in Rothbit')
    app.open()
    // Un wallet già attivo non propone nuovamente creazione o recupero.
    app.press('Entra in Rothbit')
    assert.equal(app.visible, false)
})


test('a pending save cannot be duplicated and a late completion exposes the saved wallet', async () => {

    let resolve
    const app = onboarding({ restore: () => new Promise(done => { resolve = done }) })
    app.press('Recupera il wallet')
    app.input('abandon ability able')
    const recover = app.nodes().find(node => node.type === 'Pressable' && !node.props.disabled)
    recover.props.onPress()
    recover.props.onPress()
    app.render()
    assert.equal(app.calls, 1)
    app.background('background')
    resolve()
    await app.settle()
    assert.equal(app.nodes().some(node => node.type === 'TextInput'), false)
    app.press('Entra in Rothbit')
    assert.equal(app.visible, false)
})


test('back discards an unfinished backup without saving a wallet', async () => {

    const app = onboarding()
    app.press('Crea il tuo wallet')
    app.press('Non mi ha invitato nessuno')
    await app.settle()
    app.press('Indietro')
    assert.equal(app.calls, 0)
    assert.equal(app.nodes().some(node => node.props.accessibilityRole === 'checkbox'), false)
    app.press('Indietro')
    app.press('Esplora prima')
})


test('Ethereum being unavailable does not disable creation or recovery', async () => {

    const configurationError = new Error('Ethereum proxy unavailable')
    const created = onboarding({ configurationError })
    created.press('Crea il tuo wallet')
    created.press('Non mi ha invitato nessuno')
    await created.settle()
    created.checkbox()
    created.press('Conferma backup e crea wallet')
    await created.settle()
    assert.equal(created.calls, 1)
    created.press('Entra in Rothbit')

    const recovered = onboarding({ configurationError })
    recovered.press('Recupera il wallet')
    recovered.input('abandon ability able')
    recovered.press('Recupera il mio wallet')
    await recovered.settle()
    assert.equal(recovered.calls, 1)
    recovered.press('Entra in Rothbit')
})


test('a stored wallet can be unlocked locally while Ethereum is unavailable', async () => {

    const app = onboarding({ wallets: [{ exists: true, identifier: 'saved' }], configurationError: new Error('Ethereum unavailable') })
    await app.settle()
    assert.deepEqual(app.unlocks, ['saved'])
    assert.equal(app.visible, false)
})


test('an existing locked wallet can be recovered from the seed without hiding the restore screen', async () => {

    const app = onboarding({ wallets: [{ exists: true, identifier: 'old-wallet' }], appState: 'background' })
    app.open()
    app.press('Recupera con le parole')
    app.input('abandon ability able')
    app.press('Recupera il mio wallet')
    await app.settle()
    assert.equal(app.calls, 1)
    app.press('Entra in Rothbit')
})


test('the system authentication dialog clears recovery words but does not cancel an authorized save', async () => {

    let complete
    const app = onboarding({ authenticating: true, restore: () => new Promise(resolve => { complete = resolve }) })
    app.press('Recupera il wallet')
    app.input('abandon ability able')
    app.press('Recupera il mio wallet')
    app.background('background')
    app.nodes().filter(node => node.type === 'TextInput').forEach(node => assert.equal(node.props.value, ''))
    complete()
    await app.settle()
    app.press('Entra in Rothbit')
    assert.equal(app.calls, 1)
})


test('automatic access waits for foreground and wallet loading, then enters without another button', async () => {

    const app = onboarding({ wallets: [{ exists: true, identifier: 'saved' }], appState: 'background', status: 'LOADING' })
    assert.deepEqual(app.unlocks, [])
    app.background('active')
    assert.deepEqual(app.unlocks, [])
    app.wallet.walletStatus = 'LOCKED'
    app.render()
    assert.deepEqual(app.unlocks, ['saved'])
    await app.settle()
    assert.equal(app.wallet.walletStatus, 'UNLOCKED')
    assert.equal(app.visible, false)
})


test('a brief app switch preserves access; an expired session authenticates automatically once', async () => {

    const app = onboarding({ wallets: [{ exists: true, identifier: 'saved' }] })
    await app.settle()
    app.background('background')
    app.background('active')
    await app.settle()
    assert.deepEqual(app.unlocks, ['saved'])
    assert.equal(app.visible, false)
    app.background('background')
    app.expire()
    assert.deepEqual(app.unlocks, ['saved'])
    app.background('active')
    app.background('active')
    await app.settle()
    assert.deepEqual(app.unlocks, ['saved', 'saved'])
    assert.equal(app.visible, false)
})


test('authentication cancellation does not loop on dialog events, renders or later foreground events', async () => {

    let cancel = true
    const app = onboarding({ wallets: [{ exists: true, identifier: 'saved' }],
        unlock: async () => { if (cancel) throw new Error('AUTH_CANCELLED') } })
    app.setAuthenticating(true)
    app.background('inactive')
    app.background('active')
    app.setAuthenticating(false)
    await app.settle()
    assert.equal(app.visible, true)
    app.press('Continua a esplorare')
    app.wallet.wallets = [...app.wallet.wallets]
    app.render()
    app.background('background')
    app.background('active')
    await app.settle()
    assert.deepEqual(app.unlocks, ['saved'])
    cancel = false
    app.open()
    app.press('Sblocca il wallet')
    await app.settle()
    assert.equal(app.visible, false)
    assert.deepEqual(app.unlocks, ['saved', 'saved'])
    app.background('background')
    app.expire()
    app.background('active')
    await app.settle()
    assert.deepEqual(app.unlocks, ['saved', 'saved', 'saved'])
    assert.equal(app.visible, false)
})


test('manual locking in foreground never immediately unlocks the wallet again', async () => {

    const app = onboarding({ wallets: [{ exists: true, identifier: 'saved' }] })
    await app.settle()
    app.expire()
    app.wallet.wallets = [...app.wallet.wallets]
    await app.settle()
    assert.deepEqual(app.unlocks, ['saved'])
    assert.equal(app.wallet.walletStatus, 'LOCKED')
})


test('multi-wallet access uses the active identity and requires selection when it is missing', async () => {

    const wallets = [{ exists: true, identifier: 'first' }, { exists: true, identifier: 'second' }]
    const active = onboarding({ wallets, activeWalletId: 'second' })
    await active.settle()
    assert.deepEqual(active.unlocks, ['second'])
    assert.equal(active.visible, false)
    const choose = onboarding({ wallets, activeWalletId: 'deleted-wallet' })
    await choose.settle()
    assert.deepEqual(choose.unlocks, [])
    assert.equal(choose.visible, true)
    choose.press('Sblocca wallet 2')
    await choose.settle()
    assert.deepEqual(choose.unlocks, ['second'])
    assert.equal(choose.visible, false)
})


test('late automatic completion after leaving the app does not dismiss the unlock screen', async () => {

    let finish
    const app = onboarding({ wallets: [{ exists: true, identifier: 'saved' }],
        unlock: () => new Promise(resolve => { finish = resolve }) })
    app.background('background')
    finish()
    await app.settle()
    assert.equal(app.visible, true)
    assert.deepEqual(app.unlocks, ['saved'])
})


test('automatic authentication waits for the native modal and repeated onShow events cannot duplicate it', async () => {

    const app = onboarding({ wallets: [{ exists: true, identifier: 'saved' }], showDialogs: false })
    assert.equal(app.visible, true)
    assert.deepEqual(app.unlocks, [])
    app.showModal()
    app.showModal()
    await app.settle()
    assert.deepEqual(app.unlocks, ['saved'])
    assert.equal(app.visible, false)
})


test('leaving foreground before the modal opens cancels pending automatic authentication', async () => {

    const app = onboarding({ wallets: [{ exists: true, identifier: 'saved' }], showDialogs: false })
    app.background('background')
    app.showModal()
    await app.settle()
    assert.deepEqual(app.unlocks, [])
    app.background('active')
    app.press('Sblocca il wallet')
    await app.settle()
    assert.deepEqual(app.unlocks, ['saved'])
    assert.equal(app.visible, false)
})



const inviter = '0x1111111111111111111111111111111111111111'


test('creation presents invitation choice before generating any recovery words and validates the full Ethereum address', async () => {
    let generated = 0
    const app = onboarding({ generate: async () => { generated++; return Array(24).fill('abandon').join(' ') } })
    app.press('Crea il tuo wallet')
    assert.equal(generated, 0)
    assert.equal(app.nodes().find(node => node.type === 'TextInput').props.accessibilityLabel, 'Codice di invito')
    for (const code of ['', 'K9XXXP9T', '0x1111...1111', '0x' + '0'.repeat(40)]) {
        app.input(code)
        const button = app.nodes().find(node => node.type === 'Pressable' && node.props.disabled)
        assert.ok(button, 'Invalid codes cannot advance creation')
        assert.equal(generated, 0)
        assert.equal(app.calls, 0)
    }
    app.input('  ' + inviter + '  ')
    app.press('Continua con il codice')
    await app.settle()
    assert.equal(generated, 1)
    assert.equal(app.nodes().some(node => node.props.accessibilityRole === 'checkbox'), true)
})


test('the selected invitation survives restart and remains associated only with the created wallet', async () => {
    const preferences = new Map()
    const app = onboarding({ preferences })
    app.press('Crea il tuo wallet')
    app.input(inviter)
    app.press('Continua con il codice')
    await app.settle()
    app.checkbox()
    app.press('Conferma backup e crea wallet')
    await app.settle()
    assert.equal(app.getInvitationCode(), inviter)
    const reopened = onboarding({ preferences, wallets: app.wallet.wallets, activeWalletId: app.wallet.activeWalletId, status: 'UNLOCKED', authorized: true })
    assert.equal(reopened.getInvitationCode(), inviter)
    reopened.wallet.activeWalletId = 'another-wallet'
    reopened.render()
    assert.equal(reopened.getInvitationCode(), null)
})


test('skipping an invitation explicitly persists no inviter and discards text entered before skipping', async () => {
    const preferences = new Map()
    const app = onboarding({ preferences })
    app.press('Crea il tuo wallet')
    app.input(inviter)
    app.press('Non mi ha invitato nessuno')
    await app.settle()
    app.checkbox()
    app.press('Conferma backup e crea wallet')
    await app.settle()
    assert.equal(app.getInvitationCode(), null)
    const saved = preferences.get('wallet-invitation:v1:' + app.wallet.activeWalletId)
    assert.deepEqual(JSON.parse(saved), { version: 1, code: null })
})


test('a wallet save that completes in background preserves its invitation', async () => {
    let finish
    const preferences = new Map()
    const app = onboarding({ preferences, authenticating: true, restore: () => new Promise(resolve => { finish = resolve }) })
    app.press('Crea il tuo wallet')
    app.input(inviter)
    app.press('Continua con il codice')
    await app.settle()
    app.checkbox()
    app.press('Conferma backup e crea wallet')
    app.background('background')
    finish()
    await app.settle()
    assert.equal(app.getInvitationCode(), inviter)
    assert.equal(app.calls, 1)
})


test('invitation storage failure stops creation before saving the wallet', async () => {
    const preferences = new Map()
    const app = onboarding({ preferences })
    app.press('Crea il tuo wallet')
    app.input(inviter)
    app.press('Continua con il codice')
    await app.settle()
    app.checkbox()
    preferences.set = () => { throw new Error('storage unavailable') }
    app.press('Conferma backup e crea wallet')
    await app.settle()
    assert.equal(app.calls, 0)
    assert.equal(app.visible, true)
})
