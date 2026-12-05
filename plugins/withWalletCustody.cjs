const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins')
const fs = require('node:fs/promises')
const path = require('node:path')


module.exports = function withWalletCustody(config) {

    config = withAndroidManifest(config, config => {
        const app = config.modResults.manifest.application[0].$
        app['android:localeConfig'] = '@xml/locales_config'
        app['android:allowBackup'] = 'false'
        app['android:fullBackupContent'] = '@xml/wallet_backup_rules'
        app['android:dataExtractionRules'] = '@xml/wallet_extraction_rules'
        return config
    })
    return withDangerousMod(config, ['android', async config => {
        const directory = path.join(config.modRequest.platformProjectRoot, 'app/src/main/res/xml')
        await fs.mkdir(directory, { recursive: true })
        await fs.writeFile(path.join(directory, 'locales_config.xml'), '<locale-config xmlns:android="http://schemas.android.com/apk/res/android"><locale android:name="it-IT" /></locale-config>\n')
        const exclusions = ['root', 'file', 'database', 'sharedpref', 'external', 'device_root', 'device_file', 'device_database', 'device_sharedpref']
            .map(domain => `<exclude domain="${domain}" path="."/>`).join('\n')
        await fs.writeFile(path.join(directory, 'wallet_backup_rules.xml'), `<full-backup-content>\n${exclusions}\n</full-backup-content>\n`)
        await fs.writeFile(path.join(directory, 'wallet_extraction_rules.xml'), `<data-extraction-rules>\n<cloud-backup>\n${exclusions}\n</cloud-backup>\n<device-transfer>\n${exclusions}\n</device-transfer>\n</data-extraction-rules>\n`)
        // Conserva i picker esistenti quando Expo rigenera la directory Android.
        const resources = path.resolve(directory, '..')
        for (const name of ['wallet_picker_colors.xml', 'wallet_picker_styles.xml']) {
            await fs.copyFile(path.join(__dirname, 'resources', name), path.join(resources, 'values', name))
        }
        await fs.copyFile(path.join(__dirname, 'resources/rothbit_picker_blue_defi.xml'), path.join(resources, 'drawable/rothbit_picker_blue_defi.xml'))
        const stylesPath = path.join(resources, 'values/styles.xml')
        const styles = await fs.readFile(stylesPath, 'utf8')
        if (!styles.includes('RothbitPickerDialogTheme')) await fs.writeFile(stylesPath, styles.replace(/(<style name="AppTheme"[\s\S]*?)(<\/style>)/, '$1<item name="android:datePickerDialogTheme">@style/RothbitPickerDialogTheme</item>\n<item name="android:timePickerDialogTheme">@style/RothbitPickerDialogTheme</item>\n$2'))
        // Prima della creazione di Modal o del primo frame con dati sensibili.
        const activity = path.join(config.modRequest.platformProjectRoot, 'app/src/main/java', config.android.package.replaceAll('.', '/'), 'MainActivity.kt')
        let source = await fs.readFile(activity, 'utf8')
        if (!source.includes('LocaleManager')) source = source.replace('    super.onCreate(null)', `    if (android.os.Build.VERSION.SDK_INT >= 33) {
      getSystemService(android.app.LocaleManager::class.java).applicationLocales =
        android.os.LocaleList.forLanguageTags("it-IT")
    } else {
      AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags("it-IT"))
    }
    super.onCreate(null)`)
        if (!source.includes('import androidx.appcompat.app.AppCompatDelegate')) source = source.replace('import android.os.Bundle', 'import android.os.Bundle\nimport androidx.appcompat.app.AppCompatDelegate\nimport androidx.core.os.LocaleListCompat')
        await fs.writeFile(activity, source)
        if (!source.includes('FLAG_SECURE')) await fs.writeFile(activity, source.replace('super.onCreate(null)', 'window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)\n    super.onCreate(null)'))
        return config
    }])
}
