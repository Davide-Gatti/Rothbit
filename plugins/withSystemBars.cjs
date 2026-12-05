const { withAndroidStyles, withMainActivity } = require('expo/config-plugins')


module.exports = function withSystemBars(config) {

    config = withAndroidStyles(config, config => {
        const theme = config.modResults.resources.style.find(style => style.$.name === 'AppTheme')
        const values = {
            'android:navigationBarColor': '@android:color/transparent',
            'android:windowLightNavigationBar': 'false',
            'android:enforceNavigationBarContrast': 'false',
            'android:windowBackground': '#010020'
        }
        for (const [name, value] of Object.entries(values)) {
            theme.item ??= []
            const item = theme.item.find(item => item.$.name === name)
            if (item) item._ = value
            else theme.item.push({ $: { name }, _: value })
        }
        return config
    })
    return withMainActivity(config, config => {
        const source = config.modResults.contents
        config.modResults.contents = source.replace(/\n    \/\/ Il fondo resta visibile[^\n]*\n    val content = findViewById[\s\S]*?ViewCompat.requestApplyInsets\(content\)/, '')
        return config
    })
}
