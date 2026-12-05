import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'


const source = await readFile(new URL('../plugins/withSystemBars.cjs', import.meta.url), 'utf8')
const callbacks = {}
const module = { exports: {} }
new Function('require', 'module', source)(() => ({
    withAndroidStyles: (config, callback) => { callbacks.styles = callback; return config },
    withMainActivity: (config, callback) => { callbacks.activity = callback; return config }
}), module)
module.exports({})


test('Android regeneration retains transparent navigation with light buttons without duplicating theme values', () => {

    const theme = { $: { name: 'AppTheme' }, item: [
        { $: { name: 'android:navigationBarColor' }, _: '#FFFFFF' },
        { $: { name: 'android:datePickerDialogTheme' }, _: '@style/RothbitPickerDialogTheme' }
    ] }
    const config = { modResults: { resources: { style: [theme] } } }
    callbacks.styles(config)
    callbacks.styles(config)
    const items = Object.fromEntries(theme.item.map(item => [item.$.name, item._]))
    assert.equal(theme.item.length, 5)
    assert.equal(items['android:navigationBarColor'], '@android:color/transparent')
    assert.equal(items['android:windowLightNavigationBar'], 'false')
    assert.equal(items['android:enforceNavigationBarContrast'], 'false')
    assert.equal(items['android:windowBackground'], '#010020')
    assert.equal(items['android:datePickerDialogTheme'], '@style/RothbitPickerDialogTheme')
})


test('regeneration removes the former outer inset without changing wallet screen protection', () => {

    const original = 'window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)\n    super.onCreate(null)'
    const old = original + `
    // Il fondo resta visibile, mentre i controlli terminano sopra i tasti Android.
    val content = findViewById<android.view.View>(android.R.id.content)
    androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val navigation = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.navigationBars())
      view.setPadding(navigation.left, 0, navigation.right, navigation.bottom)
      insets
    }
    androidx.core.view.ViewCompat.requestApplyInsets(content)`
    for (const source of [original, old]) {
        const config = { modResults: { contents: source } }
        callbacks.activity(config)
        callbacks.activity(config)
        assert.equal(config.modResults.contents, original)
    }
})
