/** @type {import('@tetherto/wdk-worklet-bundler').WdkBundleConfig} */
module.exports = {
  transport: 'hrpc',
  networks: {
    bitcoin: {
      package: '@rothbit/wdk-bitcoin'
    },
    ethereum: {
      package: '@tetherto/wdk-wallet-evm-erc-4337'
    }
  },
  protocols: { moonpay: { package: '@rothbit/wdk-moonpay' } },
  options: {
    // Rothbit is Android-only. Keeping the host list scoped prevents the
    // binding installer/bundler from pulling unused Apple and desktop builds.
    targets: ['android-arm64', 'android-x64'],
    linkAddons: false,
    platforms: ['android']
  }
}
