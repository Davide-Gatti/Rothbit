import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { buildWalletConfig, resolveWalletConfig, resolveSummaryUsdt, MAINNET_USDT, ENTRYPOINT_V07 } = await loadTypescript(new URL('../runtime/walletConfig.ts', import.meta.url))
export const ethereum = { proxyUrl: 'http://127.0.0.1:8787', proxyAccessToken: 't'.repeat(32), provider: 'https://rpc.example',
    chainId: 11155111, usdtAddress: '0x1111111111111111111111111111111111111111', paymasterAddress: '0x2222222222222222222222222222222222222222' }
const publicConfig = { ...ethereum, verified: true, decimals: 6, entryPoint: ENTRYPOINT_V07 }


test('Sepolia and mainnet register only Bitcoin and official Ethereum token-paymaster mode', () => {
    for (const network of ['testnet', 'mainnet']) {
        const settings = { ...ethereum, chainId: network === 'mainnet' ? 1 : 11155111, usdtAddress: network === 'mainnet' ? MAINNET_USDT : ethereum.usdtAddress }
        const result = buildWalletConfig(network, { ethereum: settings })
        assert.equal(result.error, null)
        assert.deepEqual(Object.keys(result.wdkConfigs.networks), ['bitcoin', 'ethereum'])
        const config = result.wdkConfigs.networks.ethereum.config
        assert.equal(config.chainId, settings.chainId)
        assert.equal(config.safeModulesVersion, '0.3.0')
        assert.equal(config.isSponsored, false)
        assert.equal(config.useNativeCoins, false)
        assert.match(config.paymasterUrl, /pimlico\/paymaster$/)
        assert.equal(config.paymasterHeaders.Authorization, 'Bearer ' + ethereum.proxyAccessToken)
        assert.equal(result.wdkConfigs.networks.bitcoin.config.network, network === 'mainnet' ? 'bitcoin' : 'testnet')
        JSON.stringify(result.wdkConfigs)
    }
})


test('missing, secret-bearing, wrong-network and invalid token configurations fail without removing Bitcoin', () => {
    for (const settings of [undefined, { ...ethereum, chainId: 137 }, { ...ethereum, usdtAddress: '' },
        { ...ethereum, apiKey: 'secret' }, { ...ethereum, proxyUrl: 'http://remote.example' }]) {
        const result = buildWalletConfig('testnet', { ethereum: settings })
        assert.ok(result.error)
        assert.ok(result.wdkConfigs.networks.bitcoin)
        assert.equal(result.wdkConfigs.networks.ethereum, undefined)
    }
    assert.ok(buildWalletConfig('mainnet', { ethereum: { ...ethereum, chainId: 1 } }).error)
})


test('public configuration is authenticated, pinned and verified before token metadata is returned', async () => {
    const fetcher = async (url, options) => {
        assert.equal(url, ethereum.proxyUrl + '/config')
        assert.equal(options.headers.Authorization, 'Bearer ' + ethereum.proxyAccessToken)
        return Response.json(publicConfig)
    }
    const result = await resolveWalletConfig('testnet', { ethereum }, { fetcher })
    assert.equal(result.error, null)
    assert.deepEqual(await resolveSummaryUsdt('testnet', { ethereum }, { fetcher }), { address: ethereum.usdtAddress, decimals: 6 })
    for (const changed of [{ chainId: 1 }, { decimals: 18 }, { verified: false }, { paymasterAddress: ethereum.usdtAddress }, { entryPoint: ethereum.usdtAddress }]) {
        await assert.rejects(resolveWalletConfig('testnet', { ethereum }, { fetcher: async () => Response.json({ ...publicConfig, ...changed }) }))
    }
    await assert.rejects(resolveWalletConfig('testnet', { ethereum }, { fetcher: async () => new Response('', { status: 401 }) }), /HTTP 401/)
})
