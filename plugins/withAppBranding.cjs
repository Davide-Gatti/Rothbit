const { withDangerousMod } = require('expo/config-plugins')
const { prepareAndroidBranding } = require('../scripts/android-branding.cjs')


module.exports = function withAppBranding(config) {

    return withDangerousMod(config, ['android', async config => {
        await prepareAndroidBranding(config.modRequest.projectRoot, config.modRequest.platformProjectRoot)
        return config
    }])
}
