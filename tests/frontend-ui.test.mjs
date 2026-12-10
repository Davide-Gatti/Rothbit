import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../', import.meta.url)
const appPath = new URL('frontend/App.tsx', root)
const screenPath = new URL('frontend/RothbitWalletScreen.tsx', root)
const numericInputModulePath = new URL(
  'modules/strict-numeric-input/android/src/main/java/com/rothbit/strictnumericinput/StrictNumericInputModule.kt',
  root
)
const clipboardModulePath = new URL(
  'modules/rothbit-clipboard/android/src/main/java/com/rothbit/clipboard/RothbitClipboardModule.kt',
  root
)
const mainActivityPath = new URL(
  'android/app/src/main/java/com/rothbit/wallet/dev/MainActivity.kt',
  root
)
const androidManifestPath = new URL('android/app/src/main/AndroidManifest.xml', root)
const androidLocaleConfigPath = new URL(
  'android/app/src/main/res/xml/locales_config.xml',
  root
)
const timesRegularFontPath = new URL(
  'modules/strict-numeric-input/android/src/main/assets/fonts/TimesNewRoman.ttf',
  root
)
const timesBoldFontPath = new URL(
  'modules/strict-numeric-input/android/src/main/assets/fonts/TimesNewRoman_bold.ttf',
  root
)
const tsconfigPath = new URL('tsconfig.json', root)
const runtimePath = new URL('../runtime/', import.meta.url)



test('the frontend root mounts the blank screen inside the WDK provider', async () => {
  const app = await readFile(appPath, 'utf8')

  assert.match(app, /<RothbitWdkProvider network=\{network\} walletConfig=\{walletConfig\}>/)
  assert.match(app, /<RothbitWalletScreen \/>/)
  assert.doesNotMatch(app, /<RothbitWalletScreen\s+network=/)
  assert.match(app, /EXPO_PUBLIC_WALLET_NETWORK \?\? 'testnet'/)
})



test('the frontend renders blueBackground.png full screen with a refined top search bar', async () => {
  const screen = await readFile(screenPath, 'utf8')

  assert.match(screen, /require\('\.\/images\/blueBackground\.png'\)/)
  assert.match(screen, /require\('\.\/images\/blueChat\.png'\)/)
  assert.match(screen, /require\('\.\/images\/blueLight\.png'\)/)
  assert.match(screen, /require\('\.\/images\/blueDeFi\.png'\)/)
  assert.match(screen, /require\('\.\/images\/send-ui\.png'\)/)
  assert.match(screen, /require\('\.\/images\/receive-ui\.png'\)/)
  assert.match(screen, /require\('\.\/images\/swap-ui\.png'\)/)
  assert.match(screen, /require\('\.\/images\/buy-ui\.png'\)/)
  assert.match(screen, /require\('\.\/images\/btc-ui\.png'\)/)
  assert.match(screen, /const BTC_MAINNET_ICON = require\('\.\/images\/btc\.png'\)/)
  assert.match(screen, /const LIGHTNING_NETWORK_ICON = require\('\.\/images\/lightning\.png'\)/)
  assert.match(screen, /require\('\.\/images\/usdt-ui\.png'\)/)
  assert.match(screen, /const ETHEREUM_ICON = require\('\.\/images\/eth\.png'\)/)
  assert.match(screen, /const ETHEREUM_ICON = require\('\.\/images\/eth\.png'\)/)
  assert.match(screen, /const RGB_ICON = require\('\.\/images\/rgb\.png'\)/)
  assert.match(screen, /require\('\.\/images\/xaut\.png'\)/)
  assert.match(screen, /require\('\.\/images\/rothbit-ui\.png'\)/)
  assert.match(screen, /require\('\.\/images\/b-btc-ui\.png'\)/)
  assert.match(screen, /require\('\.\/images\/b-btc-gold-ui\.png'\)/)
  assert.match(screen, /require\('\.\/images\/b-defi-ui\.png'\)/)
  assert.match(screen, /require\('\.\/images\/b-defi-gold-ui\.png'\)/)
  assert.match(screen, /require\('\.\/images\/b-ai-ui\.png'\)/)
  assert.match(screen, /require\('\.\/images\/b-ai-gold-ui\.png'\)/)
  assert.match(screen, /require\('\.\/images\/b-tokenization-ui\.png'\)/)
  assert.match(screen, /require\('\.\/images\/b-tokenization-gold-ui\.png'\)/)
  assert.match(screen, /<ImageBackground/)
  assert.match(screen, /source=\{BACKGROUND_IMAGE\}/)
  assert.match(screen, /resizeMode="cover"/)
  assert.match(screen, /style=\{styles\.screen\}/)
  assert.match(screen, /flex: 1/)
  assert.match(screen, /style=\{styles\.topBar\}/)
  assert.equal((screen.match(/imageStyle=\{styles\.topControlBackgroundImage\}/g) ?? []).length, 4)
  assert.match(screen, /topControlBackgroundImage: \{[\s\S]*?opacity: 0\.4/)
  assert.match(screen, /accessibilityLabel="Profilo"/)
  assert.match(screen, /style=\{styles\.profileButton\}/)
  assert.match(screen, /accessibilityLabel="Azione uno"/)
  assert.match(screen, /accessibilityLabel="Azione due"/)
  assert.equal((screen.match(/style=\{styles\.lowerActionCircle\}/g) ?? []).length, 4)
  assert.equal((screen.match(/imageStyle=\{styles\.lowerActionCircleBackground\}/g) ?? []).length, 4)
  assert.equal((screen.match(/<Image source=\{(?:SEND|RECEIVE|BUY|SWAP)_ICON\}/g) ?? []).length, 4)
  assert.match(screen, /lowerActions: \{[\s\S]*?top: 350/)
  assert.match(screen, /style=\{\[styles\.lowerAction, styles\.firstLowerAction\]\}/)
  assert.match(screen, /firstLowerAction: \{[\s\S]*?translateX: -3/)
  assert.match(screen, /lowerActionCircle: \{[\s\S]*?width: 50,[\s\S]*?height: 50,[\s\S]*?borderRadius: 25/)
  assert.match(screen, /sendPlaneIcon: \{[\s\S]*?width: 30,[\s\S]*?height: 30/)
  assert.match(screen, /buyIcon: \{[\s\S]*?width: 38,[\s\S]*?height: 38/)
  assert.match(screen, /swapIcon: \{[\s\S]*?width: 36,[\s\S]*?height: 36/)
  for (const label of ['Invia', 'Ricevi', 'Compra', 'Scambia']) {
    assert.match(screen, new RegExp(`>${label}</Text>`))
  }
  for (const assetName of ['Bitcoin', 'USDT', 'XAUT', 'Immobiliare']) {
    assert.match(screen, new RegExp(`<AssetName>${assetName}</AssetName>`))
  }
  assert.match(screen, /const summary = useWalletSummary\(property, 0, propertyRevision\)/)
  for (const asset of ['bitcoin', 'usdt']) {
    assert.match(screen, new RegExp(`value=\\{summary\\.${asset}\\.euroText\\}`))
    assert.ok(screen.includes(`variation={summary.${asset}.variation.replace('Mercato 24h: ', '')}`))
  }
  assert.match(screen, /<AssetBalance\s+value=\{summary\.xaut\.euroText\}[\s\S]*?trend=\{summary\.xaut\.trend\}/)
  assert.ok(screen.includes("variation={summary.xaut.variation.replace('Mercato 24h: ', '')}"))
  assert.doesNotMatch(screen, /TEMPORARY_ASSET_|TEMPORARY_WALLET_|TEMPORARY_24H_/)
  assert.doesNotMatch(screen, /summaryHint|summaryQuantity|summaryMarket|Saldi da|Controvalori testnet|toLocaleString\('it-IT'\)/)
  assert.match(screen, /assetBalance: \{[\s\S]*?right: 16,[\s\S]*?width: '42%'/)
  assert.match(screen, /assetBalanceOutline: \{[\s\S]*?color: '#05090D'/)
  assert.match(screen, /assetBalanceOutline: \{[\s\S]*?fontSize: 18/)
  assert.match(screen, /styles\.assetBalanceOutline,[\s\S]*?translateX: x[\s\S]*?translateY: y/)
  assert.match(screen, /assetBalanceText: \{[\s\S]*?color: '#FFFFFF'/)
  assert.match(screen, /assetBalanceText: \{[\s\S]*?textAlign: 'right'/)
  assert.match(screen, /assetCurrency: \{[\s\S]*?fontSize: 16/)
  assert.doesNotMatch(screen, /24h: \{variation\}/)
  assert.match(screen, /assetVariation: \{[\s\S]*?fontSize: 12/)
  assert.match(screen, /assetVariation: \{[\s\S]*?fontWeight: '900'/)
  assert.match(screen, /assetVariationPositive: \{[\s\S]*?color: '#39FF14'/)
  assert.match(screen, /assetVariationPositive: \{[\s\S]*?textShadowRadius: 6/)
  assert.match(screen, /assetVariationNeutral: \{[\s\S]*?color: '#A9B1BA'/)
  assert.match(screen, /assetVariationNegative: \{[\s\S]*?color: '#FF073A'/)
  assert.match(screen, /assetVariationNegative: \{[\s\S]*?textShadowRadius: 6/)
  assert.match(screen, /style=\{styles\.walletBalance\}/)
  assert.match(screen, /walletBalance: \{[\s\S]*?top: 171/)
  assert.match(screen, /<GoldText value=\{summary\.total\.euroText\} \/>/)
  assert.match(screen, /walletBalanceText: \{[\s\S]*?fontSize: 46/)
  assert.equal((screen.match(/<Text style=\{styles\.walletBalanceCurrency\}>EUR<\/Text>/g) ?? []).length, 2)
  assert.match(screen, /walletBalanceCurrency: \{[\s\S]*?fontSize: 36/)
  assert.match(screen, /<GoldExchangeLabel \/>/)
  assert.match(screen, /\{summary\.total\.variation\}/)
  assert.match(screen, /<View style=\{styles\.walletExchangeRow\}>/)
  assert.match(screen, /walletExchangeRow: \{[\s\S]*?flexDirection: 'row'/)
  assert.match(screen, /walletExchangeLabel: \{[\s\S]*?fontSize: 19/)
  assert.match(screen, /walletExchangeValue: \{[\s\S]*?color: '#39FF14'/)
  assert.match(screen, /walletExchangeValue: \{[\s\S]*?fontFamily: 'monospace'/)
  assert.match(screen, /walletExchangeValue: \{[\s\S]*?fontSize: 16/)
  assert.match(screen, /<MaskedView/)
  assert.match(screen, /<LinearGradient/)
  assert.match(screen, /'#986515'/)
  assert.match(screen, /'#f3df8f'/)
  assert.match(screen, /locations=\{\[0, 0\.25, 0\.48, 0\.66, 0\.82, 1\]\}/)
  assert.match(screen, /fontFamily: 'sans-serif-black'/)
  assert.match(screen, /textShadowColor: 'rgba\(122, 79, 0, 0\.5\)'/)
  assert.match(screen, /Animated\.loop\(/)
  assert.match(screen, /Animated\.timing\(shinePosition/)
  assert.match(screen, /useNativeDriver: true/)
  assert.match(screen, /rgba\(255, 248, 205, 0\.98\)/)
  assert.doesNotMatch(screen, /GOLD_OUTLINE|walletBalanceSparkle|walletBalanceHighlight|walletBalanceDepth/)
  assert.match(screen, /accessibilityLabel="Riepilogo wallet"/)
  assert.match(screen, /walletOverviewBlocks: \{[\s\S]*?top: 460/)
  assert.equal((screen.match(/<GoldBorder>/g) ?? []).length, 4)
  assert.equal((screen.match(/<GoldBorder\b/g) ?? []).length, 6)
  assert.match(screen, /source=\{BLUE_LIGHT_IMAGE\}/)
  assert.match(screen, /style=\{styles\.walletOverviewBackground\}/)
  assert.match(screen, /styles\.walletOverviewBorderMask,[\s\S]*?\{ borderWidth \}/)
  assert.match(screen, /'#b47b20'/)
  assert.match(screen, /'#c49618'/)
  assert.match(screen, /'#aa7418'/)
  assert.match(screen, /walletOverviewBorderMask: \{[\s\S]*?borderWidth: 3/)
  assert.equal(
    (screen.match(/backgroundColor: 'rgba\(48, 124, 210, 0\.52\)'/g) ?? []).length,
    5
  )
  assert.match(screen, /boxShadow: '0 0 14px 2px rgba\(246, 211, 101, 0\.28\)'/)
  assert.match(screen, /accessibilityLabel="Apri ricerca"/)
  assert.match(screen, /accessibilityLabel="Chiudi ricerca"/)
  assert.match(screen, /onPress=\{dismissSearch\}/)
  assert.match(screen, /<TextInput/)
  assert.match(screen, /accessibilityLabel="Cerca"/)
  assert.match(screen, /placeholder="Cerca"/)
  assert.match(screen, /placeholderTextColor="#FFFFFF"/)
  assert.match(screen, /style=\{styles\.searchBar\}/)
  assert.match(screen, /searchIconLens: \{[\s\S]*?borderColor: '#FFFFFF'/)
  assert.match(screen, /searchBar: \{[\s\S]*?color: '#FFFFFF'/)
  assert.match(screen, /position: 'absolute'/)
  assert.match(screen, /flexDirection: 'row'/)
  assert.match(screen, /backgroundColor: 'rgba\(48, 124, 210, 0\.52\)'/)
})



test('the previous technical wallet controls are no longer part of the frontend', async () => {
  const screen = await readFile(screenPath, 'utf8')

  assert.doesNotMatch(
    screen,
    /useRothbitWallet|\bButton\b|Alert|AppState/
  )
})



test('each Home asset card opens the shared overlay with its asset header', async () => {
  const screen = await readFile(screenPath, 'utf8')

  assert.match(screen, /type WalletAsset = \(typeof WALLET_ASSETS\)\[number\]/)
  assert.match(screen, /const \[selectedWalletAsset, setSelectedWalletAsset\] = useState<WalletAsset \| null>\(null\)/)
  assert.match(screen, /const \[selectedBitcoinNetwork, setSelectedBitcoinNetwork\] =[\s\S]*?useState<BitcoinNetwork \| null>\(null\)/)
  assert.match(screen, /const \[selectedUsdtNetwork, setSelectedUsdtNetwork\] =[\s\S]*?useState<UsdtNetwork \| null>\(null\)/)
  assert.match(screen, /const \[selectedXautNetwork, setSelectedXautNetwork\] =[\s\S]*?useState<XautNetwork \| null>\(null\)/)
  assert.match(screen, /const selectedWalletNetwork =[\s\S]*?selectedBitcoinNetwork \?\? selectedUsdtNetwork \?\? selectedXautNetwork/)
  assert.match(
    screen,
    /const WALLET_ASSETS = \[[\s\S]*?name: 'Bitcoin', icon: BTC_ICON[\s\S]*?name: 'USDT', icon: USDT_ICON[\s\S]*?name: 'XAUT', icon: XAUT_ICON[\s\S]*?name: 'Immobiliare', icon: ROTHBIT_ICON[\s\S]*?\] as const/
  )
  const assets = [
    ['Bitcoin', 0],
    ['USDT', 1],
    ['XAUT', 2],
    ['Immobiliare', 3]
  ]
  for (const [asset, index] of assets) {
    assert.match(
      screen,
      new RegExp(`accessibilityLabel="Apri dettaglio ${asset}"[\\s\\S]*?onPress=\\{\\(\\) => setSelectedWalletAsset\\(WALLET_ASSETS\\[${index}\\]\\)\\}`)
    )
  }
  assert.equal(
    (screen.match(/onPress=\{\(\) => setSelectedWalletAsset\(WALLET_ASSETS\[\d\]\)\}/g) ?? []).length,
    4
  )
  assert.match(screen, /const closeWalletAssetModal = \(\): void => \{[\s\S]*?setSelectedBitcoinNetwork\(null\)[\s\S]*?setSelectedUsdtNetwork\(null\)[\s\S]*?setSelectedXautNetwork\(null\)[\s\S]*?setSelectedWalletAsset\(null\)/)
  assert.match(screen, /visible=\{selectedWalletAsset != null\}/)
  assert.match(screen, /onRequestClose=\{closeWalletAssetModal\}/)
  assert.match(screen, /accessibilityLabel="Chiudi dettaglio asset"[\s\S]*?onPress=\{closeWalletAssetModal\}/)
  assert.match(screen, /visible=\{selectedWalletAsset != null\}[\s\S]*?styles\.referralCodesModalBackdrop,[\s\S]*?styles\.walletAssetModalBackdrop[\s\S]*?styles\.referralCodesModalPanel,[\s\S]*?styles\.walletAssetModalPanel[\s\S]*?source=\{BLUE_DEFI_IMAGE\}[\s\S]*?styles\.referralCodesModalBorderMask/)
  assert.match(screen, /\{selectedWalletAsset != null && \([\s\S]*?styles\.walletAssetModalHeader,[\s\S]*?selectedWalletAsset\.id === 'bitcoin' &&[\s\S]*?styles\.walletAssetModalHeaderBitcoin[\s\S]*?source=\{selectedWalletAsset\.icon\}[\s\S]*?styles\.walletAssetModalIconBitcoin[\s\S]*?<AssetName[\s\S]*?styles\.walletAssetModalNameBitcoin[\s\S]*?styles\.walletAssetModalNameTextBitcoin[\s\S]*?\{selectedWalletAsset\.name\}/)
  assert.match(screen, /walletAssetModalHeader: \{[^}]*?position: 'relative',[^}]*?minHeight: 135,[^}]*?flexDirection: 'row',[^}]*?justifyContent: 'center',[^}]*?marginTop: 48,[^}]*?paddingHorizontal: 4,[^}]*?zIndex: 1/)
  assert.match(screen, /function AssetName\([\s\S]*?numberOfLines=\{1\}[\s\S]*?styles\.assetNameOutline[\s\S]*?<Text[^>]*numberOfLines=\{1\}[^>]*style=\{\[styles\.assetNameText, textStyle\]\}/)
  assert.match(screen, /walletAssetModalIcon: \{[\s\S]*?width: 92,[\s\S]*?height: 92,[\s\S]*?resizeMode: 'contain',[\s\S]*?scale: 1\.25/)
  assert.match(screen, /walletAssetModalName: \{[^}]*?width: 206,[^}]*?height: 58/)
  assert.match(screen, /walletAssetModalNameText: \{[^}]*?fontSize: 40,[^}]*?lineHeight: 46/)
  assert.match(screen, /walletAssetModalHeaderBitcoin: \{[\s\S]*?minHeight: 134,[\s\S]*?marginTop: -10,[\s\S]*?translateX: -10/)
  assert.match(screen, /walletAssetModalIconBitcoin: \{[\s\S]*?width: 112,[\s\S]*?height: 112,[\s\S]*?scale: 1\.22[\s\S]*?translateX: 8[\s\S]*?translateY: -3/)
  assert.match(screen, /selectedWalletAsset\.id === 'usdt' &&[\s\S]*?styles\.walletAssetModalIconUsdt/)
  assert.match(screen, /walletAssetModalIconUsdt: \{[\s\S]*?width: 84,[\s\S]*?height: 84,[\s\S]*?scale: 1\.1[\s\S]*?translateX: 30[\s\S]*?translateY: -56/)
  assert.match(screen, /selectedWalletAsset\.id === 'xaut' &&[\s\S]*?styles\.walletAssetModalHeaderXaut/)
  assert.match(screen, /walletAssetModalHeaderXaut: \{[^}]*?minHeight: 106,[^}]*?marginTop: 18,[^}]*?gap: 10/)
  assert.match(screen, /selectedWalletAsset\.id === 'xaut' &&[\s\S]*?styles\.walletAssetModalIconXaut/)
  assert.match(screen, /walletAssetModalIconXaut: \{[\s\S]*?width: 74,[\s\S]*?height: 74,[\s\S]*?scale: 1\.05/)
  assert.match(screen, /walletAssetModalNameBitcoin: \{[^}]*?width: 160,[^}]*?height: 58/)
  assert.match(screen, /selectedWalletAsset\.id === 'usdt' &&[\s\S]*?styles\.walletAssetModalNameUsdt/)
  assert.match(screen, /walletAssetModalNameUsdt: \{[\s\S]*?translateX: 49[\s\S]*?translateY: -58/)
  assert.match(screen, /selectedWalletAsset\.id === 'xaut' &&[\s\S]*?styles\.walletAssetModalNameXaut/)
  assert.match(screen, /walletAssetModalNameXaut: \{[^}]*?width: 160,[^}]*?height: 58/)
  assert.match(screen, /walletAssetModalNameTextBitcoin: \{[^}]*?fontSize: 46,[^}]*?lineHeight: 52/)
  assert.match(screen, /selectedWalletAsset\.id === 'usdt' &&[\s\S]*?styles\.walletAssetModalNameTextUsdt/)
  assert.match(screen, /walletAssetModalNameTextUsdt: \{[^}]*?fontSize: 50,[^}]*?lineHeight: 56/)
  assert.match(screen, /selectedWalletAsset\.id === 'xaut' &&[\s\S]*?styles\.walletAssetModalNameTextXaut/)
  assert.match(screen, /walletAssetModalNameTextXaut: \{[^}]*?fontSize: 50,[^}]*?lineHeight: 56/)
  assert.match(screen, /selectedWalletAsset\.id === 'real-estate' &&[\s\S]*?styles\.walletAssetModalHeaderRealEstate[\s\S]*?styles\.walletAssetModalIconRealEstate[\s\S]*?styles\.walletAssetModalNameRealEstate[\s\S]*?styles\.walletAssetModalNameTextRealEstate/)
  assert.match(screen, /walletAssetModalHeaderRealEstate: \{[\s\S]*?gap: 8,[\s\S]*?translateX: 4\.5[\s\S]*?translateY: -49/)
  assert.match(screen, /walletAssetModalIconRealEstate: \{[\s\S]*?scale: 1\.15[\s\S]*?translateY: -4/)
  assert.match(screen, /walletAssetModalNameRealEstate: \{[^}]*?width: 200,[^}]*?height: 54/)
  assert.match(screen, /walletAssetModalNameTextRealEstate: \{[^}]*?fontSize: 38,[^}]*?lineHeight: 44/)
  assert.match(screen, /const BITCOIN_DESCRIPTION =[\s\S]*?'Bitcoin è una moneta digitale creata nel 2009[\s\S]*?banche, governi e intermediari finanziari'/)
  assert.match(screen, /const USDT_DESCRIPTION =[\s\S]*?'USDT è una valuta digitale che mantiene sempre il valore di 1 dollaro statunitense\. Si usa per conservare, inviare o ricevere dollari in modo semplice e veloce senza usare banche\.'/)
  assert.match(screen, /const XAUT_DESCRIPTION =[\s\S]*?'XAUT è una moneta digitale legata all’oro fisico: ogni unità rappresenta un’oncia di oro reale custodito in caveau\. In pratica, permette di avere esposizione al prezzo dell’oro senza dover comprare e conservare personalmente lingotti\.'/)
  assert.match(screen, /const BITCOIN_MAINNET_DESCRIPTION =[\s\S]*?'La rete principale di Bitcoin, sulla quale le transazioni vengono registrate nella blockchain in modo sicuro e definitivo\.'/)
  assert.match(screen, /const LIGHTNING_NETWORK_DESCRIPTION =[\s\S]*?'Una rete costruita su Bitcoin che consente di effettuare pagamenti istantanei con commissioni basse\.'/)
  assert.match(screen, /selectedWalletAsset\.id === 'bitcoin' && \([\s\S]*?<Text style=\{styles\.walletAssetModalBitcoinDescription\}>[\s\S]*?\{BITCOIN_DESCRIPTION\}/)
  assert.match(screen, /selectedWalletAsset\.id === 'usdt' && \([\s\S]*?styles\.walletAssetModalBitcoinDescription,[\s\S]*?styles\.walletAssetModalUsdtDescription[\s\S]*?\{USDT_DESCRIPTION\}/)
  assert.match(screen, /selectedWalletAsset\.id === 'xaut' && \([\s\S]*?styles\.walletAssetModalBitcoinDescription,[\s\S]*?styles\.walletAssetModalXautDescription[\s\S]*?\{XAUT_DESCRIPTION\}/)
  assert.match(screen, /const USDT_NETWORKS = \[[\s\S]*?id: 'ethereum-mainnet', label: 'Ethereum Mainnet', icon: ETHEREUM_ICON[\s\S]*?id: 'rgb-protocol', label: 'RGB Protocol', icon: RGB_ICON/)
  assert.match(screen, /const XAUT_NETWORKS = \[[\s\S]*?id: 'xaut-ethereum-mainnet', label: 'Ethereum Mainnet', icon: ETHEREUM_ICON[\s\S]*?\] as const/)
  assert.match(screen, /walletAssetModalBitcoinDescription: \{[^}]*?marginTop: -8,[^}]*?marginHorizontal: 18,[^}]*?fontFamily: 'TimesNewRoman',[^}]*?fontSize: 18,[^}]*?lineHeight: 25,[^}]*?textAlign: 'justify'/)
  assert.match(screen, /walletAssetModalUsdtDescription: \{[^}]*?marginTop: -55,[^}]*?marginHorizontal: 26,[^}]*?translateY: -3/)
  assert.match(screen, /walletAssetModalXautDescription: \{[^}]*?marginTop: 0,[^}]*?marginHorizontal: 20/)
  assert.match(screen, /selectedWalletAsset\.id === 'usdt' && \([\s\S]*?styles\.walletAssetModalBitcoinCards,[\s\S]*?styles\.walletAssetModalUsdtCards[\s\S]*?styles\.walletAssetModalUsdtCardIcon[\s\S]*?source=\{ETHEREUM_ICON\}[\s\S]*?Ethereum Mainnet[\s\S]*?styles\.walletAssetModalRgbCardIcon[\s\S]*?source=\{RGB_ICON\}[\s\S]*?RGB Protocol/)
  assert.match(screen, /selectedWalletAsset\.id === 'xaut' && \([\s\S]*?styles\.walletAssetModalXautCards[\s\S]*?accessibilityLabel="Apri Ethereum Mainnet per XAUT"[\s\S]*?setSelectedXautNetwork\(XAUT_NETWORKS\[0\]\)[\s\S]*?source=\{ETHEREUM_ICON\}[\s\S]*?Ethereum Mainnet/)
  assert.match(screen, /walletAssetModalUsdtCards: \{[^}]*?translateY: -4/)
  assert.match(screen, /walletAssetModalUsdtCardIcon: \{[^}]*?width: 50,[^}]*?height: 50,[^}]*?marginLeft: 4,[^}]*?marginRight: 2/)
  assert.match(screen, /walletAssetModalUsdtCardIconImage: \{[^}]*?width: 44,[^}]*?height: 44,[^}]*?resizeMode: 'contain'/)
  assert.match(screen, /walletAssetModalRgbCardIcon: \{[^}]*?width: 50,[^}]*?height: 50,[^}]*?marginLeft: 4,[^}]*?marginRight: 2/)
  assert.match(screen, /walletAssetModalRgbCardIconImage: \{[^}]*?width: 50,[^}]*?height: 50,[^}]*?resizeMode: 'contain'/)
  assert.match(screen, /accessibilityLabel="Apri Bitcoin Mainnet"[\s\S]*?onPress=\{\(\) => setSelectedBitcoinNetwork\(BITCOIN_NETWORKS\[0\]\)\}[\s\S]*?styles\.walletAssetModalBitcoinCardIconFallback[\s\S]*?>\s*₿\s*<\/Text>[\s\S]*?defaultSource=\{BTC_MAINNET_ICON\}[\s\S]*?source=\{BTC_MAINNET_ICON\}[\s\S]*?Bitcoin Mainnet/)
  assert.match(screen, /accessibilityLabel="Apri Lightning Network"[\s\S]*?onPress=\{\(\) => setSelectedBitcoinNetwork\(BITCOIN_NETWORKS\[1\]\)\}[\s\S]*?styles\.walletAssetModalLightningCardIconFallback[\s\S]*?>\s*ϟ\s*<\/Text>[\s\S]*?defaultSource=\{LIGHTNING_NETWORK_ICON\}[\s\S]*?source=\{LIGHTNING_NETWORK_ICON\}[\s\S]*?Lightning Network/)
  assert.match(screen, /accessibilityLabel="Apri Ethereum Mainnet"[\s\S]*?onPress=\{\(\) => setSelectedUsdtNetwork\(USDT_NETWORKS\[0\]\)\}[\s\S]*?source=\{ETHEREUM_ICON\}[\s\S]*?Ethereum Mainnet/)
  assert.match(screen, /accessibilityLabel="Apri RGB Protocol"[\s\S]*?onPress=\{\(\) => setSelectedUsdtNetwork\(USDT_NETWORKS\[1\]\)\}[\s\S]*?source=\{RGB_ICON\}[\s\S]*?RGB Protocol/)
  assert.match(screen, /accessibilityLabel="Apri Ethereum Mainnet per XAUT"[\s\S]*?onPress=\{\(\) => setSelectedXautNetwork\(XAUT_NETWORKS\[0\]\)\}[\s\S]*?source=\{ETHEREUM_ICON\}[\s\S]*?Ethereum Mainnet/)
  assert.match(screen, /styles\.walletAssetIconPreloader[\s\S]*?fadeDuration=\{0\}[\s\S]*?source=\{BTC_MAINNET_ICON\}[\s\S]*?fadeDuration=\{0\}[\s\S]*?source=\{LIGHTNING_NETWORK_ICON\}/)
  assert.equal(
    (screen.match(/fadeDuration=\{0\}[\s\S]*?source=\{(?:BTC_MAINNET|LIGHTNING_NETWORK)_ICON\}/g) ?? []).length,
    5
  )
  assert.equal(
    (screen.match(/<Pressable[\s\S]*?style=\{styles\.walletAssetModalBitcoinCard\}/g) ?? []).length,
    7
  )
  assert.match(screen, /walletAssetModalBitcoinCards: \{[^}]*?gap: 12,[^}]*?marginTop: 30,[^}]*?marginHorizontal: 18/)
  assert.match(screen, /walletAssetModalBitcoinCard: \{[^}]*?height: 64,[^}]*?flexDirection: 'row',[^}]*?alignItems: 'center',[^}]*?borderWidth: 1\.5,[^}]*?borderColor: '#58BFFF',[^}]*?borderRadius: 16,[^}]*?backgroundColor: 'rgba\(25, 115, 250, 0\.88\)',[^}]*?boxShadow: '0 0 10px 2px rgba\(45, 150, 255, 0\.65\)'/)
  assert.match(screen, /walletAssetModalBitcoinCardIcon: \{[^}]*?width: 82,[^}]*?height: 82,[^}]*?marginLeft: -12,[^}]*?marginRight: -14/)
  assert.match(screen, /walletAssetModalBitcoinCardIconImage: \{[^}]*?position: 'absolute',[^}]*?width: 82,[^}]*?height: 82/)
  assert.match(screen, /walletAssetModalBitcoinCardIconFallback: \{[^}]*?top: 19,[^}]*?left: 19,[^}]*?width: 44,[^}]*?height: 44,[^}]*?borderRadius: 22,[^}]*?backgroundColor: '#FF9418'/)
  assert.match(screen, /walletAssetModalLightningCardIcon: \{[^}]*?width: 50,[^}]*?height: 50,[^}]*?marginLeft: 4,[^}]*?marginRight: 2/)
  assert.match(screen, /walletAssetModalLightningCardIconImage: \{[^}]*?position: 'absolute',[^}]*?width: 50,[^}]*?height: 50/)
  assert.match(screen, /walletAssetModalLightningCardIconFallback: \{[^}]*?top: 3,[^}]*?left: 3,[^}]*?width: 44,[^}]*?height: 44,[^}]*?borderRadius: 22,[^}]*?backgroundColor: '#7817F5'/)
  assert.match(screen, /walletAssetModalBitcoinCardText: \{[^}]*?marginLeft: 14,[^}]*?color: '#FFFFFF',[^}]*?fontSize: 26,[^}]*?fontWeight: '700'/)
  assert.match(screen, /selectedWalletNetwork != null \? \([\s\S]*?styles\.walletAssetNetworkDetailHeader[\s\S]*?source=\{selectedWalletNetwork\.icon\}[\s\S]*?\{selectedWalletNetwork\.label\}/)
  assert.match(screen, /walletAssetNetworkDetailHeader: \{[^}]*?minHeight: 120,[^}]*?flexDirection: 'row',[^}]*?justifyContent: 'center',[^}]*?marginTop: 8/)
  assert.match(screen, /walletAssetNetworkDetailIcon: \{[^}]*?width: 68,[^}]*?height: 68,[^}]*?marginRight: 14/)
  assert.match(screen, /walletAssetNetworkDetailIconBitcoin: \{[^}]*?width: 112,[^}]*?height: 112,[^}]*?marginLeft: -18,[^}]*?marginRight: -20,[^}]*?translateX: -10/)
  assert.match(screen, /selectedWalletNetwork\.id === 'bitcoin-mainnet' \? \([\s\S]*?styles\.walletAssetNetworkDetailIconBitcoinFallback[\s\S]*?>\s*₿\s*<\/Text>[\s\S]*?defaultSource=\{BTC_MAINNET_ICON\}[\s\S]*?source=\{BTC_MAINNET_ICON\}[\s\S]*?styles\.walletAssetNetworkDetailIconBitcoinImage/)
  assert.match(screen, /walletAssetNetworkDetailIconBitcoinImage: \{[^}]*?position: 'absolute',[^}]*?width: 112,[^}]*?height: 112/)
  assert.match(screen, /walletAssetNetworkDetailIconBitcoinFallback: \{[^}]*?top: 25,[^}]*?left: 25,[^}]*?width: 62,[^}]*?height: 62,[^}]*?borderRadius: 31,[^}]*?backgroundColor: '#FF9418'/)
  assert.match(screen, /walletAssetNetworkDetailTitle: \{[^}]*?color: '#FFFFFF',[^}]*?fontSize: 36,[^}]*?fontWeight: '700'/)
  assert.match(screen, /<RealEstateHoldings[\s\S]*?portfolio=\{summary.realEstate.portfolio\}[\s\S]*?section=\{selectedRealEstateSection.id\}/)
  assert.match(screen, /selectedWalletNetwork\.id === 'lightning-network' &&[\s\S]*?styles\.walletAssetNetworkDetailTitleLightning/)
  assert.match(screen, /walletAssetNetworkDetailTitleLightning: \{[^}]*?fontSize: 32,[^}]*?translateY: -2/)
  assert.match(screen, /selectedWalletNetwork\.id === 'bitcoin-mainnet' && \([\s\S]*?styles\.walletAssetNetworkDetailDescription[\s\S]*?\{BITCOIN_MAINNET_DESCRIPTION\}/)
  assert.match(screen, /selectedWalletNetwork\.id === 'lightning-network' && \([\s\S]*?styles\.walletAssetNetworkDetailDescription,[\s\S]*?styles\.walletAssetNetworkDetailDescriptionLightning[\s\S]*?\{LIGHTNING_NETWORK_DESCRIPTION\}[\s\S]*?styles\.walletAssetNetworkDetailDivider,[\s\S]*?styles\.walletAssetNetworkDetailDividerLightning/)
  assert.match(screen, /walletAssetNetworkDetailDescription: \{[^}]*?marginTop: 0,[^}]*?marginHorizontal: 24,[^}]*?fontFamily: 'TimesNewRoman',[^}]*?fontSize: 18,[^}]*?lineHeight: 25,[^}]*?textAlign: 'justify'/)
  assert.match(screen, /walletAssetNetworkDetailDescriptionLightning: \{[^}]*?marginHorizontal: 35/)
  assert.match(screen, /walletAssetNetworkDetailDescriptionRgb: \{[^}]*?marginHorizontal: 35\.5/)
  assert.match(screen, /\{BITCOIN_MAINNET_DESCRIPTION\}[\s\S]*?<View style=\{styles\.walletAssetNetworkDetailDivider\} \/>/)
  assert.match(screen, /walletAssetNetworkDetailDivider: \{[^}]*?height: 2,[^}]*?marginTop: 40,[^}]*?marginHorizontal: 10,[^}]*?borderRadius: 1,[^}]*?backgroundColor: '#00BFFF',[^}]*?boxShadow: '0 0 8px 2px rgba\(0, 191, 255, 0\.85\)'/)
  assert.match(screen, /walletAssetNetworkDetailDividerLightning: \{[^}]*?marginTop: 36/)
  assert.match(screen, /styles\.walletAssetNetworkDetailDividerLightning[\s\S]*?styles\.walletAssetNetworkDetailBalance,[\s\S]*?styles\.walletAssetNetworkDetailBalanceLightning[\s\S]*?styles\.walletAssetNetworkDetailBalanceUsd[\s\S]*?>\s*\{summary\.lightning\.euroText\}\s*<\/Text>[\s\S]*?styles\.walletAssetNetworkDetailBalanceBtc[\s\S]*?>\s*\{summary\.lightning\.quantityText\}\s*<\/Text>/)
  assert.match(screen, /styles\.walletAssetNetworkDetailBalance[\s\S]*?styles\.walletAssetNetworkDetailBalanceUsd[\s\S]*?>\s*\{summary\.bitcoin\.euroText \+ ' EUR'\}\s*<\/Text>[\s\S]*?styles\.walletAssetNetworkDetailBalanceBtc[\s\S]*?>\s*\{summary\.bitcoin\.quantityText\}\s*<\/Text>/)
  assert.match(screen, /selectedWalletNetwork\.id === 'ethereum-mainnet'[\s\S]*?\{ETHEREUM_MAINNET_DESCRIPTION\}[\s\S]*?>\s*\{summary\.usdt\.euroText \+ ' EUR'\}\s*<\/Text>[\s\S]*?>\s*\{summary\.usdt\.quantityText\}\s*<\/Text>/)
  assert.match(screen, /selectedWalletNetwork\.id === 'rgb-protocol'[\s\S]*?\{RGB_PROTOCOL_DESCRIPTION\}[\s\S]*?>\s*\{summary\.rgb\.euroText\}\s*<\/Text>[\s\S]*?>\s*\{summary\.rgb\.quantityText\}\s*<\/Text>/)
  assert.match(screen, /selectedWalletNetwork\.id === 'rgb-protocol' &&[\s\S]*?styles\.walletAssetNetworkDetailRgbShift/)
  assert.match(screen, /walletAssetNetworkDetailRgbShift: \{[^}]*?translateY: -12/)
  assert.match(screen, /walletAssetNetworkDetailRgbHeaderShift: \{[^}]*?translateX: -6[\s\S]*?translateY: -12/)
  assert.match(screen, /selectedWalletNetwork\.id === 'xaut-ethereum-mainnet'[\s\S]*?\{XAUT_ETHEREUM_MAINNET_DESCRIPTION\}[\s\S]*?walletAssetNetworkDetailDivider[\s\S]*?>\s*\{summary\.xaut\.euroText \+ ' EUR'\}\s*<\/Text>[\s\S]*?>\s*\{summary\.xaut\.quantityText\}\s*<\/Text>/)
  assert.match(screen, /walletAssetNetworkDetailBalance: \{[^}]*?alignItems: 'center',[^}]*?marginTop: 40/)
  assert.match(screen, /walletAssetNetworkDetailBalanceLightning: \{[^}]*?marginTop: 33/)
  assert.match(screen, /walletAssetNetworkDetailBalanceUsd: \{[\s\S]*?color: '#00BFFF',[\s\S]*?fontSize: 40,[\s\S]*?textShadowRadius: 9/)
  assert.match(screen, /walletAssetNetworkDetailBalanceBtc: \{[\s\S]*?marginTop: 6,[\s\S]*?color: '#00BFFF',[\s\S]*?fontSize: 28,[\s\S]*?textShadowRadius: 7/)
  assert.match(screen, /walletAssetIconPreloader: \{[^}]*?position: 'absolute',[^}]*?width: 82,[^}]*?height: 82,[^}]*?opacity: 0/)
  assert.match(screen, /referralCodesModalPanel: \{[\s\S]*?minHeight: 452/)
  assert.match(screen, /walletAssetModalBackdrop: \{[^}]*?paddingHorizontal: 18/)
  assert.match(screen, /walletAssetModalPanel: \{[^}]*?maxWidth: 376/)
})



test('the bottom bar cross-fades between four preloaded sections without animating Home', async () => {
  const screen = await readFile(screenPath, 'utf8')
  const timesRegularFont = await readFile(timesRegularFontPath)
  const timesBoldFont = await readFile(timesBoldFontPath)

  assert.ok(timesRegularFont.byteLength > 300_000)
  assert.ok(timesBoldFont.byteLength > 300_000)

  assert.match(screen, /const SECTIONS = \['Home', 'DeFi', 'AI', 'Tokenization'\] as const/)
  assert.match(screen, /const SECTION_TRANSITION_DURATION_MS = 140/)
  assert.match(screen, /const \[selectedSection, setSelectedSection\] = useState\(0\)/)
  assert.match(screen, /const defiSectionOpacity = useRef\(new Animated\.Value\(0\)\)\.current/)
  assert.match(screen, /const aiSectionOpacity = useRef\(new Animated\.Value\(0\)\)\.current/)
  assert.match(screen, /const settingsSectionOpacity = useRef\(new Animated\.Value\(0\)\)\.current/)
  assert.doesNotMatch(screen, /\{selectedSection === 0 && \(/)
  assert.match(screen, /pointerEvents=\{selectedSection === 0 \? 'auto' : 'none'\}/)
  assert.match(screen, /homeSection: \{[\s\S]*?zIndex: 1/)
  assert.match(screen, /style=\{styles\.homeSection\}/)
  assert.doesNotMatch(screen, /styles\.homeSection,[\s\S]*?opacity/)
  assert.match(screen, /<Animated\.View[\s\S]*?styles\.defiSectionOverlay,[\s\S]*?\{ opacity: defiSectionOpacity \}/)
  assert.match(screen, /<Animated\.View[\s\S]*?styles\.aiSectionOverlay,[\s\S]*?\{ opacity: aiSectionOpacity \}/)
  assert.match(screen, /<Animated\.View[\s\S]*?styles\.settingsSectionOverlay,[\s\S]*?\{ opacity: settingsSectionOpacity \}/)
  assert.match(screen, /defiSectionOverlay: \{[\s\S]*?zIndex: 2/)
  assert.match(screen, /accessibilityRole="header"[\s\S]*?style=\{styles\.defiSectionTitleContainer\}/)
  assert.match(screen, /defiSectionTitleContainer: \{[\s\S]*?top: 32/)
  assert.match(screen, /defiSectionTitle: \{[\s\S]*?fontFamily: 'serif'/)
  assert.match(screen, /defiSectionTitle: \{[\s\S]*?fontSize: 58/)
  assert.match(screen, /defiSectionTitle: \{[\s\S]*?fontWeight: '900'/)
  assert.match(screen, /Gli scambi TAG e USDT avvengono su un mercato esterno/)
  assert.match(screen, /Converti Property e TAG/)
  assert.doesNotMatch(screen, /useFundSwap|LiquidityPosition|Apri Liquidity Mining/)
  assert.match(screen, /const DEFI_MARKET_FILTERS = \[[\s\S]*?label: 'Paese'[\s\S]*?label: 'Luogo'[\s\S]*?label: 'Tipo'[\s\S]*?\] as const/)
  assert.doesNotMatch(screen, /label: 'Deuda'/)
  assert.match(screen, /const DEFI_MARKET_COUNTRIES = \[[\s\S]*?label: 'Argentina', code: 'ARG', enabled: true[\s\S]*?label: 'Italia', code: 'ITA', enabled: true[\s\S]*?label: 'USA', code: 'USA', enabled: false[\s\S]*?\] as const/)
  assert.match(screen, /const DEFI_MARKET_PLACES = \[[\s\S]*?label: 'CABA'[\s\S]*?label: 'Buenos Aires'[\s\S]*?label: 'Córdoba'[\s\S]*?label: 'Santa Fe'[\s\S]*?\] as const/)
  assert.match(screen, /const DEFI_MARKET_FILTERS = \[[\s\S]*?label: 'Paese'[\s\S]*?label: 'Luogo'[\s\S]*?label: 'Tipo'[\s\S]*?\] as const/)
  assert.match(screen, /const DEFI_MARKET_CATEGORIES = \[[\s\S]*?label: 'Residenziale'[\s\S]*?label: 'Commerciale'[\s\S]*?label: 'Agricolo'[\s\S]*?\] as const/)
  assert.doesNotMatch(screen, /Con deuda|Sin deuda|DEFI_MARKET_DEBT_OPTIONS/)
  assert.match(screen, /id: 'caba', countryId: 'argentina', label: 'CABA', code: '00'/)
  assert.match(screen, /id: 'buenos-aires', countryId: 'argentina', label: 'Buenos Aires', code: '01'/)
  assert.match(screen, /id: 'cordoba', countryId: 'argentina', label: 'Córdoba', code: '03'/)
  assert.match(screen, /id: 'santa-fe', countryId: 'argentina', label: 'Santa Fe', code: '12'/)
  const marketPlaces = screen.match(/const DEFI_MARKET_PLACES = \[[\s\S]*?\] as const/)?.[0] ?? ''
  assert.equal((marketPlaces.match(/countryId: 'italy'/g) ?? []).length, 20)
  assert.match(marketPlaces, /label: 'Piemonte', code: '01'[\s\S]*?label: 'Veneto', code: '05'[\s\S]*?label: 'Lazio', code: '12'[\s\S]*?label: 'Sardegna', code: '20'/)
  assert.match(screen, /id: 'residential', label: 'Residenziale', code: 'A'/)
  assert.match(screen, /id: 'commercial', label: 'Commerciale', code: 'B'/)
  assert.match(screen, /id: 'agricultural', label: 'Agricolo', code: 'C'/)
  assert.match(screen, /aiSectionOverlay: \{[\s\S]*?zIndex: 3/)
  assert.match(screen, /settingsSectionOverlay: \{[\s\S]*?zIndex: 4/)
  assert.equal((screen.match(/Affiliazione/g) ?? []).length, 4)
  assert.match(screen, /tokenizationTitleContainer: \{[\s\S]*?top: 53,[\s\S]*?right: 24,[\s\S]*?left: 24/)
  assert.match(screen, /tokenizationTitleText: \{[\s\S]*?fontSize: 40/)
  assert.match(screen, /accessibilityLabel="Affiliazione"[\s\S]*?styles\.tokenizationTitleText,[\s\S]*?styles\.tokenizationAffiliationTitleText/)
  assert.match(screen, /tokenizationAffiliationTitleText: \{[\s\S]*?fontSize: 42/)
  assert.match(screen, /const TOKENIZATION_AFFILIATION_INFO_TEXT =[\s\S]*?'Tramite il programma di affiliazione Rothbit, se porti qualcuno a tokenizzare il proprio immobile ricevi una ricompensa dal valore di 1\.000 euro per persona, con un bonus di 2000 euro ogni 5 persone\.'/)
  assert.match(screen, /const tokenizationAffiliationInfoBubbleProgress = useRef\(new Animated\.Value\(0\)\)\.current/)
  assert.match(screen, /Animated\.timing\(tokenizationAffiliationInfoBubbleProgress, \{[\s\S]*?toValue: isTokenizationAffiliationInfoVisible \? 1 : 0,[\s\S]*?duration: isTokenizationAffiliationInfoVisible \? 180 : 140,[\s\S]*?Easing\.out\(Easing\.cubic\)[\s\S]*?Easing\.in\(Easing\.quad\)[\s\S]*?useNativeDriver: true/)
  assert.match(screen, /<AnimatedPressable[\s\S]*?accessibilityElementsHidden=\{!isTokenizationAffiliationInfoVisible\}[\s\S]*?accessibilityLabel=\{TOKENIZATION_AFFILIATION_INFO_TEXT\}[\s\S]*?pointerEvents=\{isTokenizationAffiliationInfoVisible \? 'auto' : 'none'\}[\s\S]*?styles\.tokenizationAffiliationInfoBubble,[\s\S]*?opacity: tokenizationAffiliationInfoBubbleProgress,[\s\S]*?outputRange: \[2, -4\][\s\S]*?outputRange: \[0\.96, 1\][\s\S]*?\{TOKENIZATION_AFFILIATION_INFO_TEXT\}/)
  assert.doesNotMatch(screen, /LAND_IMAGE|accessibilityLabel="Terreno"|tokenizationPropertyImage|tokenizationPropertyCode|#ARG01C0/)
  assert.match(screen, /tokenizationPropertyCardContainer: \{[\s\S]*?top: 128,[\s\S]*?left: 38,[\s\S]*?width: 150,[\s\S]*?height: 150/)
  assert.match(screen, /<Pressable[\s\S]*?accessibilityLabel="Aggiungi proprietà"[\s\S]*?accessibilityRole="button"[\s\S]*?onPress=\{openReferralCodesModal\}[\s\S]*?style=\{styles\.tokenizationAddPropertyCard\}[\s\S]*?<Text accessible=\{false\} style=\{styles\.tokenizationAddPropertyPlus\}>[\s\S]*?\+[\s\S]*?<\/Text>/)
  assert.match(screen, /const referralAddress = propertyConversion\.address/)
  assert.match(screen, /const visibleReferralCodes = isValidEthereumAddress\(referralAddress\) \? \[referralAddress\] : \[\]/)
  assert.doesNotMatch(screen, /generateReferralCodes|REFERRAL_CODE_ALPHABET/)
  assert.match(screen, /La persona invitata dovrà inserire questo codice durante la creazione del wallet\./)
  assert.match(screen, /<Modal[\s\S]*?animationType="fade"[\s\S]*?source=\{BLUE_DEFI_IMAGE\}[\s\S]*?Codice di invito[\s\S]*?visibleReferralCodes\.map\(\(code\)[\s\S]*?\{code\.slice\(0, 6\)\}\.\.\.\{code\.slice\(-4\)\}[\s\S]*?onPress=\{\(\) => void copyReferralCode\(code\)\}[\s\S]*?COPIA/)
  assert.doesNotMatch(screen, /PROGRAMA DE AFILIACIÓN|Elegí un código y tocá Copiar para compartirlo con una persona\./)
  assert.doesNotMatch(screen, /referralCodesModalIcon/)
  assert.match(screen, /referralCodesModalTitle: \{[\s\S]*?fontSize: 29/)
  assert.match(screen, /<Image[\s\S]*?fadeDuration=\{0\}[\s\S]*?source=\{BLUE_DEFI_IMAGE\}[\s\S]*?styles\.referralCodesModalBackgroundImage/)
  assert.match(screen, /styles\.referralCodesModalBorderMask[\s\S]*?'#b47b20'[\s\S]*?'#d4af37'[\s\S]*?'#f3df8f'[\s\S]*?'#c49618'[\s\S]*?'#f6d365'[\s\S]*?'#aa7418'/)
  assert.match(screen, /accessibilityLabel="Codice di invito"[\s\S]*?colors=\{\['#B07A20', '#F6D365', '#FFF0A6', '#D4AF37', '#A06F18'\]\}/)
  assert.match(screen, /INVITO\s*<\/Text>[\s\S]*?copiedReferralCode === code[\s\S]*?'✓ COPIATO' : 'COPIA'/)
  assert.match(screen, /style=\{\(\{ pressed \}\) => \[[\s\S]*?referralCodeCopyButtonPressed[\s\S]*?<LinearGradient[\s\S]*?'#0AAEE0'[\s\S]*?'#0767BC'[\s\S]*?'#063F88'[\s\S]*?styles\.referralCodeCopyIcon[\s\S]*?referralCodeCopyIconBack[\s\S]*?referralCodeCopyIconFront/)
  assert.match(screen, /copiedReferralCode !== code &&[\s\S]*?styles\.referralCodeCopyButtonTextOutline[\s\S]*?referralCodeCopyButtonTextOutline: \{[\s\S]*?textShadowColor: '#000000'[\s\S]*?textShadowRadius: 1\.15/)
  assert.equal((screen.match(/boxShadow: '0 0 1\.15px #000000'/g) ?? []).length, 2)
  assert.match(screen, /const copyReferralCode = async \(code: string\): Promise<void> => \{[\s\S]*?rothbitClipboard\?\.setStringAsync\(code\)[\s\S]*?setCopiedReferralCode\(code\)[\s\S]*?REFERRAL_COPY_FEEDBACK_DURATION_MS/)
  assert.match(screen, /accessibilityLiveRegion="polite"[\s\S]*?✓ Codice \{copiedReferralCode\} copiato/)
  assert.match(screen, /tokenizationAddPropertyCard: \{[\s\S]*?top: 128,[\s\S]*?left: 216,[\s\S]*?width: 150,[\s\S]*?height: 150,[\s\S]*?alignItems: 'center',[\s\S]*?justifyContent: 'center',[\s\S]*?borderWidth: 3,[\s\S]*?borderColor: '#00BFFF',[\s\S]*?borderRadius: 22,[\s\S]*?backgroundColor: 'rgba\(107, 112, 120, 0\.58\)',[\s\S]*?boxShadow: '0 0 14px 2px rgba\(0, 191, 255, 0\.65\)'/)
  assert.match(screen, /tokenizationAddPropertyPlus: \{[\s\S]*?color: '#00BFFF',[\s\S]*?fontFamily: 'sans-serif-light',[\s\S]*?fontSize: 78,[\s\S]*?fontWeight: '300',[\s\S]*?lineHeight: 84,[\s\S]*?textShadowColor: 'rgba\(0, 191, 255, 0\.82\)'/)
  assert.match(screen, /tokenizationNewLabelContainer: \{[\s\S]*?top: 342,[\s\S]*?right: 12,[\s\S]*?left: 12/)
  assert.equal((screen.match(/\bTokenizzazione\b/g) ?? []).length, 4)
  assert.match(screen, /accessibilityLabel="Contenitore nuova tokenizzazione"[\s\S]*?style=\{styles\.tokenizationNewCardContainer\}[\s\S]*?<GoldBorder[\s\S]*?backgroundSource=\{BLUE_DEFI_IMAGE\}[\s\S]*?borderWidth=\{4\}[\s\S]*?style=\{styles\.tokenizationNewCardSurface\}/)
  assert.match(screen, /tokenizationNewCardContainer: \{[\s\S]*?top: 408,[\s\S]*?right: 38,[\s\S]*?left: 38/)
  assert.match(screen, /tokenizationNewCardSurface: \{[\s\S]*?height: 384/)
  assert.match(screen, /<GoldBorder[\s\S]*?backgroundSource=\{BLUE_DEFI_IMAGE\}[\s\S]*?borderWidth=\{4\}[\s\S]*?style=\{styles\.tokenizationNewCardSurface\}[\s\S]*?\/>[\s\S]*?!isTokenizationMarketSelectorVisible && \([\s\S]*?<Pressable[\s\S]*?Seleziona il mercato del tuo immobile/)
  assert.match(screen, /accessibilityLabel=\{[\s\S]*?Seleziona il mercato del tuo immobile[\s\S]*?Mercato selezionato \$\{tokenizationMarketCode\}[\s\S]*?event\.stopPropagation\(\)[\s\S]*?toggleTokenizationMarketSelector\(\)[\s\S]*?style=\{styles\.tokenizationMarketPrompt\}/)
  assert.match(screen, /\? 'Seleziona il mercato\\ndel tuo immobile'[\s\S]*?: `Mercato: \$\{tokenizationMarketCode\}`/)
  assert.match(screen, /tokenizationMarketPrompt: \{[\s\S]*?top: 18,[\s\S]*?right: 16,[\s\S]*?left: 16,[\s\S]*?borderColor: '#00BFFF',[\s\S]*?zIndex: 2/)
  assert.match(screen, /!isTokenizationMarketSelectorVisible && \([\s\S]*?accessibilityLabel="Prenotazione videochiamata"[\s\S]*?Prenota una videochiamata[\s\S]*?Scegli data e ora per parlare con un consulente/)
  assert.match(screen, /const datePickerValue = selectedTokenizationCallDate \?\? new Date\(\)[\s\S]*?const firstDayOfDisplayedMonth = new Date\([\s\S]*?datePickerValue\.getFullYear\(\),[\s\S]*?datePickerValue\.getMonth\(\),[\s\S]*?1[\s\S]*?\)\.getDay\(\)[\s\S]*?DateTimePickerAndroid\.open\(\{[\s\S]*?value: datePickerValue,[\s\S]*?mode: 'date',[\s\S]*?firstDayOfWeek: firstDayOfDisplayedMonth,[\s\S]*?setSelectedTokenizationCallDate\(date\)[\s\S]*?DateTimePickerAndroid\.open\(\{[\s\S]*?mode: 'time',[\s\S]*?is24Hour: true,[\s\S]*?setSelectedTokenizationCallTime\(date\)/)
  assert.equal((screen.match(/textColor: '#B9D9FF'/g) ?? []).length, 4)
  assert.doesNotMatch(screen, /TOKENIZATION_CALL_DATES|TOKENIZATION_CALL_TIMES/)
  assert.match(screen, /Scegli una data[\s\S]*?CALENDARIO ›[\s\S]*?Scegli un orario[\s\S]*?OROLOGIO ›/)
  assert.doesNotMatch(screen, /tokenizationCallSummary|✓ Call:/)
  assert.match(screen, /const canExecuteTokenization =[\s\S]*?tokenizationMarketCode !== ''[\s\S]*?selectedTokenizationCallDate != null[\s\S]*?selectedTokenizationCallTime != null/)
  assert.match(screen, /const TOKENIZATION_WHATSAPP_NUMBER = '3714591192'/)
  assert.match(screen, /const handleConfirmTokenizationPress = \(\): void => \{[\s\S]*?tokenizationMarketCode === ''[\s\S]*?selectedTokenizationCallDate == null[\s\S]*?selectedTokenizationCallTime == null[\s\S]*?Richiesta di tokenizzazione immobiliare: tipo di asset = #\$\{tokenizationMarketCode\},[\s\S]*?videochiamata = \$\{callDate\} \$\{callTime\}[\s\S]*?https:\/\/wa\.me\/\$\{TOKENIZATION_WHATSAPP_NUMBER\}\?text=\$\{encodeURIComponent\(message\)\}[\s\S]*?Linking\.openURL\(whatsappUrl\)/)
  assert.match(screen, /tokenizationInvitation\(getInvitationCode\(\)\)[\s\S]*?videochiamata = \$\{callDate\} \$\{callTime\}` \+ invitation/)
  assert.match(screen, /tokenizationExecuteButton: \{[\s\S]*?top: 320/)
  assert.match(screen, /accessibilityLabel="Prenotazione videochiamata"[\s\S]*?style=\{styles\.tokenizationCallBooking\}/)
  assert.match(screen, /tokenizationCallBooking: \{[\s\S]*?top: 106,[\s\S]*?right: 16,[\s\S]*?left: 16,[\s\S]*?minHeight: 196,[\s\S]*?paddingTop: 12,[\s\S]*?borderColor: 'rgba\(0, 191, 255, 0\.72\)'/)
  assert.match(screen, /tokenizationCallHeader: \{[\s\S]*?marginBottom: 20/)
  assert.match(screen, /tokenizationCallPickerButton: \{[\s\S]*?minHeight: 48,[\s\S]*?marginBottom: 9/)
  assert.match(screen, /styles\.tokenizationCallPickerButton,[\s\S]*?styles\.tokenizationCallDatePickerButton/)
  assert.match(screen, /tokenizationCallDatePickerButton: \{[\s\S]*?marginBottom: 15/)
  assert.doesNotMatch(screen, /tokenizationCallBookingWithSummary|tokenizationCallTimePickerButton/)
  assert.match(screen, /isTokenizationMarketSelectorVisible && \([\s\S]*?style=\{styles\.tokenizationMarketSelector\}[\s\S]*?DEFI_MARKET_FILTERS\.map[\s\S]*?selectedTokenizationMarketFilter === 'country'[\s\S]*?DEFI_MARKET_COUNTRIES\.map[\s\S]*?selectedTokenizationMarketFilter === 'place'[\s\S]*?DEFI_MARKET_PLACES\.filter[\s\S]*?place\.countryId === selectedTokenizationMarketCountry[\s\S]*?selectedTokenizationMarketFilter === 'category'[\s\S]*?DEFI_MARKET_CATEGORIES\.map/)
  assert.match(screen, /country\.id === selectedTokenizationMarketCountry[\s\S]*?setTokenizationMarketCode\([\s\S]*?`\$\{countryCode\}\$\{placeCode\}\$\{category\.code\}`[\s\S]*?setIsTokenizationMarketSelectorVisible\(false\)/)
  assert.match(screen, /const canAdvanceTokenizationMarketFilter =[\s\S]*?selectedTokenizationMarketFilter === 'country'[\s\S]*?selectedTokenizationMarketFilter === 'place'/)
  assert.match(screen, /tokenizationMarketSelector: \{[\s\S]*?top: 16,[\s\S]*?right: 12,[\s\S]*?left: 12,[\s\S]*?height: 230,[\s\S]*?borderRadius: 16/)
  assert.match(screen, /tokenizationMarketPromptText: \{[\s\S]*?paddingHorizontal: 28,[\s\S]*?textAlign: 'center',[\s\S]*?translateX: -6/)
  assert.match(screen, /tokenizationMarketPromptArrow: \{[\s\S]*?position: 'absolute',[\s\S]*?top: 16,[\s\S]*?right: 14/)
  assert.match(screen, /tokenizationPropertyCard: \{[\s\S]*?width: 150,[\s\S]*?height: 150,[\s\S]*?boxShadow: '0 0 14px 2px rgba\(0, 191, 255, 0\.65\)'/)
  assert.doesNotMatch(screen, /tokenizationPropertyTitle/)
  assert.match(screen, /tokenizationPropertyInfoButton: \{[\s\S]*?top: 1,[\s\S]*?right: 1/)
  assert.match(screen, /tokenizationAffiliationCount: \{[\s\S]*?top: 49,[\s\S]*?color: '#DDF7FF',[\s\S]*?fontSize: 42,[\s\S]*?textAlign: 'center',[\s\S]*?textShadowColor: '#00BFFF'/)
  assert.match(screen, /tokenizationAffiliationInfoBubble: \{[\s\S]*?top: 52,[\s\S]*?left: 0,[\s\S]*?width: 344,[\s\S]*?minHeight: 112,[\s\S]*?paddingHorizontal: 24,[\s\S]*?borderColor: '#00BFFF',[\s\S]*?backgroundColor: 'rgba\(1, 0, 32, 0\.97\)'/)
  assert.match(screen, /tokenizationAffiliationInfoText: \{[\s\S]*?fontSize: 13,[\s\S]*?lineHeight: 18,[\s\S]*?textAlign: 'justify'/)
  assert.match(screen, /tokenizationAffiliationInfoBubbleTail: \{[\s\S]*?top: -9,[\s\S]*?left: 117/)
  assert.match(screen, /activeSectionOverlay: \{[\s\S]*?zIndex: 5/)
  assert.match(screen, /bottomBar: \{[\s\S]*?zIndex: 6/)
  assert.equal((screen.match(/source=\{CHAT_BACKGROUND_IMAGE\}/g) ?? []).length, 1)
  assert.equal((screen.match(/source=\{BACKGROUND_IMAGE\}/g) ?? []).length, 3)
  assert.doesNotMatch(screen, /\{selectedSection === 1 && \(/)
  assert.match(screen, /sectionBackgroundImage: \{[\s\S]*?resizeMode: 'cover'/)
  assert.match(screen, /const overlayOpacities = \[[\s\S]*?defiSectionOpacity,[\s\S]*?aiSectionOpacity,[\s\S]*?settingsSectionOpacity/)
  assert.match(screen, /const currentOpacity = currentSection === 0/)
  assert.match(screen, /const nextOpacity = nextSection === 0/)
  assert.match(screen, /if \(nextOpacity != null\) \{[\s\S]*?nextOpacity\.setValue\(0\)/)
  assert.match(screen, /Animated\.timing\(animatedOpacity, \{[\s\S]*?duration: SECTION_TRANSITION_DURATION_MS/)
  assert.match(screen, /easing: Easing\.inOut\(Easing\.ease\)/)
  assert.match(screen, /Animated\.timing\(animatedOpacity, \{[\s\S]*?useNativeDriver: true/)
  assert.match(screen, /opacity\.setValue\(nextSection === index \+ 1 \? 1 : 0\)/)
  assert.match(screen, /selectedSection === 1 && styles\.activeSectionOverlay/)
  assert.match(screen, /selectedSection === 2 && styles\.activeSectionOverlay/)
  assert.match(screen, /selectedSection === 3 && styles\.activeSectionOverlay/)
  assert.doesNotMatch(screen, /Animated\.parallel\(transitions\)/)
  assert.match(screen, /disabled=\{isSectionTransitioning\}/)
  assert.match(screen, /if \(nextSection === currentSection \|\| isSectionTransitioningRef\.current\)/)
  assert.match(screen, /defiSectionOpacity\.setValue\(nextSection === 1 \? 1 : 0\)/)
  assert.match(screen, /aiSectionOpacity\.setValue\(nextSection === 2 \? 1 : 0\)/)
  assert.match(screen, /settingsSectionOpacity\.setValue\(nextSection === 3 \? 1 : 0\)/)
  assert.match(screen, /AccessibilityInfo\.isReduceMotionEnabled\(\)/)
  assert.match(screen, /AccessibilityInfo\.addEventListener\([\s\S]*?'reduceMotionChanged'/)
  assert.match(screen, /if \(reduceMotionEnabledRef\.current\) \{[\s\S]*?setValue/)
  assert.equal((screen.match(/<Image source=\{(?:BTC|USDT|XAUT|ROTHBIT)_ICON\}/g) ?? []).length, 4)
  assert.match(screen, /accessibilityLabel="Navigazione sezioni"/)
  assert.match(screen, /accessibilityRole="tab"/)
  assert.match(screen, /accessibilityState=\{\{ selected: isSelected \}\}/)
  assert.match(screen, /onPress=\{\(\) => selectSection\(index\)\}/)
  assert.match(screen, /source=\{BOTTOM_BTC_ICON\}/)
  assert.match(screen, /source=\{BOTTOM_BTC_GOLD_ICON\}/)
  assert.match(screen, /source=\{BOTTOM_DEFI_ICON\}/)
  assert.match(screen, /source=\{BOTTOM_DEFI_GOLD_ICON\}/)
  assert.match(screen, /source=\{BOTTOM_AI_ICON\}/)
  assert.match(screen, /source=\{BOTTOM_AI_GOLD_ICON\}/)
  assert.match(screen, /source=\{BOTTOM_TOKENIZATION_GOLD_ICON\}[\s\S]*?style=\{styles\.bottomTokenizationIconLayer\}[\s\S]*?source=\{BOTTOM_TOKENIZATION_ICON\}[\s\S]*?styles\.bottomTokenizationIconLayer,[\s\S]*?\{ opacity: isSelected \? 0 : 1 \}/)
  assert.match(screen, /\{ opacity: isSelected \? 0 : 1 \}/)
  assert.match(screen, /\{ opacity: isSelected \? 1 : 0 \}/)
  assert.match(
    screen,
    /bottomBitcoinIconLayer: \{[\s\S]*?position: 'absolute',[\s\S]*?top: 0,[\s\S]*?left: 0,[\s\S]*?width: 56,[\s\S]*?height: 56/
  )
  assert.match(
    screen,
    /bottomBitcoinGoldIconLayer: \{[\s\S]*?top: 0\.75,[\s\S]*?left: 0,[\s\S]*?width: 55\.5,[\s\S]*?height: 55\.5/
  )
  assert.match(
    screen,
    /bottomDefiIconLayer: \{[\s\S]*?position: 'absolute',[\s\S]*?width: 82,[\s\S]*?height: 82/
  )
  assert.match(
    screen,
    /bottomTokenizationIconLayer: \{[\s\S]*?position: 'absolute',[\s\S]*?width: 50,[\s\S]*?height: 50/
  )
  assert.doesNotMatch(screen, /bottomBarItemSelected/)
  assert.match(
    screen,
    /bottomBar: \{[\s\S]*?position: 'absolute',[\s\S]*?right: 0,[\s\S]*?bottom: 0,[\s\S]*?left: 0/
  )
  assert.match(screen, /bottomBar: \{[\s\S]*?backgroundColor: '#010020'/)
  assert.doesNotMatch(
    screen.match(/bottomBar: \{[\s\S]*?\n  \},/)?.[0] ?? '',
    /borderRadius/
  )
  assert.match(screen, /accessibilityLabel="Barra prompt LLM"/)
  assert.match(screen, /<Text style=\{styles\.aiComingSoonText\}>prossimamente\.\.\.<\/Text>/)
  assert.match(screen, /aiComingSoonText: \{[\s\S]*?fontSize: 42/)
  assert.match(screen, /accessibilityLabel="Messaggio per LLM"/)
  assert.match(screen, /placeholder="Chiedi a Rothbit AI"/)
  assert.match(screen, /chatInput: \{[\s\S]*?fontFamily: 'serif'/)
  assert.match(screen, /accessibilityLabel="Invia messaggio"/)
  assert.match(screen, /style=\{styles\.chatSendButtonBackground\}/)
  assert.match(screen, /imageStyle=\{styles\.chatSendButtonBackgroundImage\}/)
  assert.match(screen, /style=\{styles\.chatSendArrowShaft\}/)
  assert.match(screen, /style=\{styles\.chatSendArrowLeftWing\}/)
  assert.match(screen, /style=\{styles\.chatSendArrowRightWing\}/)
  assert.match(screen, /chatComposer: \{[\s\S]*?bottom: 88/)
})

test('the Home swap action connects Property conversion while preserving asset selectors', async () => {
  const screen = await readFile(screenPath, 'utf8')
  const swapAssets = screen.match(/const SWAP_ASSETS = \[[\s\S]*?\] as const/)?.[0] ?? ''

  assert.match(swapAssets, /id: 'bitcoin',[\s\S]*?name: 'Bitcoin'/)
  assert.match(swapAssets, /id: 'usdt',[\s\S]*?name: 'USDT'/)
  assert.match(swapAssets, /id: 'xaut',[\s\S]*?name: 'XAUT'/)
  assert.match(swapAssets, /id: 'real-estate',[\s\S]*?name: 'Immobiliare'[\s\S]*?icon: ROTHBIT_ICON/)
  assert.match(screen, /const SWAP_NETWORK_OPTIONS = \{[\s\S]*?usdt:[\s\S]*?id: 'ethereum', label: 'Ethereum'[\s\S]*?id: 'rgb', label: 'RGB'[\s\S]*?bitcoin:[\s\S]*?id: 'blockchain', label: 'Mainnet'[\s\S]*?id: 'lightning', label: 'Lightning Network'/)
  assert.match(screen, /function defaultSwapNetworkForAsset[\s\S]*?asset\.id === 'usdt'[\s\S]*?return 'ethereum'[\s\S]*?asset\.id === 'bitcoin'[\s\S]*?return 'blockchain'/)
  assert.match(screen, /function oppositeSwapNetworkForAsset[\s\S]*?asset\.id === 'usdt'[\s\S]*?networkId === 'rgb' \? 'ethereum' : 'rgb'[\s\S]*?asset\.id === 'bitcoin'[\s\S]*?networkId === 'lightning' \? 'blockchain' : 'lightning'/)
  assert.match(screen, /function defaultSwapNetworkSelections[\s\S]*?from: defaultSwapNetworkForAsset\(SWAP_ASSETS\[1\]\)[\s\S]*?to: defaultSwapNetworkForAsset\(SWAP_ASSETS\[3\]\)/)
  assert.match(screen, /useState<SwapNetworkSelections>\(defaultSwapNetworkSelections\)/)
  assert.match(screen, /type SwapRealEstateSelections = Record<SwapSelector, SwapRealEstateSelection>/)
  assert.match(screen, /useState<SwapRealEstateSelections>\(emptySwapRealEstateSelections\)/)
  assert.equal(
    (screen.match(/DEFI_MARKET_CATEGORIES\.map\(\(category\) =>/g) ?? []).length,
    2
  )
  assert.match(screen, /renderSwapRealEstateMarketSelector[\s\S]*?const selection = swapRealEstateSelections\[selector\][\s\S]*?DEFI_MARKET_FILTERS\.map[\s\S]*?selection\.marketFilter === 'country'[\s\S]*?DEFI_MARKET_COUNTRIES\.map[\s\S]*?selection\.marketFilter === 'place'[\s\S]*?DEFI_MARKET_PLACES\.filter[\s\S]*?place\.countryId === selection\.marketCountry[\s\S]*?selection\.marketFilter === 'category'[\s\S]*?DEFI_MARKET_CATEGORIES\.map/)
  assert.equal((screen.match(/decelerationRate=\{0\.9\}/g) ?? []).length, 2)
  assert.match(screen, /setOpenSwapMarketSelector\(selector\)/)
  assert.match(screen, /selection\.mode == null[\s\S]*?accessibilityLabel="Fondi"[\s\S]*?selectSwapRealEstateMode\(selector, 'funds'\)[\s\S]*?accessibilityLabel="Singolo immobile"[\s\S]*?selectSwapRealEstateMode\(selector, 'single-property'\)/)
  assert.match(screen, /if \(selection\.mode === 'single-property'\) \{[\s\S]*?return 'Singolo immobile'/)
  assert.doesNotMatch(screen, /Singolo immobile:|indirizzo inserito/)
  assert.match(screen, /selection\.mode === 'single-property'[\s\S]*?Inserisci l’indirizzo dell’immobile[\s\S]*?accessibilityLabel="Indirizzo dell'immobile"[\s\S]*?updateSwapRealEstateSelection\(selector, \{ propertyAddress: value \}\)[\s\S]*?accessibilityLabel="Conferma indirizzo immobile"/)
  assert.match(screen, /propertyConversionRoute[\s\S]*?swapRealEstateSelections.from.mode === 'single-property' && swapRealEstateSelections.to.mode === 'funds'/)
  assert.match(screen, /selection.mode === 'single-property' && isValidEthereumAddress\(selection.propertyAddress\)/)
  assert.match(screen, /country\.id === selection\.marketCountry[\s\S]*?`\$\{countryCode\}\$\{placeCode\}\$\{category\.code\}`/)
  assert.match(screen, /Seleziona Paese, Luogo e Tipo per Immobiliare/)
  assert.match(screen, /Fondi o Singolo immobile/)
  assert.match(screen, /Inserisci l'indirizzo dell'immobile/)
  assert.match(screen, /const \[isSwapVisible, setIsSwapVisible\] = useState\(false\)/)
  assert.match(screen, /useState<SwapAsset>\(SWAP_ASSETS\[1\]\)/)
  assert.match(screen, /useState<SwapAsset>\(SWAP_ASSETS\[3\]\)/)
  assert.match(screen, /accessibilityLabel="Apri Scambia"[\s\S]*?onPress=\{openSwap\}/)
  assert.match(screen, /visible=\{isSwapVisible\}/)
  assert.match(screen, /onRequestClose=\{closeSwap\}/)
  assert.match(screen, /accessibilityLabel="Chiudi Scambia"[\s\S]*?onPress=\{closeSwap\}/)
  assert.match(screen, /const resetSwap = \(\): void => \{[\s\S]*?setSwapFromAsset\(SWAP_ASSETS\[1\]\)[\s\S]*?setSwapToAsset\(SWAP_ASSETS\[3\]\)[\s\S]*?setSwapAmount\(''\)[\s\S]*?setOpenSwapSelector\(null\)/)
  assert.match(screen, /setOpenSwapNetworkSelector\(null\)[\s\S]*?setSwapNetworkSelections\(defaultSwapNetworkSelections\(\)\)/)
  assert.match(screen, /availableSwapAssetsForCounterpart\(swapToAsset\)\.map/)
  assert.match(screen, /availableSwapAssetsForCounterpart\(swapFromAsset\)\.map/)
  assert.equal((screen.match(/<SwapSelectorArrow expanded=\{openSwapSelector === '(?:from|to)'\} \/>/g) ?? []).length, 2)
  assert.match(screen, /function SwapSelectorArrow[\s\S]*?Animated\.spring\(rotation,[\s\S]*?outputRange: \['0deg', '180deg'\][\s\S]*?swapSelectorArrowShaft[\s\S]*?swapSelectorArrowLeftWing[\s\S]*?swapSelectorArrowRightWing/)
  assert.match(screen, /swapSelectorArrowButton: \{[\s\S]*?width: 44,[\s\S]*?height: 44,[\s\S]*?borderColor: '#77D5FF',[\s\S]*?shadowColor: '#00BFFF'/)
  assert.doesNotMatch(screen, /swapSelectorChevron|>⌄<\/Text>/)
  assert.match(screen, /const supportsSameAssetSwap = asset\.id === 'usdt' \|\| asset\.id === 'bitcoin'/)
  assert.match(screen, /asset\.id === otherAsset\.id &&[\s\S]*?asset\.id !== 'real-estate' &&[\s\S]*?!supportsSameAssetSwap[\s\S]*?return/)
  assert.match(screen, /asset\.id === otherAsset\.id && supportsSameAssetSwap[\s\S]*?oppositeSwapNetworkForAsset\(asset, currentSelections\[otherSelector\]\)/)
  assert.match(screen, /if \(asset\.id === 'usdt' \|\| asset\.id === 'bitcoin'\) \{[\s\S]*?setOpenSwapNetworkSelector\(selector\)[\s\S]*?return/)
  assert.match(screen, /renderSwapNetworkSelector[\s\S]*?asset\.id === 'usdt'[\s\S]*?SWAP_NETWORK_OPTIONS\.usdt[\s\S]*?asset\.id === 'bitcoin'[\s\S]*?SWAP_NETWORK_OPTIONS\.bitcoin[\s\S]*?selectSwapNetwork\(selector, network\.id\)/)
  assert.match(screen, /const isSelected = swapNetworkSelections\[selector\] === network\.id[\s\S]*?accessibilityState=\{\{ selected: isSelected \}\}[\s\S]*?isSelected && styles\.swapNetworkOptionSelected/)
  assert.match(screen, /selectedAsset\.id === otherAsset\.id &&[\s\S]*?selectedAsset\.id === 'usdt' \|\| selectedAsset\.id === 'bitcoin'[\s\S]*?nextSelections\[otherSelector\] = oppositeSwapNetworkForAsset/)
  assert.match(screen, /Rete attuale: \{swapNetworkSelectionLabel\(selector\)\}[\s\S]*?Tocca un’altra rete per cambiarla/)
  assert.match(screen, /isSelected && \([\s\S]*?styles\.swapNetworkOptionStatus[\s\S]*?✓ Selezionata/)
  assert.match(screen, /const \[isSendRealEstateSelectorVisible, setIsSendRealEstateSelectorVisible\] =[\s\S]*?useState\(false\)/)
  assert.match(screen, /setIsSendRealEstateSelectorVisible\(asset\.id === 'real-estate'\)/)
  assert.match(screen, /selection\.marketFilter === 'country'[\s\S]*?DEFI_MARKET_COUNTRIES\.map[\s\S]*?selection\.marketFilter === 'place'[\s\S]*?DEFI_MARKET_PLACES\.filter[\s\S]*?selection\.marketFilter === 'category'[\s\S]*?DEFI_MARKET_CATEGORIES\.map/)
  assert.equal((screen.match(/swapNetworkSelectionLabel\('(?:from|to)'\)/g) ?? []).length, 2)
  assert.match(screen, /const invertSwapAssets = \(\): void => \{[\s\S]*?setSwapFromAsset\(swapToAsset\)[\s\S]*?setSwapToAsset\(swapFromAsset\)[\s\S]*?from: currentSelections\.to,[\s\S]*?to: currentSelections\.from[\s\S]*?setSwapAmount\(''\)/)
  assert.match(screen, /setSwapNetworkSelections\(\(currentSelections\) => \(\{[\s\S]*?from: currentSelections\.to,[\s\S]*?to: currentSelections\.from/)
  assert.match(screen, /accessibilityLabel="Inverti asset"[\s\S]*?onPress=\{invertSwapAssets\}/)
  assert.match(screen, /const SWAP_INVERT_ICON = require\('\.\/images\/swap\.png'\)/)
  assert.equal(
    (screen.match(/fadeDuration=\{0\}[\s\S]*?source=\{SWAP_INVERT_ICON\}/g) ?? []).length,
    2
  )
  assert.match(screen, /source=\{SWAP_INVERT_ICON\}[\s\S]*?styles\.swapInvertButtonIcon/)
  assert.match(screen, /swapInvertButton: \{[\s\S]*?width: 76,[\s\S]*?height: 76,[\s\S]*?borderColor: '#58BFFF',[\s\S]*?borderRadius: 38,[\s\S]*?shadowColor: '#00BFFF'/)
  assert.match(screen, /swapInvertButtonIcon: \{[\s\S]*?width: 48,[\s\S]*?height: 48,[\s\S]*?resizeMode: 'contain'/)
  assert.doesNotMatch(screen, /swapInvertButtonText|>⇅<\/Text>/)
  assert.match(screen, /keyboardType="decimal-pad"/)
  assert.match(screen, /onSubmitEditing=\{Keyboard\.dismiss\}[\s\S]*?returnKeyType="done"/)
  assert.match(screen, /import .*estimateSwap.* from '\.\/currency'/)
  assert.match(screen, /return estimateSwap\(amount, fromAsset.id, toAsset.id\)/)
  assert.match(swapAssets, /symbol: 'EUR'/)
  assert.match(screen, /swapFromAsset.id === 'real-estate'[\s\S]*?swapRealEstateSelectionLabel\('from'\)/)
  assert.match(screen, /Risultato swap non disponibile[\s\S]*?swapEstimatedAmount[\s\S]*?swapResultUnit/)
  assert.match(screen, /swapEstimatedAmount != null && !propertyConversionRoute && \([\s\S]*?accessibilityLabel="Price Impact 3%"[\s\S]*?style=\{styles\.swapPriceImpact\}[\s\S]*?Price Impact: 3%/)
  assert.match(screen, /swapPriceImpact: \{[\s\S]*?marginTop: 7,[\s\S]*?fontSize: 15/)
  assert.doesNotMatch(screen, /Preventivo mock · valori temporanei/)
  assert.match(screen, /<PropertyConversionDetails quote=\{propertyConversion.quote\}/)
  assert.match(screen, /swapQuoteSpacer: \{[\s\S]*?height: 17,[\s\S]*?marginTop: 18/)
  assert.equal((screen.match(/swapFromAsset\.id === 'bitcoin' && styles\.swapAssetIconBitcoin|swapToAsset\.id === 'bitcoin' && styles\.swapAssetIconBitcoin/g) ?? []).length, 2)
  assert.equal((screen.match(/asset\.id === 'bitcoin' && styles\.swapAssetMenuIconBitcoin/g) ?? []).length, 2)
  assert.match(screen, /swapAssetIconBitcoin: \{[\s\S]*?transform: \[\{ scale: 1\.76 \}\]/)
  assert.match(screen, /swapAssetMenuIconBitcoin: \{[\s\S]*?transform: \[\{ scale: 1\.76 \}\]/)
  assert.match(screen, /swapHeader: \{[\s\S]*?height: 112,[\s\S]*?paddingTop: 42/)
  assert.doesNotMatch(screen.match(/swapHeader: \{[\s\S]*?\n  \},/)?.[0] ?? '', /marginTop/)
  assert.match(screen, /swapContent: \{[\s\S]*?paddingTop: 98/)
  assert.match(screen, /swapSubmitButton: \{[\s\S]*?marginTop: 16/)
  assert.match(screen, /swapTitle: \{[\s\S]*?fontSize: 48/)
  assert.match(screen, /swapSubmitButtonText: \{[\s\S]*?fontSize: 26/)
  assert.match(screen, /openSwapSelector === 'from' && styles\.swapAssetCardExpanded/)
  assert.match(screen, /openSwapSelector === 'to' && styles\.swapAssetCardExpanded/)
  assert.match(screen, /swapAssetCardExpanded: \{[\s\S]*?elevation: 20,[\s\S]*?zIndex: 20/)
  assert.match(screen, /swapAssetCardFrom: \{[\s\S]*?zIndex: 4/)
  assert.match(screen, /swapAssetCardTo: \{[\s\S]*?zIndex: 2/)
  assert.match(screen, /Inserisci un importo/)
  assert.match(screen, /Inserisci un importo valido/)
  assert.match(screen, /swapOperation.ready &&[\s\S]*?!swapOperation.preparing && !swapOperation.busy && !swapOperation.record/)
  assert.doesNotMatch(screen, /Funzione swap non ancora disponibile/)
  assert.doesNotMatch(screen, /setSwapValidationMessage\('Swap eseguito con successo!'\)/)
  assert.match(screen, /void propertyConversion.submit\(\)/)
  assert.match(screen, /isSwapSuccessMessage && styles\.swapValidationMessageSuccess/)
  assert.match(screen, /\(isSwapInvalidAmountMessage \|\| isSwapMissingCategoryMessage\) &&[\s\S]*?styles\.swapValidationMessageError/)
  assert.match(screen, /swapValidationMessageError: \{[\s\S]*?color: '#FF073A'/)
  assert.match(screen, /swapValidationMessage: \{[\s\S]*?fontSize: 22,[\s\S]*?lineHeight: 27,[\s\S]*?translateY: -20/)
  const successStyle = screen.match(/swapValidationMessageSuccess: \{[\s\S]*?\n  \},/)?.[0] ?? ''
  assert.match(successStyle, /color: '#39FF14'/)
  assert.doesNotMatch(
    successStyle,
    /\n\s+(?:height|marginTop|paddingTop|fontSize|lineHeight):/
  )
  assert.doesNotMatch(screen, /makerInit|makerExecute|takerInit|takerExecute/)
})

test('the Home send action opens a dedicated screen matching receive and swap', async () => {
  const screen = await readFile(screenPath, 'utf8')

  assert.doesNotMatch(screen, /require\('\.\/images\/send\.png'\)/)
  assert.match(screen, /const \[isSendVisible, setIsSendVisible\] = useState\(false\)/)
  assert.match(screen, /accessibilityLabel="Apri Invia"[\s\S]*?onPress=\{openSend\}[\s\S]*?source=\{SEND_ICON\}/)
  assert.match(screen, /visible=\{isSendVisible\}/)
  assert.match(screen, /onRequestClose=\{closeSend\}/)
  assert.match(screen, /source=\{BLUE_DEFI_IMAGE\}[\s\S]*?style=\{styles\.swapScreen\}[\s\S]*?styles\.swapNightOverlay/)
  assert.match(screen, /accessibilityLabel="Chiudi Invia"[\s\S]*?onPress=\{closeSend\}/)
  assert.match(screen, /accessibilityRole="header" style=\{\[styles\.swapTitle, styles\.sendTitle\]\}>Invia<\/Text>/)
  assert.match(screen, /const \[selectedSendAsset, setSelectedSendAsset\] = useState<WalletAsset \| null>\(null\)/)
  assert.match(screen, /Seleziona l'asset da inviare/)
  assert.match(screen, /WALLET_ASSETS\.map\(\(asset\) =>/)
  assert.match(screen, /accessibilityLabel=\{`Seleziona \$\{asset\.name\} da inviare`\}/)
  assert.match(screen, /accessibilityState=\{\{ selected: isSelected \}\}/)
  assert.match(screen, /onPress=\{\(\) => selectSendAsset\(asset\)\}/)
  assert.match(screen, /isSelected && styles\.sendAssetOptionSelected/)
  assert.match(screen, /const \[sendRecipientAddress, setSendRecipientAddress\] = useState\(''\)/)
  assert.match(screen, /const \[selectedSendNetwork, setSelectedSendNetwork\] =[\s\S]*?useState<SendNetworkId \| null>\(null\)/)
  assert.match(screen, /const \[isSendNetworkSelectorVisible, setIsSendNetworkSelectorVisible\] =[\s\S]*?useState\(false\)/)
  assert.match(screen, /const sendNetworkOptions = selectedSendAsset\?\.id === 'bitcoin'[\s\S]*?SWAP_NETWORK_OPTIONS\.bitcoin[\s\S]*?selectedSendAsset\?\.id === 'usdt'[\s\S]*?SWAP_NETWORK_OPTIONS\.usdt/)
  assert.match(screen, /type SendNetworkId = SwapNetworkId \| 'ethereum'/)
  assert.match(screen, /setSelectedSendNetwork\([\s\S]*?asset\.id === 'bitcoin'[\s\S]*?\? 'blockchain'[\s\S]*?asset\.id === 'xaut'[\s\S]*?\? 'ethereum'[\s\S]*?: 'ethereum'/)
  assert.match(screen, /setIsSendNetworkSelectorVisible\(asset\.id === 'bitcoin' \|\| asset\.id === 'usdt'\)/)
  assert.match(screen, /isSendNetworkSelectorVisible &&[\s\S]*?sendNetworkOptions != null &&[\s\S]*?selectedSendAsset != null && \([\s\S]*?Rete attuale: \{sendNetworkSelectionLabel\}[\s\S]*?Tocca un’altra rete per cambiarla/)
  assert.match(screen, /sendNetworkOptions\.map\(\(network\) =>[\s\S]*?onPress=\{\(\) => selectSendNetwork\(network\.id\)\}/)
  assert.match(screen, /const selectSendNetwork = \(networkId: SwapNetworkId\): void => \{[\s\S]*?setSelectedSendNetwork\(networkId\)[\s\S]*?setIsSendNetworkSelectorVisible\(false\)/)
  assert.match(screen, /isSelected && \([\s\S]*?styles\.swapNetworkOptionStatus[\s\S]*?✓ Selezionata/)
  assert.match(screen, /const sendRecipientPrompt =[\s\S]*?selectedSendAsset\?\.id === 'usdt' && selectedSendNetwork === 'rgb'[\s\S]*?selectedSendAsset\?\.id === 'bitcoin' && selectedSendNetwork === 'lightning'[\s\S]*?\? 'Inserisci il codice di pagamento'[\s\S]*?: "Inserisci l'indirizzo di destinazione"/)
  assert.match(screen, /canShowSendDetails && selectedSendAsset != null && \([\s\S]*?\{sendRecipientPrompt\}/)
  assert.match(screen, /accessibilityLabel=\{`\$\{sendRecipientAddressLabel\} di destinazione`\}/)
  assert.match(screen, /placeholder=\{sendRecipientAddressLabel\}/)
  assert.match(screen, /onChangeText=\{setSendRecipientAddress\}/)
  assert.match(screen, /value=\{sendRecipientAddress\}/)
  assert.match(screen, /const \[sendAmount, setSendAmount\] = useState\(''\)/)
  assert.match(screen, /const sendAssetUnitLabel = selectedSendAsset\?\.id === 'bitcoin'[\s\S]*?\? 'BTC'[\s\S]*?selectedSendAsset\?\.id === 'real-estate'[\s\S]*?\? 'EUR'[\s\S]*?: selectedSendAsset\?\.name/)
  assert.match(screen, /Inserisci l'importo[\s\S]*?accessibilityLabel=\{`Importo \$\{sendAssetUnitLabel\} da inviare`\}/)
  assert.match(screen, /keyboardType="decimal-pad"[\s\S]*?onChangeText=\{setSendAmount\}[\s\S]*?value=\{sendAmount\}/)
  assert.match(screen, /sendAddressCard: \{[\s\S]*?minHeight: 316,[\s\S]*?marginTop: 30/)
  assert.match(screen, /const sendRecipientAddressLabel = selectedSendNetwork === 'lightning'[\s\S]*?selectedSendNetwork === 'ethereum'[\s\S]*?\? 'Indirizzo Ethereum'[\s\S]*?: 'Indirizzo Ethereum'/)
  assert.match(screen, /const sendTransactionNetworkLabel = selectedSendNetwork === 'lightning'[\s\S]*?\? 'Lightning Network'[\s\S]*?selectedSendNetwork === 'rgb'[\s\S]*?\? 'RGB'[\s\S]*?selectedSendNetwork === 'ethereum'[\s\S]*?\? 'Ethereum'[\s\S]*?summary.network === 'mainnet' \? 'Ethereum' : 'Ethereum Sepolia \(testnet\)'/)
  assert.match(screen, /adjustsFontSizeToFit[\s\S]*?minimumFontScale=\{0\.82\}[\s\S]*?numberOfLines=\{1\}[\s\S]*?La transazione avverrà sulla rete[\s\S]*?\{sendTransactionNetworkLabel\}/)
  assert.match(screen, /accessibilityLabel="Conferma Invia"[\s\S]*?disabled=\{!isSendEnabled\}[\s\S]*?if \(!isSendEnabled\) return[\s\S]*?sendTransaction.send\(\{ recipient: sendRecipientAddress, amount: sendAmount \}\)/)
})

test('the Home receive action opens the real wallet content inside the receive modal', async () => {
  const screen = await readFile(screenPath, 'utf8')

  assert.match(screen, /const \[isReceiveVisible, setIsReceiveVisible\] = useState\(false\)/)
  assert.match(screen, /accessibilityLabel="Apri Ricevi"[\s\S]*?onPress=\{openReceive\}[\s\S]*?source=\{RECEIVE_ICON\}/)
  assert.match(screen, /visible=\{isReceiveVisible\}/)
  assert.match(screen, /onRequestClose=\{closeReceive\}/)
  assert.match(screen, /accessibilityLabel="Chiudi Ricevi"[\s\S]*?onPress=\{closeReceive\}/)
  assert.match(screen, /accessibilityRole="header" style=\{styles\.swapTitle\}>Ricevi<\/Text>/)
  assert.match(screen, /isReceiveVisible && <ReceiveWalletContent onConfigureWallet=\{openWalletSetup\}/)
  assert.doesNotMatch(screen, /TEMPORARY_RECEIVE_|temporaryReceivePaymentInvoice|Copia invoice|Copia indirizzo Ethereum/)
})


test('Android copies referral codes through the local clipboard module', async () => {
  const clipboardModule = await readFile(clipboardModulePath, 'utf8')

  assert.match(clipboardModule, /Name\("RothbitClipboard"\)/)
  assert.match(clipboardModule, /AsyncFunction\("setStringAsync"\)/)
  assert.match(clipboardModule, /Context\.CLIPBOARD_SERVICE/)
  assert.match(clipboardModule, /ClipData\.newPlainText\("Codice di invito", value\)/)
  assert.match(clipboardModule, /clipboard\.setPrimaryClip/)
})



test('all user-facing frontend and Android copy remains in Italian', async () => {
  const [screen, clipboardModule] = await Promise.all([
    readFile(screenPath, 'utf8'),
    readFile(clipboardModulePath, 'utf8')
  ])

  assert.match(screen, /title: 'Scegli la data della videochiamata'[\s\S]*?positiveButton: \{ label: 'Scegli'[\s\S]*?negativeButton: \{ label: 'Annulla'/)
  assert.match(screen, /title: 'Scegli l’ora della videochiamata'[\s\S]*?positiveButton: \{ label: 'Scegli'[\s\S]*?negativeButton: \{ label: 'Annulla'/)
  assert.match(screen, /Richiesta di tokenizzazione immobiliare: tipo di asset = #\$\{tokenizationMarketCode\},[\s\S]*?videochiamata = \$\{callDate\} \$\{callTime\}/)
  assert.match(screen, /accessibilityLabel=\{`Copia codice \$\{code\}`\}/)
  assert.match(clipboardModule, /ClipData\.newPlainText\("Codice di invito", value\)/)

  const spanishCopy = /Rentabilizar|Ejecutar|Siguiente paso|Mercado (?:non|seleccionado)|Mercado:|Seleccioná|Afiliación|Nueva Tokenización|videollamada|Elegí|Elegir|Cancelar|Fecha elegida|\bFECHA\b|Hora elegida|\bHORA\b|\bRELOJ\b|Códigos de referidos|disponibles|INVITACIÓN|COPIAR|COPIADO|Copiar código|Código .* copiado|Solicitud de tokenización|llamada =|Poné|participación del inmueble|fondo común|Cada operación|Retirá|rendimientos acumulados durante el período|Algunas participaciones|restituirse en activos|próximamente|Preguntale/

  assert.doesNotMatch(screen, spanishCopy)
  assert.doesNotMatch(clipboardModule, spanishCopy)
})



test('Android date and time pickers use the Italian application locale', async () => {
  const [screen, mainActivity, androidManifest, localeConfig] = await Promise.all([
    readFile(screenPath, 'utf8'),
    readFile(mainActivityPath, 'utf8'),
    readFile(androidManifestPath, 'utf8'),
    readFile(androidLocaleConfigPath, 'utf8')
  ])

  assert.match(screen, /selectedTokenizationCallDate\?\.toLocaleDateString\([\s\S]*?'it-IT'/)
  assert.match(screen, /selectedTokenizationCallTime\?\.toLocaleTimeString\([\s\S]*?'it-IT'/)
  assert.doesNotMatch(screen, /'es-AR'/)
  assert.match(mainActivity, /LocaleManager::class\.java\)\.applicationLocales =[\s\S]*?LocaleList\.forLanguageTags\("it-IT"\)/)
  assert.match(mainActivity, /AppCompatDelegate\.setApplicationLocales\(LocaleListCompat\.forLanguageTags\("it-IT"\)\)/)
  assert.match(androidManifest, /android:localeConfig="@xml\/locales_config"/)
  assert.match(localeConfig, /<locale android:name="it-IT" \/>/)
})



test('TypeScript includes the frontend sources', async () => {
  const tsconfig = JSON.parse(await readFile(tsconfigPath, 'utf8'))

  assert.ok(tsconfig.include.includes('frontend/**/*.ts'))
  assert.ok(tsconfig.include.includes('frontend/**/*.tsx'))
})



test('Metro-facing TypeScript imports do not use emitted JavaScript suffixes', async () => {
  const sourcePaths = [
    appPath,
    screenPath,
    new URL('frontend/index.ts', root),
    new URL('RothbitWdkProvider.tsx', runtimePath),
    new URL('useRothbitWallet.ts', runtimePath)
  ]

  for (const sourcePath of sourcePaths) {
    const source = await readFile(sourcePath, 'utf8')
    assert.doesNotMatch(
      source,
      /from ['"]\.{1,2}\/[^'"]+\.js['"]/
    )
  }
})
