const { mkdir, copyFile, readFile, writeFile } = require('node:fs/promises')
const { join, dirname } = require('node:path')
const { generateImageAsync, generateImageBackgroundAsync, compositeImagesAsync } = require('@expo/image-utils')


const background = '#000313'


async function prepareAndroidBranding(projectRoot, androidRoot = join(projectRoot, 'android')) {

    const resources = join(androidRoot, 'app/src/main/res')
    const icon = join(projectRoot, 'frontend/images/rothbit-ui.png')
    const splash = join(projectRoot, 'frontend/images/rothbitFull.jpeg')
    const put = async (name, value) => {
        const path = join(resources, name)
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, value)
    }
    await mkdir(join(resources, 'drawable-nodpi'), { recursive: true })
    await copyFile(icon, join(resources, 'drawable-nodpi/rothbit_app_mark.png'))
    await copyFile(splash, join(resources, 'drawable-nodpi/rothbit_launch_art.jpeg'))
    // Stesso formato delle icone generate da Expo: PNG nei file nominati .webp.
    for (const [density, size] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
        const margin = Math.round(size * 0.05)
        const { source: foreground } = await generateImageAsync({ projectRoot, cacheType: 'rothbit-launcher' }, {
            src: icon, width: size - 2 * margin, height: size - 2 * margin, resizeMode: 'contain', backgroundColor: 'transparent'
        })
        const canvas = await generateImageBackgroundAsync({ width: size, height: size, resizeMode: 'contain', backgroundColor: background })
        const source = await compositeImagesAsync({ foreground, background: canvas, x: margin, y: margin })
        await put(`mipmap-${density}/ic_launcher.webp`, source)
        await put(`mipmap-${density}/ic_launcher_round.webp`, source)
    }
    await put('values/rothbit_branding.xml', `<resources><color name="rothbit_launch_background">${background}</color></resources>\n`)
    // Il margine mantiene tutto il simbolo nell'area sicura delle icone adattive.
    await put('drawable/rothbit_icon_foreground.xml', `<inset xmlns:android="http://schemas.android.com/apk/res/android"
    android:insetLeft="21%" android:insetRight="21%" android:insetTop="21%" android:insetBottom="21%">
    <bitmap android:src="@drawable/rothbit_app_mark" android:gravity="fill" />
</inset>\n`)
    const adaptive = `<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/rothbit_launch_background" />
    <foreground android:drawable="@drawable/rothbit_icon_foreground" />
</adaptive-icon>\n`
    await put('mipmap-anydpi-v26/ic_launcher.xml', adaptive)
    await put('mipmap-anydpi-v26/ic_launcher_round.xml', adaptive)
    await put('drawable/rothbit_launch_background.xml', `<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item android:drawable="@color/rothbit_launch_background" />
    <item android:width="360dp" android:height="360dp" android:gravity="center">
        <bitmap android:src="@drawable/rothbit_launch_art" android:gravity="fill" />
    </item>
</layer-list>\n`)
    await put('drawable/rothbit_launch_badge.xml', `<inset xmlns:android="http://schemas.android.com/apk/res/android"
    android:insetLeft="18%" android:insetRight="18%" android:insetTop="18%" android:insetBottom="18%">
    <bitmap android:src="@drawable/rothbit_launch_art" android:gravity="fill" />
</inset>\n`)
    await put('values-v31/rothbit_launch.xml', `<resources>
    <style name="Theme.App.SplashScreen" parent="AppTheme">
        <item name="android:windowBackground">@drawable/rothbit_launch_background</item>
        <item name="android:windowSplashScreenBackground">@color/rothbit_launch_background</item>
        <item name="android:windowSplashScreenAnimatedIcon">@drawable/rothbit_launch_badge</item>
    </style>
</resources>\n`)
    const stylesPath = join(resources, 'values/styles.xml')
    const styles = await readFile(stylesPath, 'utf8')
    const updated = styles.replace(/(<style name="Theme.App.SplashScreen"[^>]*>)[\s\S]*?<\/style>/,
        '$1\n    <item name="android:windowBackground">@drawable/rothbit_launch_background</item>\n  </style>')
    if (updated === styles && !styles.includes('@drawable/rothbit_launch_background')) throw new Error('Tema iniziale Android non trovato')
    await writeFile(stylesPath, updated)
}


module.exports = { prepareAndroidBranding }
