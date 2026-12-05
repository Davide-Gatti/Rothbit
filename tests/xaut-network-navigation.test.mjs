import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const screenPath = new URL('../frontend/RothbitWalletScreen.tsx', import.meta.url)

test('XAUT exposes one accessible Ethereum card and its dynamic EUR and XAUT balances', async () => {
  const screen = await readFile(screenPath, 'utf8')

  assert.match(
    screen,
    /const XAUT_NETWORKS = \[[\s\S]*?id: 'xaut-ethereum-mainnet', label: 'Ethereum Mainnet', icon: ETHEREUM_ICON[\s\S]*?\] as const/
  )
  assert.match(
    screen,
    /const XAUT_DESCRIPTION =[\s\S]*?'XAUT è una moneta digitale legata all’oro fisico: ogni unità rappresenta un’oncia di oro reale custodito in caveau\. In pratica, permette di avere esposizione al prezzo dell’oro senza dover comprare e conservare personalmente lingotti\.'/
  )
  assert.match(
    screen,
    /const XAUT_ETHEREUM_MAINNET_DESCRIPTION =[\s\S]*?'Ethereum è una rete blockchain che permette di eseguire contratti e inviare e ricevere asset digitali come XAUT\.'/
  )
  assert.match(
    screen,
    /selectedWalletAsset\.id === 'xaut' && \([\s\S]*?accessibilityLabel="Apri Ethereum Mainnet per XAUT"[\s\S]*?accessibilityRole="button"[\s\S]*?onPress=\{\(\) => setSelectedXautNetwork\(XAUT_NETWORKS\[0\]\)\}[\s\S]*?source=\{ETHEREUM_ICON\}[\s\S]*?Ethereum Mainnet/
  )

  const xautDetail = screen.match(
    /\{selectedWalletNetwork\.id === 'xaut-ethereum-mainnet' && \(([\s\S]*?)\n\s*\)\}/
  )?.[1]

  assert.ok(xautDetail)
  assert.match(xautDetail, /XAUT_ETHEREUM_MAINNET_DESCRIPTION/)
  assert.match(xautDetail, /walletAssetNetworkDetailDivider/)
  assert.match(xautDetail, /\{summary\.xaut\.euroText \+ ' EUR'\}/)
  assert.match(xautDetail, /\{summary\.xaut\.quantityText\}/)
  assert.match(
    screen,
    /const closeWalletAssetModal = \(\): void => \{[\s\S]*?setSelectedBitcoinNetwork\(null\)[\s\S]*?setSelectedUsdtNetwork\(null\)[\s\S]*?setSelectedXautNetwork\(null\)[\s\S]*?setSelectedWalletAsset\(null\)/
  )
})
