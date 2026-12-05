import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const screenPath = new URL('../frontend/RothbitWalletScreen.tsx', import.meta.url)

test('Ethereum Mainnet and RGB Protocol open their network details', async () => {
  const screen = await readFile(screenPath, 'utf8')

  assert.match(
    screen,
    /const USDT_NETWORKS = \[[\s\S]*?id: 'ethereum-mainnet', label: 'Ethereum Mainnet', icon: ETHEREUM_ICON[\s\S]*?id: 'rgb-protocol', label: 'RGB Protocol', icon: RGB_ICON/
  )
  assert.match(
    screen,
    /accessibilityLabel="Apri Ethereum Mainnet"[\s\S]*?accessibilityRole="button"[\s\S]*?onPress=\{\(\) => setSelectedUsdtNetwork\(USDT_NETWORKS\[0\]\)\}/
  )
  assert.match(
    screen,
    /accessibilityLabel="Apri RGB Protocol"[\s\S]*?accessibilityRole="button"[\s\S]*?onPress=\{\(\) => setSelectedUsdtNetwork\(USDT_NETWORKS\[1\]\)\}/
  )
  assert.match(
    screen,
    /selectedWalletNetwork\.id === 'ethereum-mainnet'[\s\S]*?ETHEREUM_MAINNET_DESCRIPTION[\s\S]*?\{summary\.usdt\.euroText \+ ' EUR'\}[\s\S]*?\{summary\.usdt\.quantityText\}/
  )
  assert.match(
    screen,
    /selectedWalletNetwork\.id === 'rgb-protocol'[\s\S]*?RGB_PROTOCOL_DESCRIPTION[\s\S]*?\{summary\.rgb\.euroText\}[\s\S]*?\{summary\.rgb\.quantityText\}/
  )
  assert.match(
    screen,
    /const closeWalletAssetModal = \(\): void => \{[\s\S]*?setSelectedBitcoinNetwork\(null\)[\s\S]*?setSelectedUsdtNetwork\(null\)[\s\S]*?setSelectedWalletAsset\(null\)/
  )
})
