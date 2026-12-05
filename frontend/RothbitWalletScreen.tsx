import { useNavigationInsets } from './useNavigationInsets'
import { useResponsiveStyles } from './useResponsiveStyles'
import { tokenizationInvitation } from '../runtime/walletInvitation'
import { usePropertyLiquidity } from './usePropertyLiquidity'
import { useLiquidityPortfolio } from '../runtime/useLiquidityPortfolio'
import { withLiquidityPortfolio } from '../runtime/propertyPortfolio'
import { estimateLiquidity, propertyLiquidityState, liquidityEuro, liquidityValue, type LiquidityRequest } from '../runtime/liquidity'
import { LiquidityPosition } from './LiquidityPosition'
import { LiquidityReview } from './LiquidityReview'
import { LiquidityWithdrawAmount } from './LiquidityWithdrawAmount'
import { swapAmountEuro, swapFundEuroPrice, swapEuroText } from './swapEuro'
import { quantityText, formatRatio, ratio } from './walletSummary'
import { swapPercent, swapDeltaColor } from './swapMetrics'
import { useFundSwap } from './useFundSwap'
import { FundSwapDetails } from './FundSwapDetails'
import { sepoliaITA03A } from '../runtime/ethereumDeployments'
import { usePropertyConversion } from './usePropertyConversion'
import { PropertyConversionDetails } from './PropertyConversionDetails'
import { usePropertyPortfolio } from '../runtime/usePropertyPortfolio'
import { useWalletSummary } from '../runtime/useWalletSummary'
import { useSwapSourceBalance } from './useSwapSourceBalance'
import { validateSwapAmount } from './swapAmount'
import { SwapValueText } from './SwapValueText'
import { isValidEthereumAddress } from './ethereumAddress'
import { canSendAsset } from './sendAvailability'
import { sendAvailableBalance } from './sendBalance'
import { useSendTransaction } from './useSendTransaction'
import { SendTransactionResult } from './SendTransactionResult'
import type { FiatAvailability } from '../runtime/fiatOperations'
import { buyAssetId, buyAssetLabel } from './buyAvailability'
import { buyAmountIssue } from './buyQuote'
import { ReceiveWalletContent } from './ReceiveWalletContent'
import { WalletConnectionNotice } from './WalletConnectionNotice'
import { EuroBuyFlow } from './EuroBuyFlow'
import { EuroSellFlow } from './EuroSellFlow'
import { useWalletOnboarding } from './WalletOnboarding'
import { RealEstateHoldings, PropertyHoldingCard, FundHoldingCard } from './RealEstateHoldings'
import { ownedRealEstateTokens, ownedRealEstateTokenKey, type OwnedRealEstateToken } from './realEstate'
import { OwnedRealEstatePicker } from './OwnedRealEstatePicker'
import { MIN_EURO_TRADE_CENTS, parseEuroTradeCents } from './euroTrade'
import { usdToEur, formatEur, estimateSwap } from './currency'
import React, { useEffect, useRef, useState } from 'react'
import {
  AccessibilityInfo,
  Animated,
  Easing,
  findNodeHandle,
  Image,
  ImageBackground,
  Keyboard,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View
} from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { requireOptionalNativeModule } from 'expo-modules-core'
import MaskedView from '@react-native-masked-view/masked-view'
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker'
import type {
  ImageSourcePropType,
  StyleProp,
  TextStyle,
  ViewStyle
} from 'react-native'



const BACKGROUND_IMAGE = require('./images/blueBackground.png')
const CHAT_BACKGROUND_IMAGE = require('./images/blueChat.png')
const BLUE_LIGHT_IMAGE = require('./images/blueLight.png')
const BLUE_DEFI_IMAGE = require('./images/blueDeFi.png')
const SEND_ICON = require('./images/send-ui.png')
const RECEIVE_ICON = require('./images/receive-ui.png')
const SWAP_ICON = require('./images/swap-ui.png')
const SWAP_INVERT_ICON = require('./images/swap.png')
const BUY_ICON = require('./images/buy-ui.png')
const BTC_ICON = require('./images/btc-ui.png')
const BTC_MAINNET_ICON = require('./images/btc.png')
const LIGHTNING_NETWORK_ICON = require('./images/lightning.png')
const USDT_ICON = require('./images/usdt-ui.png')
const USDT_LIQUIDITY_ICON = require('./images/usdt.png')
const ETHEREUM_ICON = require('./images/eth.png')
const RGB_ICON = require('./images/rgb.png')
const XAUT_ICON = require('./images/xaut.png')
const ROTHBIT_ICON = require('./images/rothbit-ui.png')
const BOTTOM_BTC_ICON = require('./images/b-btc-ui.png')
const BOTTOM_BTC_GOLD_ICON = require('./images/b-btc-gold-ui.png')
const BOTTOM_DEFI_ICON = require('./images/b-defi-ui.png')
const BOTTOM_DEFI_GOLD_ICON = require('./images/b-defi-gold-ui.png')
const BOTTOM_AI_ICON = require('./images/b-ai-ui.png')
const BOTTOM_AI_GOLD_ICON = require('./images/b-ai-gold-ui.png')
const BOTTOM_TOKENIZATION_ICON = require('./images/b-tokenization-ui.png')
const BOTTOM_TOKENIZATION_GOLD_ICON = require('./images/b-tokenization-gold-ui.png')
const WALLET_ASSETS = [
  { id: 'bitcoin', name: 'Bitcoin', icon: BTC_ICON },
  { id: 'usdt', name: 'USDT', icon: USDT_ICON },
  { id: 'xaut', name: 'XAUT', icon: XAUT_ICON },
  { id: 'real-estate', name: 'Immobiliare', icon: ROTHBIT_ICON }
] as const
const EURO_TRADE_ASSETS = WALLET_ASSETS.filter((asset) => asset.id !== 'real-estate')
const SWAP_ASSETS = [
  { id: 'bitcoin', name: 'Bitcoin', symbol: 'BTC', icon: BTC_ICON },
  { id: 'usdt', name: 'USDT', symbol: 'USDT', icon: USDT_ICON },
  { id: 'xaut', name: 'XAUT', symbol: 'XAUT', icon: XAUT_ICON },
  {
    id: 'real-estate',
    name: 'Immobiliare',
    symbol: 'EUR',
    icon: ROTHBIT_ICON
  }
] as const
const SWAP_NETWORK_OPTIONS = {
  usdt: [
    { id: 'ethereum', label: 'Ethereum' },
    { id: 'rgb', label: 'RGB' }
  ],
  bitcoin: [
    { id: 'blockchain', label: 'Mainnet' },
    { id: 'lightning', label: 'Lightning Network' }
  ]
} as const
const BITCOIN_NETWORKS = [
  { id: 'bitcoin-mainnet', label: 'Bitcoin Mainnet', icon: BTC_MAINNET_ICON },
  { id: 'lightning-network', label: 'Lightning Network', icon: LIGHTNING_NETWORK_ICON }
] as const
const USDT_NETWORKS = [
  { id: 'ethereum-mainnet', label: 'Ethereum Mainnet', icon: ETHEREUM_ICON },
  { id: 'rgb-protocol', label: 'RGB Protocol', icon: RGB_ICON }
] as const
const XAUT_NETWORKS = [
  { id: 'xaut-ethereum-mainnet', label: 'Ethereum Mainnet', icon: ETHEREUM_ICON }
] as const
const REAL_ESTATE_SECTIONS = [
  { id: 'my-properties', label: 'I miei immobili' },
  { id: 'real-estate-funds', label: 'Fondi Real Estate' },
  { id: 'liquidity-mining', label: 'Liquidity Mining' }
] as const
const BITCOIN_DESCRIPTION =
  'Bitcoin è una moneta digitale creata nel 2009 dallo sviluppatore anonimo Satoshi Nakamoto, con l’obiettivo di creare un sistema monetario indipendente da banche, governi e intermediari finanziari'
const USDT_DESCRIPTION =
  'USDT è una valuta digitale che mantiene sempre il valore di 1 dollaro statunitense. Si usa per conservare, inviare o ricevere dollari in modo semplice e veloce senza usare banche.'
const XAUT_DESCRIPTION =
   'XAUT è una moneta digitale legata all’oro fisico: ogni unità rappresenta un’oncia di oro reale custodito in caveau. In pratica, permette di avere esposizione al prezzo dell’oro senza dover comprare e conservare personalmente lingotti.'
const REAL_ESTATE_DESCRIPTION =
  'Gli immobili tokenizzati sono immobili reali la cui proprietà viene rappresentata digitalmente tramite quote registrate su blockchain.'
const MY_PROPERTIES_DESCRIPTION =
  'immobili reali digitalizzati tramite il servizio di tokenizzazione di Rothbit'
const REAL_ESTATE_FUNDS_DESCRIPTION =
  "i fondi danno esposizione all'intero mercato di una determinata categoria di immobili tokenizzati, in modo da diversificare gli investimenti"
const LIQUIDITY_MINING_DESCRIPTION =
  'Il liquidity mining ti permette di guadagnare con gli immobili tokenizzati: depositi i tuoi token in una "Liquidity Pool" e guadagni sulle commissioni pagate dagli altri utenti.'
const BITCOIN_MAINNET_DESCRIPTION =
  'La rete principale di Bitcoin, sulla quale le transazioni vengono registrate nella blockchain in modo sicuro e definitivo.'
const LIGHTNING_NETWORK_DESCRIPTION =
  'Una rete costruita su Bitcoin che consente di effettuare pagamenti istantanei con commissioni basse.'
const ETHEREUM_MAINNET_DESCRIPTION =
  'Ethereum è una rete blockchain che permette di eseguire contratti e inviare e ricevere asset digitali come USDT.'
const XAUT_ETHEREUM_MAINNET_DESCRIPTION =
  'Ethereum è una rete blockchain che permette di eseguire contratti e inviare e ricevere asset digitali come XAUT.'
const RGB_PROTOCOL_DESCRIPTION =
  'Un protocollo per emettere asset digitali sopra Bitcoin. Rispetto a Ethereum, offre vantaggi in termini di privacy e resistenza alla censura.'

const SECTIONS = ['Home', 'DeFi', 'AI', 'Tokenization'] as const
const SECTION_TRANSITION_DURATION_MS = 140
const MAX_LIQUIDITY_DIGITS = 8
const TOKENIZATION_WHATSAPP_NUMBER = '3714591192'
const TOKENIZATION_AFFILIATION_INFO_TEXT =
  'Tramite il programma di affiliazione Rothbit, se porti qualcuno a tokenizzare il proprio immobile ricevi una ricompensa dal valore di 1.000 euro per persona, con un bonus di 2000 euro ogni 5 persone.'
const REFERRAL_COPY_FEEDBACK_DURATION_MS = 1100
const DEFI_INFO_FIRST_PARAGRAPH_LINES = [
  'Deposita USDT insieme a una quota di un token',
  'immobiliare per facilitare le operazioni tra gli utenti.'
] as const
const DEFI_INFO_SECOND_PARAGRAPH =
  'Ogni transazione genera una commissione e tu ne ricevi una parte in proporzione alla liquidità che hai fornito.'
const DEFI_WITHDRAW_INFO_FIRST_PART_FIRST_LINE =
  'Ritira la liquidità fornita precedentemente'
const DEFI_WITHDRAW_INFO_FIRST_PART_SECOND_LINE =
  'insieme ai rendimenti accumulati.'
const DEFI_WITHDRAW_INFO_FIRST_PART =
  `${DEFI_WITHDRAW_INFO_FIRST_PART_FIRST_LINE} ${DEFI_WITHDRAW_INFO_FIRST_PART_SECOND_LINE}`
const DEFI_WITHDRAW_INFO_TEXT = DEFI_WITHDRAW_INFO_FIRST_PART
const DEFI_MARKET_FILTERS = [
  { id: 'country', label: 'Paese' },
  { id: 'place', label: 'Luogo' },
  { id: 'category', label: 'Tipo' }
] as const
const DEFI_MARKET_COUNTRIES = [
  { id: 'argentina', label: 'Argentina', code: 'ARG', enabled: true },
  { id: 'italy', label: 'Italia', code: 'ITA', enabled: true },
  { id: 'usa', label: 'USA', code: 'USA', enabled: false }
] as const
const DEFI_MARKET_PLACES = [
  { id: 'caba', countryId: 'argentina', label: 'CABA', code: '00' },
  { id: 'buenos-aires', countryId: 'argentina', label: 'Buenos Aires', code: '01' },
  { id: 'cordoba', countryId: 'argentina', label: 'Córdoba', code: '03' },
  { id: 'santa-fe', countryId: 'argentina', label: 'Santa Fe', code: '12' },
  { id: 'piemonte', countryId: 'italy', label: 'Piemonte', code: '01' },
  { id: 'valle-aosta', countryId: 'italy', label: 'Valle d’Aosta', code: '02' },
  { id: 'lombardia', countryId: 'italy', label: 'Lombardia', code: '03' },
  { id: 'trentino-alto-adige', countryId: 'italy', label: 'Trentino', code: '04' },
  { id: 'veneto', countryId: 'italy', label: 'Veneto', code: '05' },
  { id: 'friuli-venezia-giulia', countryId: 'italy', label: 'Friuli-Venezia Giulia', code: '06' },
  { id: 'liguria', countryId: 'italy', label: 'Liguria', code: '07' },
  { id: 'emilia-romagna', countryId: 'italy', label: 'Emilia-Romagna', code: '08' },
  { id: 'toscana', countryId: 'italy', label: 'Toscana', code: '09' },
  { id: 'umbria', countryId: 'italy', label: 'Umbria', code: '10' },
  { id: 'marche', countryId: 'italy', label: 'Marche', code: '11' },
  { id: 'lazio', countryId: 'italy', label: 'Lazio', code: '12' },
  { id: 'abruzzo', countryId: 'italy', label: 'Abruzzo', code: '13' },
  { id: 'molise', countryId: 'italy', label: 'Molise', code: '14' },
  { id: 'campania', countryId: 'italy', label: 'Campania', code: '15' },
  { id: 'puglia', countryId: 'italy', label: 'Puglia', code: '16' },
  { id: 'basilicata', countryId: 'italy', label: 'Basilicata', code: '17' },
  { id: 'calabria', countryId: 'italy', label: 'Calabria', code: '18' },
  { id: 'sicilia', countryId: 'italy', label: 'Sicilia', code: '19' },
  { id: 'sardegna', countryId: 'italy', label: 'Sardegna', code: '20' }
] as const
const DEFI_MARKET_CATEGORIES = [
  { id: 'residential', label: 'Residenziale', code: 'A' },
  { id: 'commercial', label: 'Commerciale', code: 'B' },
  { id: 'agricultural', label: 'Agricolo', code: 'C' }
] as const
const AnimatedPressable = Animated.createAnimatedComponent(Pressable)
const BLACK_OUTLINE_OFFSETS = [
  { x: -0.75, y: -0.75 },
  { x: 0, y: -0.75 },
  { x: 0.75, y: -0.75 },
  { x: -0.75, y: 0 },
  { x: 0.75, y: 0 },
  { x: -0.75, y: 0.75 },
  { x: 0, y: 0.75 },
  { x: 0.75, y: 0.75 }
]
const REFERRAL_TITLE_OUTLINE_OFFSETS = [
  { x: -1.15, y: -1.15 },
  { x: 0, y: -1.15 },
  { x: 1.15, y: -1.15 },
  { x: -1.15, y: 0 },
  { x: 1.15, y: 0 },
  { x: -1.15, y: 1.15 },
  { x: 0, y: 1.15 },
  { x: 1.15, y: 1.15 }
]
type StrictNumericInputModule = {
  installAsync: (reactTag: number) => Promise<boolean>
}

type RothbitClipboardModule = {
  setStringAsync: (value: string) => Promise<boolean>
}

const strictNumericInput = requireOptionalNativeModule<StrictNumericInputModule>(
  'StrictNumericInput'
)
const rothbitClipboard = requireOptionalNativeModule<RothbitClipboardModule>(
  'RothbitClipboard'
)

function installStrictNumericFilter(input: TextInput | null): void {
  const reactTag = input == null ? null : findNodeHandle(input)

  if (reactTag != null) {
    void strictNumericInput?.installAsync(reactTag)
  }
}

function formatLiquidityAmount(value: string): string {
  const digits = value.replace(/[^0-9]/g, '').slice(0, MAX_LIQUIDITY_DIGITS)

  return digits.length < 5 ? digits : digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

function formatLiquidityDisplay(value: string): string {
  return value.replace(/^(\d)\.(\d{3})(?=,|$)/, '$1$2')
}

type AssetNameProps = {
  children: string
  style?: StyleProp<ViewStyle>
  textStyle?: StyleProp<TextStyle>
}

type WalletAsset = (typeof WALLET_ASSETS)[number]
type SwapAsset = (typeof SWAP_ASSETS)[number]
type SwapSelector = 'from' | 'to'
type EuroAction = 'buy' | 'sell'
type SwapNetworkId =
  (typeof SWAP_NETWORK_OPTIONS)[keyof typeof SWAP_NETWORK_OPTIONS][number]['id']
type SendNetworkId = SwapNetworkId | 'ethereum'
type SwapNetworkSelections = Record<SwapSelector, SwapNetworkId | null>
type SwapRealEstateMode = 'funds' | 'single-property'
type SwapRealEstateCategory = (typeof DEFI_MARKET_CATEGORIES)[number]
type SwapMarketFilterId = (typeof DEFI_MARKET_FILTERS)[number]['id']
type SwapMarketCountryId = (typeof DEFI_MARKET_COUNTRIES)[number]['id']
type SwapMarketPlaceId = (typeof DEFI_MARKET_PLACES)[number]['id']
type SwapRealEstateSelection = {
  mode: SwapRealEstateMode | null
  ownedTokenKey?: string
  ownedTokenCode?: string
  propertyAddress: string
  marketFilter: SwapMarketFilterId | null
  marketCountry: SwapMarketCountryId | null
  marketPlace: SwapMarketPlaceId | null
  category: SwapRealEstateCategory | null
  marketCode: string
}
type SwapRealEstateSelections = Record<SwapSelector, SwapRealEstateSelection>
type BitcoinNetwork = (typeof BITCOIN_NETWORKS)[number]
type UsdtNetwork = (typeof USDT_NETWORKS)[number]
type XautNetwork = (typeof XAUT_NETWORKS)[number]
type RealEstateSection = (typeof REAL_ESTATE_SECTIONS)[number]

function emptySwapRealEstateSelection(): SwapRealEstateSelection {
  return {
    mode: null,
    propertyAddress: '',
    marketFilter: null,
    marketCountry: null,
    marketPlace: null,
    category: null,
    marketCode: ''
  }
}

function emptySwapRealEstateSelections(): SwapRealEstateSelections {
  return {
    from: emptySwapRealEstateSelection(),
    to: emptySwapRealEstateSelection()
  }
}

function defaultSwapNetworkForAsset(asset: SwapAsset): SwapNetworkId | null {
  if (asset.id === 'usdt') {
    return 'ethereum'
  }

  if (asset.id === 'bitcoin') {
    return 'blockchain'
  }

  return null
}

function oppositeSwapNetworkForAsset(
  asset: SwapAsset,
  networkId: SwapNetworkId | null
): SwapNetworkId | null {
  if (asset.id === 'usdt') {
    return networkId === 'rgb' ? 'ethereum' : 'rgb'
  }

  if (asset.id === 'bitcoin') {
    return networkId === 'lightning' ? 'blockchain' : 'lightning'
  }

  return null
}

function defaultSwapNetworkSelections(): SwapNetworkSelections {
  return {
    from: defaultSwapNetworkForAsset(SWAP_ASSETS[1]),
    to: defaultSwapNetworkForAsset(SWAP_ASSETS[3])
  }
}

function availableSwapAssetsForCounterpart(otherAsset: SwapAsset): SwapAsset[] {
  if (otherAsset.id === 'real-estate') {
    return SWAP_ASSETS.filter((asset) => asset.id === 'usdt' || asset.id === 'real-estate')
  }

  return SWAP_ASSETS.filter(
    (asset) =>
      asset.id !== otherAsset.id ||
      asset.id === 'usdt' ||
      asset.id === 'bitcoin'
  ).sort((left, right) =>
    Number(right.id === 'real-estate') - Number(left.id === 'real-estate')
  )
}

function oppositeSwapRealEstateMode(mode: SwapRealEstateMode): SwapRealEstateMode {
  return mode === 'funds' ? 'single-property' : 'funds'
}

function SwapSelectorArrow({ expanded }: { expanded: boolean }): React.JSX.Element {
    const styles = useResponsiveStyles(designStyles)

  const rotation = useRef(new Animated.Value(expanded ? 1 : 0)).current

  useEffect(() => {
    const animation = Animated.spring(rotation, {
      toValue: expanded ? 1 : 0,
      damping: 16,
      stiffness: 190,
      mass: 0.7,
      useNativeDriver: true
    })

    animation.start()

    return () => animation.stop()
  }, [expanded, rotation])

  return (
    <View
      accessible={false}
      style={[
        styles.swapSelectorArrowButton,
        expanded && styles.swapSelectorArrowButtonExpanded
      ]}
    >
      <LinearGradient
        colors={['rgba(37, 174, 255, 0.98)', 'rgba(8, 74, 190, 0.98)']}
        end={{ x: 0.82, y: 1 }}
        start={{ x: 0.18, y: 0 }}
        style={styles.swapSelectorArrowGradient}
      >
        <View style={styles.swapSelectorArrowInnerRing} />
        <View style={styles.swapSelectorArrowHighlight} />
        <Animated.View
          style={[
            styles.swapSelectorArrow,
            {
              transform: [{
                rotate: rotation.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0deg', '180deg']
                })
              }]
            }
          ]}
        >
          <View style={styles.swapSelectorArrowShaft} />
          <View style={styles.swapSelectorArrowLeftWing} />
          <View style={styles.swapSelectorArrowRightWing} />
        </Animated.View>
      </LinearGradient>
    </View>
  )
}

function parseSwapAmount(value: string): number | null {
  const normalizedAmount = value.trim().replace(',', '.')

  if (!/^\d+(?:\.\d+)?$/.test(normalizedAmount)) {
    return null
  }

  const amount = Number(normalizedAmount)

  return Number.isFinite(amount) && amount > 0 ? amount : null
}

function calculateSwapEstimate(
  amount: string,
  fromAsset: SwapAsset,
  toAsset: SwapAsset
): string | null {
  return estimateSwap(amount, fromAsset.id, toAsset.id)
}

type AssetBalanceProps = {
  trend: 'positive' | 'neutral' | 'negative'
  value: string
  variation?: string
  notice?: string
}

type GoldBorderProps = {
  backgroundSource?: ImageSourcePropType
  borderColors?: readonly [string, string, ...string[]]
  borderWidth?: number
  children?: React.ReactNode
  style?: StyleProp<ViewStyle>
}

type JustifiedTextLineProps = {
  text: string
  textStyle?: StyleProp<TextStyle>
}

function JustifiedTextLine({
  text,
  textStyle
}: JustifiedTextLineProps): React.JSX.Element {
    const styles = useResponsiveStyles(designStyles)

  return (
    <View style={styles.defiSectionDescriptionLine}>
      {text.split(' ').map((word, index) => (
        <Text
          key={`${word}-${index}`}
          style={[styles.defiSectionDescription, textStyle]}
        >
          {word}
        </Text>
      ))}
    </View>
  )
}

function GoldShine(): React.JSX.Element {
    const styles = useResponsiveStyles(designStyles)

  const shinePosition = useRef(new Animated.Value(0)).current

  useEffect(() => {
    const shineAnimation = Animated.loop(
      Animated.sequence([
        Animated.timing(shinePosition, {
          toValue: 1,
          duration: 2800,
          useNativeDriver: true
        }),
        Animated.delay(5000)
      ])
    )

    shineAnimation.start()

    return () => shineAnimation.stop()
  }, [shinePosition])

  const shineTranslateX = shinePosition.interpolate({
    inputRange: [0, 1],
    outputRange: [-90, 330]
  })

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.walletBalanceShine,
        { transform: [{ translateX: shineTranslateX }, { rotate: '-18deg' }] }
      ]}
    >
      <LinearGradient
        colors={[
          'rgba(255, 255, 255, 0)',
          'rgba(255, 248, 205, 0.98)',
          'rgba(255, 255, 255, 0)'
        ]}
        locations={[0, 0.5, 1]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={styles.walletBalanceShineGradient}
      />
    </Animated.View>
  )
}

function GoldText({ value }: { value: string }): React.JSX.Element {
    const styles = useResponsiveStyles(designStyles)

  return (
    <MaskedView
      maskElement={
        <Text numberOfLines={1} adjustsFontSizeToFit style={styles.walletBalanceText}>
          {value}{' '}
          <Text style={styles.walletBalanceCurrency}>EUR</Text>
        </Text>
      }
    >
      <View style={styles.walletBalanceGradient}>
        <LinearGradient
          colors={[
            '#986515',
            '#d4af37',
            '#f3df8f',
            '#b8860b',
            '#f6d365',
            '#8a5a08'
          ]}
          locations={[0, 0.25, 0.48, 0.66, 0.82, 1]}
          start={{ x: 0, y: 0.7 }}
          end={{ x: 1, y: 0.3 }}
        >
          {/* Serve per dare altezza/larghezza al gradient */}
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.walletBalanceText, { opacity: 0 }]}>
            {value}{' '}
            <Text style={styles.walletBalanceCurrency}>EUR</Text>
          </Text>
        </LinearGradient>

        <GoldShine />
      </View>
    </MaskedView>
  )
}

function GoldExchangeLabel(): React.JSX.Element {
    const styles = useResponsiveStyles(designStyles)

  return (
    <MaskedView
      style={styles.walletExchangeLabelContainer}
      maskElement={
        <Text numberOfLines={1} adjustsFontSizeToFit style={styles.walletExchangeLabel}>Variazione 24h:</Text>
      }
    >
      <LinearGradient
        colors={[
          '#986515',
          '#d4af37',
          '#f3df8f',
          '#b8860b',
          '#f6d365',
          '#8a5a08'
        ]}
        locations={[0, 0.25, 0.48, 0.66, 0.82, 1]}
        start={{ x: 0, y: 0.7 }}
        end={{ x: 1, y: 0.3 }}
      >
        <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.walletExchangeLabel, { opacity: 0 }]}>
          Variazione 24h:
        </Text>
      </LinearGradient>
    </MaskedView>
  )
}

function GoldBorder({
  backgroundSource = BLUE_LIGHT_IMAGE,
  borderColors = [
    '#b47b20',
    '#d4af37',
    '#f3df8f',
    '#c49618',
    '#f6d365',
    '#aa7418'
  ],
  borderWidth = 3,
  children,
  style
}: GoldBorderProps): React.JSX.Element {
    const styles = useResponsiveStyles(designStyles)

  return (
    <View style={[styles.walletOverviewBlock, style]}>
      <ImageBackground
        source={backgroundSource}
        resizeMode="cover"
        style={styles.walletOverviewBackground}
        imageStyle={styles.walletOverviewBackgroundImage}
      >
        {children}
      </ImageBackground>
      <View pointerEvents="none" collapsable={false} style={StyleSheet.absoluteFill}>
        <MaskedView
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          maskElement={
            <View
              style={[
                styles.walletOverviewBorderMask,
                { borderWidth }
              ]}
            />
          }
        >
          <LinearGradient
            colors={borderColors}
            locations={[0, 0.25, 0.48, 0.66, 0.82, 1]}
            start={{ x: 0, y: 0.7 }}
            end={{ x: 1, y: 0.3 }}
            style={StyleSheet.absoluteFill}
          />
        </MaskedView>
      </View>
    </View>
  )
}

function AssetName({
  children,
  style,
  textStyle
}: AssetNameProps): React.JSX.Element {
    const styles = useResponsiveStyles(designStyles)

  return (
    <View style={[styles.assetName, style]}>
      {BLACK_OUTLINE_OFFSETS.map(({ x, y }) => (
        <Text adjustsFontSizeToFit
          key={`${x}-${y}`}
          numberOfLines={1}
          style={[
            styles.assetNameOutline,
            textStyle,
            { transform: [{ translateX: x }, { translateY: y }] }
          ]}
        >
          {children}
        </Text>
      ))}
      <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.assetNameText, textStyle]}>
        {children}
      </Text>
    </View>
  )
}

function AssetBalance({
  trend,
  value,
  variation,
  notice
}: AssetBalanceProps): React.JSX.Element {
    const styles = useResponsiveStyles(designStyles)

  const variationStyle = trend === 'positive'
    ? styles.assetVariationPositive
    : trend === 'negative'
      ? styles.assetVariationNegative
      : styles.assetVariationNeutral

  return (
    <View accessibilityHint={notice} style={styles.assetBalance}>
      {BLACK_OUTLINE_OFFSETS.map(({ x, y }) => (
        <Text numberOfLines={1} adjustsFontSizeToFit
          key={`${x}-${y}`}
          style={[
            styles.assetBalanceOutline,
            { transform: [{ translateX: x }, { translateY: y }] }
          ]}
        >
          {value} <Text style={styles.assetCurrency}>EUR</Text>
        </Text>
      ))}
      <Text numberOfLines={1} adjustsFontSizeToFit style={styles.assetBalanceText}>
        {value} <Text style={styles.assetCurrency}>EUR</Text>
      </Text>
      {(notice || variation) && <Text numberOfLines={1} adjustsFontSizeToFit style={[
        styles.assetVariation, notice ? styles.assetVariationNeutral : variationStyle
      ]}>
        {notice || variation}
      </Text>}
    </View>
  )
}

/** Base del nuovo frontend Rothbit. */
export function RothbitWalletScreen(): React.JSX.Element {
    const styles = useResponsiveStyles(designStyles)
    const navigation = useNavigationInsets()
    const { fontScale } = useWindowDimensions()


  const { openWalletSetup, getInvitationCode } = useWalletOnboarding()
  const [liquidityRevision, setLiquidityRevision] = useState(0)
  const property = usePropertyPortfolio(0, liquidityRevision)
  const liquidityPortfolio = useLiquidityPortfolio(liquidityRevision, property.snapshots)
  const summary = useWalletSummary(withLiquidityPortfolio(property, liquidityPortfolio), 0, liquidityRevision)

  const searchInputRef = useRef<TextInput>(null)
  const sendScrollRef = useRef<ScrollView>(null)
  const swapScrollRef = useRef<ScrollView>(null)
  const sendResultOffset = useRef(0)
  const usdtLiquidityInputRef = useRef<TextInput>(null)
  const rothbitLiquidityInputRef = useRef<TextInput>(null)
  const liquidityFocusTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const executeValidationTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const referralCopyFeedbackTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const buyMenuAnimation = useRef(new Animated.Value(0)).current
  const [isSearchFocused, setIsSearchFocused] = useState(false)
  const [selectedWalletAsset, setSelectedWalletAsset] = useState<WalletAsset | null>(null)
  const [isBuyMenuVisible, setIsBuyMenuVisible] = useState(false)
  const [selectedEuroAction, setSelectedEuroAction] = useState<EuroAction | null>(null)
  const [euroTradeAsset, setEuroTradeAsset] = useState<(typeof EURO_TRADE_ASSETS)[number] | null>(null)
  const [buyAvailability, setBuyAvailability] = useState<FiatAvailability | null>(null)
  const [sellAvailability, setSellAvailability] = useState<FiatAvailability | null>(null)
  const [euroTradeAmount, setEuroTradeAmount] = useState('')
  const euroTradeCents = parseEuroTradeCents(euroTradeAmount)
  const euroTradeAmountIssue = buyAmountIssue(euroTradeCents, buyAvailability?.euro)
  const euroTradeMinimumHint = buyAmountIssue(0, buyAvailability?.euro)
  const isEuroTradeAmountValid = euroTradeCents != null && euroTradeCents >= MIN_EURO_TRADE_CENTS && !euroTradeAmountIssue

  const [ownedPickerMode, setOwnedPickerMode] = useState<SwapRealEstateMode | null>(null)
  const [isSendVisible, setIsSendVisible] = useState(false)
  const [selectedSendAsset, setSelectedSendAsset] = useState<WalletAsset | null>(null)
  const [selectedSendNetwork, setSelectedSendNetwork] =
    useState<SendNetworkId | null>(null)
  const [isSendNetworkSelectorVisible, setIsSendNetworkSelectorVisible] =
    useState(false)
  const [isSendRealEstateSelectorVisible, setIsSendRealEstateSelectorVisible] =
    useState(false)
  const [sendRealEstateSelection, setSendRealEstateSelection] =
    useState<SwapRealEstateSelection>(emptySwapRealEstateSelection)
  const sendPropertyHolding = summary.realEstate.portfolio['my-properties'].find(
    (item) => sendRealEstateSelection.ownedTokenKey === ownedRealEstateTokenKey({ id: item.id, mode: 'single-property' })
  )
  const sendFundHolding = summary.realEstate.portfolio['real-estate-funds'].find(
    (item) => sendRealEstateSelection.ownedTokenKey === ownedRealEstateTokenKey({ id: item.id, mode: 'funds' })
  )
  const [sendRecipientAddress, setSendRecipientAddress] = useState('')
  const [sendAmount, setSendAmount] = useState('')
  const sendNetworkOptions = selectedSendAsset?.id === 'bitcoin'
    ? SWAP_NETWORK_OPTIONS.bitcoin
    : selectedSendAsset?.id === 'usdt'
      ? SWAP_NETWORK_OPTIONS.usdt
      : null
  const sendNetworkSelectionLabel = sendNetworkOptions?.find(
    (network) => network.id === selectedSendNetwork
  )?.label ?? 'Seleziona rete'
  const canShowSendDetails = selectedSendAsset != null &&
    !isSendNetworkSelectorVisible &&
    !isSendRealEstateSelectorVisible &&
    (selectedSendAsset.id !== 'real-estate' || sendRealEstateSelection.ownedTokenKey != null)
  const sendBalance = sendAvailableBalance(selectedSendAsset?.id, selectedSendNetwork, summary,
    sendPropertyHolding ? { euro: sendPropertyHolding.valueEuro, status: summary.realEstate.status } : undefined)
  const sendAmountValidity = validateSwapAmount(sendAmount, sendBalance.maximum, sendBalance.decimals)
  const sendTransaction = useSendTransaction({ asset: selectedSendAsset?.id, network: selectedSendNetwork, visible: isSendVisible,
    property: sendPropertyHolding, propertyAddress: sendRealEstateSelection.ownedTokenKey?.startsWith('single-property:')
      ? sendRealEstateSelection.ownedTokenKey.slice('single-property:'.length) : undefined, propertyReady: summary.realEstate.status === 'ready', recipient: sendRecipientAddress, amount: sendAmount,
    onConfirmed: () => setLiquidityRevision(value => value + 1) })
  const propertySendReady = !['real-estate', 'usdt'].includes(selectedSendAsset?.id ?? '') || (!!sendTransaction.propertyPreview &&
    sendTransaction.propertyPreview.feeBalance >= sendTransaction.propertyPreview.maxFee + (selectedSendAsset?.id === 'usdt' ? sendTransaction.propertyPreview.transfer.amount : 0n))
  const isSendEnabled = propertySendReady && canShowSendDetails && sendAmountValidity.valid && sendTransaction.ready && !sendTransaction.busy && !sendTransaction.record && canSendAsset(selectedSendAsset?.id, selectedSendNetwork, sendRecipientAddress, summary.network)
  useEffect(() => {
    if (!isSendVisible || (!sendTransaction.busy && !sendTransaction.record)) return
    const frame = requestAnimationFrame(() => sendScrollRef.current?.scrollTo({ y: Math.max(0, sendResultOffset.current - 12), animated: true }))
    return () => cancelAnimationFrame(frame)
  }, [isSendVisible, sendTransaction.busy, sendTransaction.record?.hash])
  const sendRecipientPrompt =
    (selectedSendAsset?.id === 'usdt' && selectedSendNetwork === 'rgb') ||
    (selectedSendAsset?.id === 'bitcoin' && selectedSendNetwork === 'lightning')
    ? 'Inserisci il codice di pagamento'
    : "Inserisci l'indirizzo di destinazione"
  const sendRecipientAddressLabel = selectedSendNetwork === 'lightning'
    ? 'Invoice Lightning'
    : selectedSendNetwork === 'rgb'
      ? 'Invoice RGB'
      : selectedSendNetwork === 'ethereum'
        ? 'Indirizzo Ethereum'
        : selectedSendAsset?.id === 'bitcoin'
          ? 'Indirizzo Bitcoin'
          : 'Indirizzo Ethereum'
  const sendAssetUnitLabel = selectedSendAsset?.id === 'bitcoin'
    ? 'BTC'
    : selectedSendAsset?.id === 'real-estate'
      ? 'EUR'
      : selectedSendAsset?.name ?? ''
  const sendTransactionNetworkLabel = selectedSendNetwork === 'lightning'
    ? 'Lightning Network'
    : selectedSendNetwork === 'rgb'
      ? 'RGB'
      : selectedSendNetwork === 'ethereum'
        ? 'Ethereum'
        : selectedSendAsset?.id === 'bitcoin'
          ? summary.network === 'mainnet' ? 'Bitcoin Mainnet' : 'Bitcoin Testnet'
          : summary.network === 'mainnet' ? 'Ethereum' : 'Ethereum Sepolia (testnet)'
  const [isReceiveVisible, setIsReceiveVisible] = useState(false)
  const [isSwapVisible, setIsSwapVisible] = useState(false)
  const [swapFromAsset, setSwapFromAsset] = useState<SwapAsset>(SWAP_ASSETS[1])
  const [swapToAsset, setSwapToAsset] = useState<SwapAsset>(SWAP_ASSETS[3])
  const [swapAmount, setSwapAmount] = useState('')
  const [swapLayout, setSwapLayout] = useState<{ key: string; height: number } | null>(null)
  const [openSwapSelector, setOpenSwapSelector] = useState<SwapSelector | null>(null)
  const [openSwapMarketSelector, setOpenSwapMarketSelector] =
    useState<SwapSelector | null>(null)
  const [openSwapNetworkSelector, setOpenSwapNetworkSelector] =
    useState<SwapSelector | null>(null)
  const [swapNetworkSelections, setSwapNetworkSelections] =
    useState<SwapNetworkSelections>(defaultSwapNetworkSelections)
  const [swapRealEstateSelections, setSwapRealEstateSelections] =
    useState<SwapRealEstateSelections>(emptySwapRealEstateSelections)
  const swapNeedsRealEstateType =
    (swapFromAsset.id === 'real-estate' && swapRealEstateSelections.from.mode == null) ||
    (swapToAsset.id === 'real-estate' && swapRealEstateSelections.to.mode == null)
  const swapPropertyHolding = summary.realEstate.portfolio['my-properties'].find(
    (item) => swapRealEstateSelections.from.ownedTokenKey === ownedRealEstateTokenKey({ id: item.id, mode: 'single-property' })
  )
  const swapFundHolding = summary.realEstate.portfolio['real-estate-funds'].find(
    (item) => swapRealEstateSelections.from.ownedTokenKey === ownedRealEstateTokenKey({ id: item.id, mode: 'funds' })
  )
  const tagConversionRoute = swapFromAsset.id === 'real-estate' && swapToAsset.id === 'real-estate' &&
    swapRealEstateSelections.from.mode === 'funds' && swapRealEstateSelections.to.mode === 'single-property'
  const propertyConversionRoute = tagConversionRoute || (swapFromAsset.id === 'real-estate' && swapToAsset.id === 'real-estate' &&
    swapRealEstateSelections.from.mode === 'single-property' && swapRealEstateSelections.to.mode === 'funds')
  const propertyConversion = usePropertyConversion({ visible: isSwapVisible, route: propertyConversionRoute,
    property: swapPropertyHolding, fund: swapFundHolding, direction: tagConversionRoute ? 'tag-to-property' : 'property-to-tag',
    propertyAddress: swapRealEstateSelections.to.propertyAddress,
    category: tagConversionRoute ? swapRealEstateSelections.from.marketCode : swapRealEstateSelections.to.marketCode, amount: swapAmount,
    propertyReady: summary.realEstate.status === 'ready', onConfirmed: () => setLiquidityRevision(value => value + 1) })
  const usdtPropertyRoute = swapFromAsset.id === 'usdt' && swapNetworkSelections.from === 'ethereum' &&
    swapToAsset.id === 'real-estate' && swapRealEstateSelections.to.mode === 'single-property'
  const propertyUsdtRoute = swapFromAsset.id === 'real-estate' && swapRealEstateSelections.from.mode === 'single-property' &&
    swapToAsset.id === 'usdt' && swapNetworkSelections.to === 'ethereum'
  const fundSwapDirection = propertyUsdtRoute ? 'property-to-usdt' : usdtPropertyRoute ? 'usdt-to-property' : swapFromAsset.id === 'usdt' ? 'usdt-to-tag' : 'tag-to-usdt'
  const fundSwapRoute = usdtPropertyRoute || propertyUsdtRoute || (swapFromAsset.id === 'usdt' && swapNetworkSelections.from === 'ethereum' &&
    swapToAsset.id === 'real-estate' && swapRealEstateSelections.to.mode === 'funds') ||
    (swapFromAsset.id === 'real-estate' && swapRealEstateSelections.from.mode === 'funds' &&
      swapToAsset.id === 'usdt' && swapNetworkSelections.to === 'ethereum')
  const fundSwapCategory = propertyUsdtRoute ? swapPropertyHolding?.code ?? '' : usdtPropertyRoute ? sepoliaITA03A.category : fundSwapDirection === 'usdt-to-tag' ? swapRealEstateSelections.to.marketCode : swapRealEstateSelections.from.marketCode
  const fundSwap = useFundSwap({ direction: fundSwapDirection, amount: swapAmount, category: fundSwapCategory,
    pool: fundSwapDirection === 'tag-to-usdt' ? swapFundHolding?.pool ?? '' : sepoliaITA03A.pool,
    tag: swapFundHolding?.address, property: usdtPropertyRoute ? swapRealEstateSelections.to.propertyAddress : propertyUsdtRoute ? swapPropertyHolding?.address : undefined }, isSwapVisible, fundSwapRoute, () => setLiquidityRevision(value => value + 1))
  const swapOperation = fundSwapRoute ? fundSwap : propertyConversion
  const swapAvailability = swapNeedsRealEstateType ? 'Seleziona un fondo o un singolo immobile' : swapOperation.availability
  const swapLayoutKey = JSON.stringify([swapFromAsset.id, swapToAsset.id, swapNetworkSelections,
    swapRealEstateSelections.from.mode, swapRealEstateSelections.to.mode,
    swapRealEstateSelections.from.ownedTokenKey, swapRealEstateSelections.to.marketCode])
  const swapBalance = useSwapSourceBalance({ asset: swapFromAsset.id, network: swapNetworkSelections.from, visible: isSwapVisible,
    tokenUnits: fundSwapRoute, property: swapPropertyHolding, fund: swapFundHolding, realEstateMode: swapRealEstateSelections.from.mode, propertyReady: summary.realEstate.status === 'ready' })
  const swapAmountValidity = validateSwapAmount(swapAmount, swapBalance.maximum, swapBalance.decimals)
  const swapSelectionsReady = (['from', 'to'] as const).every((side) => {
    const asset = side === 'from' ? swapFromAsset : swapToAsset
    if (asset.id === 'bitcoin' || asset.id === 'usdt') return swapNetworkSelections[side] != null
    if (asset.id !== 'real-estate') return true
    const selection = swapRealEstateSelections[side]
    return selection.mode === 'funds' ? selection.marketCode !== ''
      : selection.mode === 'single-property' && isValidEthereumAddress(selection.propertyAddress)
  })
  const swapRealEstatePairReady = swapFromAsset.id !== 'real-estate' || swapToAsset.id !== 'real-estate' ||
    (swapRealEstateSelections.from.mode != null &&
      swapRealEstateSelections.to.mode === oppositeSwapRealEstateMode(swapRealEstateSelections.from.mode))
  const canSwap = swapAmountValidity.valid && swapSelectionsReady && swapRealEstatePairReady && swapOperation.ready &&
    (!(usdtPropertyRoute || propertyUsdtRoute) || !!summary.usdt.quote?.price) &&
    !swapOperation.preparing && !swapOperation.busy && !swapOperation.record &&
    (fundSwapRoute || !propertyConversion.quote || propertyConversion.quoteExpired || propertyConversion.quote.feeBalance >= propertyConversion.quote.maxFee)
  const swapShowingResult = swapOperation.busy || !!swapOperation.record
  useEffect(() => {
    if (!isSwapVisible || !swapShowingResult) return
    const frame = requestAnimationFrame(() => swapScrollRef.current?.scrollTo({ y: 0, animated: true }))
    return () => cancelAnimationFrame(frame)
  }, [isSwapVisible, swapShowingResult])
  const swapButtonLabel = swapOperation.preparing ? 'Caricamento…' : swapOperation.quoteExpired ? 'Aggiorna preventivo'
    : swapOperation.quote ? 'Conferma scambio' : 'Mostra preventivo'
  const [swapValidationMessage, setSwapValidationMessage] = useState('')
  const isSwapSuccessMessage = swapValidationMessage === 'Swap eseguito con successo!'
  const isSwapInvalidAmountMessage = swapValidationMessage === 'Inserisci un importo valido'
  const isSwapMissingCategoryMessage =
    swapValidationMessage === 'Seleziona Paese, Luogo e Tipo per Immobiliare' ||
    swapValidationMessage === 'Seleziona Fondi o Singolo immobile' ||
    swapValidationMessage === 'Seleziona un token immobiliare posseduto' ||
    swapValidationMessage === "Inserisci l'indirizzo dell'immobile" ||
    swapValidationMessage === 'Inserisci un indirizzo Ethereum valido' ||
    swapValidationMessage === 'Seleziona una rete per USDT o Bitcoin'
  const swapEstimatedTAG = propertyConversion.quote?.netTAG ?? propertyConversion.estimatedTAG
  const swapEstimatedEuro = propertyConversion.quote?.euro ?? propertyConversion.estimatedEuro
  const swapEuroPerUsd = summary.usdt.quote?.price ?? null
  const fundSwapEstimated = fundSwap.quote?.amountOut ?? fundSwap.estimatedAmount
  const swapPropertyPriceEuro = swapFundEuroPrice(fundSwap.propertyUnitUsd?.denominator, fundSwap.propertyUnitUsd?.numerator, swapEuroPerUsd)
  const swapPropertyEuro = fundSwapEstimated != null ? swapAmountEuro(quantityText(fundSwapEstimated, 6), swapPropertyPriceEuro, true) : null
  const swapEstimatedAmount = swapNeedsRealEstateType ? null : usdtPropertyRoute ? swapPropertyEuro ? formatRatio(swapPropertyEuro) : null : fundSwapRoute ? fundSwapEstimated != null ? quantityText(fundSwapEstimated, 6) : null : tagConversionRoute
    ? swapEstimatedEuro != null ? formatRatio(swapEstimatedEuro) : null
    : propertyConversionRoute
    ? swapEstimatedTAG != null ? quantityText(swapEstimatedTAG, 6) : null
    : calculateSwapEstimate(swapAmount, swapFromAsset, swapToAsset)
  const swapResultUnit = usdtPropertyRoute ? 'EUR' : fundSwapRoute ? fundSwapDirection === 'usdt-to-tag' ? fundSwapCategory || 'TAG' : 'USDT' : tagConversionRoute ? 'EUR' : propertyConversionRoute ? swapRealEstateSelections.to.marketCode || 'TAG' : swapToAsset.symbol
  const swapFundSnapshot = liquidityPortfolio.snapshots.find(item => item.category === fundSwapCategory &&
    item.pool.toLowerCase() === (fundSwapDirection === 'tag-to-usdt' ? swapFundHolding?.pool : sepoliaITA03A.pool)?.toLowerCase())
  const swapFundPriceEuro = swapFundEuroPrice(swapFundSnapshot?.tagSupply ?? swapFundHolding?.tokenSupply,
    swapFundSnapshot?.tagValue ?? swapFundHolding?.fundValue, swapEuroPerUsd)
  const swapCryptoPriceEuro = (asset: SwapAsset) => asset.id === 'bitcoin' ? summary.bitcoin.quote?.price ?? null
    : asset.id === 'usdt' ? swapEuroPerUsd : asset.id === 'xaut' ? summary.xaut.quote?.price ?? null : ratio(1n)
  const swapFromEuro = swapAmountEuro(swapAmount,
    fundSwapRoute && fundSwapDirection === 'tag-to-usdt' ? swapFundPriceEuro : swapCryptoPriceEuro(swapFromAsset))
  const swapToEuro = swapNeedsRealEstateType ? ratio(0n) : usdtPropertyRoute ? (swapAmount.trim() ? swapPropertyEuro : ratio(0n)) : swapEstimatedAmount == null ? (swapAmount.trim() ? null : ratio(0n))
    : propertyConversionRoute ? swapEstimatedEuro ?? null
    : swapAmountEuro(swapEstimatedAmount, fundSwapRoute && fundSwapDirection === 'usdt-to-tag'
      ? swapFundPriceEuro : swapCryptoPriceEuro(swapToAsset), true)
  const [selectedBitcoinNetwork, setSelectedBitcoinNetwork] =
    useState<BitcoinNetwork | null>(null)
  const [selectedUsdtNetwork, setSelectedUsdtNetwork] =
    useState<UsdtNetwork | null>(null)
  const [selectedXautNetwork, setSelectedXautNetwork] =
    useState<XautNetwork | null>(null)
  const [selectedRealEstateSection, setSelectedRealEstateSection] =
    useState<RealEstateSection | null>(null)
  const selectedWalletNetwork =
    selectedBitcoinNetwork ?? selectedUsdtNetwork ?? selectedXautNetwork
  const [defiTitleWidth, setDefiTitleWidth] = useState(0)
  const [isDefiInfoVisible, setIsDefiInfoVisible] = useState(false)
  const [isDefiWithdrawInfoVisible, setIsDefiWithdrawInfoVisible] = useState(false)
  const [isDefiMarketInfoVisible, setIsDefiMarketInfoVisible] = useState(false)
  const [defiRealEstateSelection, setDefiRealEstateSelection] =
    useState<SwapRealEstateSelection>(emptySwapRealEstateSelection)
  const [isTokenizationMarketSelectorVisible, setIsTokenizationMarketSelectorVisible] =
    useState(false)
  const [isTokenizationAffiliationInfoVisible, setIsTokenizationAffiliationInfoVisible] =
    useState(false)
  const [isReferralCodesModalVisible, setIsReferralCodesModalVisible] = useState(false)
  const referralAddress = propertyConversion.address
  const visibleReferralCodes = isValidEthereumAddress(referralAddress) ? [referralAddress] : []
  const [copiedReferralCode, setCopiedReferralCode] = useState<string | null>(null)
  const [selectedTokenizationMarketFilter, setSelectedTokenizationMarketFilter] = useState<
    (typeof DEFI_MARKET_FILTERS)[number]['id'] | null
  >(null)
  const [selectedTokenizationMarketCountry, setSelectedTokenizationMarketCountry] = useState<
    (typeof DEFI_MARKET_COUNTRIES)[number]['id'] | null
  >(null)
  const [selectedTokenizationMarketPlace, setSelectedTokenizationMarketPlace] = useState<
    (typeof DEFI_MARKET_PLACES)[number]['id'] | null
  >(null)
  const [selectedTokenizationMarketCategory, setSelectedTokenizationMarketCategory] = useState<
    (typeof DEFI_MARKET_CATEGORIES)[number]['id'] | null
  >(null)
  const [tokenizationMarketCode, setTokenizationMarketCode] = useState('')
  const [selectedTokenizationCallDate, setSelectedTokenizationCallDate] =
    useState<Date | null>(null)
  const [selectedTokenizationCallTime, setSelectedTokenizationCallTime] =
    useState<Date | null>(null)
  const [tokenizationContactError, setTokenizationContactError] = useState('')
  const tokenizationCallDateLabel = selectedTokenizationCallDate?.toLocaleDateString(
    'it-IT',
    { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }
  )
  const tokenizationCallTimeLabel = selectedTokenizationCallTime?.toLocaleTimeString(
    'it-IT',
    { hour: '2-digit', minute: '2-digit', hour12: false }
  )
  const canExecuteTokenization =
    tokenizationMarketCode !== '' &&
    selectedTokenizationCallDate != null &&
    selectedTokenizationCallTime != null
  const canAdvanceTokenizationMarketFilter =
    (selectedTokenizationMarketFilter === 'country' &&
      selectedTokenizationMarketCountry != null) ||
    (selectedTokenizationMarketFilter === 'place' &&
      selectedTokenizationMarketPlace != null)
  const [liquidityAmount, setLiquidityAmount] = useState('')
  const [liquidityInputWidth, setLiquidityInputWidth] = useState(0)
  const liquidityInputStyle = [styles.defiLiquidityInput, liquidityInputWidth > 0 && {
    fontSize: Math.min(styles.defiLiquidityInput.fontSize, Math.max(10,
      (liquidityInputWidth - styles.defiLiquidityInput.paddingHorizontal * 2) /
      (Math.max(liquidityAmount.length, 1) * 0.64 * fontScale)))
  }]
  const [liquiditySource, setLiquiditySource] = useState<'usdt' | 'rothbit'>('usdt')
  const defiRealEstateReference = defiRealEstateSelection.mode === 'single-property'
    ? defiRealEstateSelection.propertyAddress.trim()
    : defiRealEstateSelection.marketCode
  const [liquidityAction, setLiquidityAction] = useState<'add' | 'remove' | null>(null)
  const [withdrawPool, setWithdrawPool] = useState('')
  const [withdrawPercent, setWithdrawPercent] = useState('25')
  const [withdrawChoosing, setWithdrawChoosing] = useState('')
  const liquidityFund = summary.realEstate.portfolio['real-estate-funds'].find(item =>
    defiRealEstateSelection.ownedTokenKey === ownedRealEstateTokenKey({ id: item.id, mode: 'funds' }))
  const fundDepositSnapshot = liquidityPortfolio.snapshots.find(item => item.pool.toLowerCase() === liquidityFund?.pool?.toLowerCase() &&
    item.tag.toLowerCase() === liquidityFund?.address?.toLowerCase() && item.category === liquidityFund?.code)
  const liquidityProperty = defiRealEstateSelection.mode === 'single-property' ? property.snapshots?.find(item =>
    item.address.toLowerCase() === defiRealEstateSelection.propertyAddress.toLowerCase()) : undefined
  const propertyLiquidity = usePropertyLiquidity(liquidityProperty?.address, liquidityProperty?.tag ?? '', liquidityRevision)
  const depositSnapshot = defiRealEstateSelection.mode === 'single-property' ? propertyLiquidity.snapshot : fundDepositSnapshot
  const withdrawSnapshot = liquidityPortfolio.snapshots.find(item => item.shares > 0n && item.pool === withdrawPool) ??
    liquidityPortfolio.snapshots.find(item => item.shares > 0n)
  const liquidityRequest: LiquidityRequest = { ...(liquidityAction !== 'remove' && defiRealEstateSelection.mode === 'single-property'
    ? { mode: 'single-property', property: liquidityProperty?.address } : {}), action: liquidityAction ?? 'add', amount: liquidityAmount, source: liquiditySource,
    percent: withdrawPercent, pool: (liquidityAction === 'remove' ? withdrawSnapshot?.pool : depositSnapshot?.pool) ?? '',
    category: (liquidityAction === 'remove' ? withdrawSnapshot?.category : depositSnapshot?.category) ?? '' }
  const liquidityPrice = summary.usdt.quoteStatus === 'ready' ? summary.usdt.quote?.price : undefined
  let liquidity = { usdt: '', realEstate: '', total: '0,00' }, liquidityError = propertyLiquidity.error ?? ''
  try {
    if (depositSnapshot && liquidityAmount && liquidityPrice) {
      const amounts = estimateLiquidity(depositSnapshot, { ...liquidityRequest, action: 'add' }, liquidityPrice)
      liquidity = { usdt: formatLiquidityDisplay(quantityText(amounts.amountUSDT, 6)),
        realEstate: formatLiquidityDisplay(formatRatio(amounts.propertyAmount && depositSnapshot.deposit
          ? ratio(amounts.propertyAmount * depositSnapshot.deposit.value * liquidityPrice.numerator, depositSnapshot.deposit.supply * 1000000n * liquidityPrice.denominator)
          : liquidityEuro(liquidityValue(depositSnapshot, 0n, amounts.amountTAG), liquidityPrice))),
        total: formatRatio(liquidityEuro(liquidityValue(amounts.propertyAmount ? propertyLiquidityState(depositSnapshot, amounts.propertyAmount).after : depositSnapshot, amounts.amountUSDT, amounts.amountTAG), liquidityPrice)) }
    }
  } catch (cause) { liquidityError = cause instanceof Error ? cause.message : 'Importo non disponibile' }
  const canExecuteLiquidity = !!depositSnapshot && !!liquidityAmount && liquidityPortfolio.ready && !!liquidityPrice && !liquidityError
  let canRemoveLiquidity = false
  try {
    if (withdrawSnapshot && liquidityPortfolio.ready && liquidityPrice) {
      estimateLiquidity(withdrawSnapshot, { ...liquidityRequest, action: 'remove' }, liquidityPrice)
      canRemoveLiquidity = true
    }
  } catch {}
  const canChooseWithdrawal = !!withdrawSnapshot
  const withdrawButton = (
    <Pressable
      accessibilityHint="Scegli la percentuale di liquidità da ritirare"
      accessibilityState={{ disabled: !canChooseWithdrawal }}
      disabled={!canChooseWithdrawal}
      accessibilityLabel="Rimuovi"
      accessibilityRole="button"
      onPress={() => { deactivateLiquidityFields(); setWithdrawPercent('25'); setWithdrawChoosing(withdrawSnapshot ? `${withdrawSnapshot.account}:${withdrawSnapshot.pool}` : '') }}
      style={[
        styles.defiExecuteButton,
        !canChooseWithdrawal && styles.defiExecuteButtonDisabled,
        styles.defiWithdrawExecuteButton
      ]}
    >
      <Image
        resizeMode="cover"
        source={BLUE_LIGHT_IMAGE}
        style={styles.defiExecuteButtonBackground}
      />
      <View
        pointerEvents="none"
        style={styles.defiExecuteButtonInnerGlow}
      />
      <View style={styles.defiExecuteButtonTextContainer}>
        {BLACK_OUTLINE_OFFSETS.map(({ x, y }) => (
          <Text numberOfLines={1} adjustsFontSizeToFit
            accessible={false}
            key={`withdraw-execute-outline-${x}-${y}`}
            style={[
              styles.defiExecuteButtonText,
              styles.defiExecuteButtonTextOutline,
              { transform: [{ translateX: x }, { translateY: y }] }
            ]}
          >
            Rimuovi
          </Text>
        ))}
        <Text numberOfLines={1} adjustsFontSizeToFit style={styles.defiExecuteButtonText}>Rimuovi</Text>
      </View>
    </Pressable>
  )
  const [isExecuteValidationMessageVisible, setIsExecuteValidationMessageVisible] = useState(false)
  const liquidityTotal = liquidity.total
  const [activeLiquidityField, setActiveLiquidityField] = useState<
    'usdt' | 'rothbit' | null
  >(null)
  const [selectedSection, setSelectedSection] = useState(0)
  const [isSectionTransitioning, setIsSectionTransitioning] = useState(false)
  const selectedSectionRef = useRef(0)
  const isMountedRef = useRef(true)
  const isSectionTransitioningRef = useRef(false)
  const sectionTransitionIdRef = useRef(0)
  const reduceMotionEnabledRef = useRef(false)
  const defiSectionOpacity = useRef(new Animated.Value(0)).current
  const aiSectionOpacity = useRef(new Animated.Value(0)).current
  const settingsSectionOpacity = useRef(new Animated.Value(0)).current
  const defiInfoBubbleProgress = useRef(new Animated.Value(0)).current
  const defiWithdrawInfoBubbleProgress = useRef(new Animated.Value(0)).current
  const defiMarketInfoBubbleProgress = useRef(new Animated.Value(0)).current
  const tokenizationAffiliationInfoBubbleProgress = useRef(new Animated.Value(0)).current
  const swapInvertRotation = useRef(new Animated.Value(0)).current

  useEffect(() => () => swapInvertRotation.stopAnimation(), [swapInvertRotation])

  const dismissSearch = (): void => {
    searchInputRef.current?.blur()
    Keyboard.dismiss()
  }

  const closeWalletAssetModal = (): void => {
    setSelectedBitcoinNetwork(null)
    setSelectedUsdtNetwork(null)
    setSelectedXautNetwork(null)
    setSelectedRealEstateSection(null)
    setSelectedWalletAsset(null)
  }

  const openSend = (): void => {
    setSelectedSendAsset(null)
    setSelectedSendNetwork(null)
    setIsSendNetworkSelectorVisible(false)
    setIsSendRealEstateSelectorVisible(false)
    setSendRealEstateSelection(emptySwapRealEstateSelection())
    setSendRecipientAddress('')
    setSendAmount('')
    setIsSendVisible(true)
  }

  const openBuyMenu = (): void => {
    buyMenuAnimation.stopAnimation()
    buyMenuAnimation.setValue(0)
    setIsBuyMenuVisible(true)
    requestAnimationFrame(() => {
      Animated.spring(buyMenuAnimation, {
        toValue: 1,
        damping: 18,
        stiffness: 170,
        mass: 0.8,
        useNativeDriver: true
      }).start()
    })
  }

  const closeBuyMenu = (): void => {
    buyMenuAnimation.stopAnimation()
    Animated.timing(buyMenuAnimation, {
      toValue: 0,
      duration: 180,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true
    }).start(({ finished }) => {
      if (finished) {
        setIsBuyMenuVisible(false)
      }
    })
  }

  const openEuroActionScreen = (action: EuroAction): void => {
    buyMenuAnimation.stopAnimation()
    Animated.timing(buyMenuAnimation, {
      toValue: 0,
      duration: 180,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true
    }).start(({ finished }) => {
      if (finished) {
        setIsBuyMenuVisible(false)
        setEuroTradeAsset(null)
        setEuroTradeAmount('')
        setSelectedEuroAction(action)
      }
    })
  }

  const closeEuroActionScreen = (): void => {
    Keyboard.dismiss()
    setSelectedEuroAction(null)
  }

  const closeSend = (): void => {
    if (sendTransaction.busy) return
    Keyboard.dismiss()
    setSelectedSendAsset(null)
    setSelectedSendNetwork(null)
    setIsSendNetworkSelectorVisible(false)
    setIsSendRealEstateSelectorVisible(false)
    setSendRealEstateSelection(emptySwapRealEstateSelection())
    setSendRecipientAddress('')
    setSendAmount('')
    setIsSendVisible(false)
  }

  const selectSendAsset = (asset: WalletAsset): void => {
    setSelectedSendAsset(asset)
    setSelectedSendNetwork(
      asset.id === 'bitcoin'
        ? 'blockchain'
        : asset.id === 'xaut'
          ? 'ethereum'
          : 'ethereum'
    )
    setIsSendNetworkSelectorVisible(asset.id === 'bitcoin' || asset.id === 'usdt')
    setIsSendRealEstateSelectorVisible(asset.id === 'real-estate')
    setSendRealEstateSelection(emptySwapRealEstateSelection())
    setSendRecipientAddress('')
    setSendAmount('')
  }

  const selectSendNetwork = (networkId: SwapNetworkId): void => {
    setSelectedSendNetwork(networkId)
    setIsSendNetworkSelectorVisible(false)
    setSendRecipientAddress('')
    setSendAmount('')
  }

  const updateSwapRealEstateSelection = (
    selector: SwapSelector,
    updates: Partial<SwapRealEstateSelection>
  ): void => {
    setSwapRealEstateSelections((currentSelections) => ({
      ...currentSelections,
      [selector]: {
        ...currentSelections[selector],
        ...updates,
        ...(selector === 'to' ? { ownedTokenKey: undefined, ownedTokenCode: undefined } : {})
      }
    }))
  }

  const ownedTokenSelection = (token: OwnedRealEstateToken): SwapRealEstateSelection => ({
    ...emptySwapRealEstateSelection(),
    mode: token.mode,
    ownedTokenKey: ownedRealEstateTokenKey(token),
    ownedTokenCode: token.code,
    propertyAddress: token.propertyAddress,
    marketCode: token.mode === 'funds' ? token.code : ''
  })

  const renderOwnedRealEstatePicker = (target: 'send' | 'swap' | 'liquidity'): React.JSX.Element => {
    const selection = target === 'send' ? sendRealEstateSelection
      : target === 'swap' ? swapRealEstateSelections.from : defiRealEstateSelection
    const close = () => {
      setOwnedPickerMode(null)
      if (target === 'send') setIsSendRealEstateSelectorVisible(false)
      else if (target === 'swap') setOpenSwapMarketSelector(null)
      else setIsDefiMarketInfoVisible(false)
    }
    return <OwnedRealEstatePicker
      visible={target === 'send' ? isSendVisible && isSendRealEstateSelectorVisible
        : target === 'swap' ? isSwapVisible && openSwapMarketSelector === 'from'
          : isDefiMarketInfoVisible}
      portfolio={target === 'liquidity' ? { ...summary.realEstate.portfolio,
        'my-properties': summary.realEstate.portfolio['my-properties'].filter(item => property.snapshots?.some(owned =>
          owned.address.toLowerCase() === item.address.toLowerCase() && liquidityPortfolio.snapshots.some(pool => pool.category === owned.tag))),
        'real-estate-funds': summary.realEstate.portfolio['real-estate-funds'].filter(item =>
        liquidityPortfolio.snapshots.some(pool => pool.pool.toLowerCase() === item.pool?.toLowerCase() && pool.tag.toLowerCase() === item.address?.toLowerCase() && pool.category === item.code)) } : summary.realEstate.portfolio}
      selectedKey={selection.ownedTokenKey}
      mode={ownedPickerMode}
      onBack={() => setOwnedPickerMode(null)}
      copyAddress={async (address) => rothbitClipboard?.setStringAsync(address)}
      modeSelection={(
        <View
          accessibilityLabel="Tipo Immobiliare posseduto"
          style={[styles.swapMarketMenu, styles.swapRealEstateModeMenu]}
        >
          <Text style={styles.swapRealEstateModeEyebrow}>IMMOBILIARE</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.swapRealEstateModeTitle}>
            {target === 'send' ? 'Cosa vuoi inviare?' : target === 'swap' ? 'Cosa vuoi vendere?' : 'Cosa vuoi aggiungere?'}
          </Text>
          <View style={styles.swapRealEstateModeOptions}>
            <Pressable
              accessibilityHint="Mostra i fondi che possiedi"
              accessibilityLabel="Fondi"
              accessibilityRole="button"
              onPress={() => setOwnedPickerMode('funds')}
              style={({ pressed }) => [
                styles.swapRealEstateModeCard,
                pressed && styles.swapRealEstateModeCardPressed
              ]}
            >
              <LinearGradient
                colors={['#0C80DB', '#07509B', '#062E68']}
                style={styles.swapRealEstateModeCardGradient}
              >
                <View style={styles.swapRealEstateModeIconHalo}>
                  <Image
                    fadeDuration={0}
                    resizeMethod="resize"
                    source={ROTHBIT_ICON}
                    style={styles.swapRealEstateFundsIcon}
                  />
                </View>
                <Text numberOfLines={1} adjustsFontSizeToFit style={styles.swapRealEstateModeButtonText}>Fondi</Text>
                <Text style={styles.swapRealEstateModeCaption}>Mercato diversificato</Text>
                <Text accessible={false} style={styles.swapRealEstateModeCardArrow}>›</Text>
              </LinearGradient>
            </Pressable>
            <Pressable
              accessibilityHint="Mostra i singoli immobili che possiedi"
              accessibilityLabel="Singolo immobile"
              accessibilityRole="button"
              onPress={() => setOwnedPickerMode('single-property')}
              style={({ pressed }) => [
                styles.swapRealEstateModeCard,
                pressed && styles.swapRealEstateModeCardPressed
              ]}
            >
              <LinearGradient
                colors={['#155DB4', '#0A3B83', '#061F55']}
                style={styles.swapRealEstateModeCardGradient}
              >
                <View style={styles.swapRealEstateModeIconHalo}>
                  <View style={styles.swapRealEstateHouseIcon}>
                    <View style={styles.swapRealEstateHouseRoof} />
                    <View style={styles.swapRealEstateHouseBody}>
                      <View style={styles.swapRealEstateHouseDoor} />
                    </View>
                  </View>
                </View>
                <Text numberOfLines={1} adjustsFontSizeToFit style={styles.swapRealEstateModeButtonText}>Singolo</Text>
                <Text style={styles.swapRealEstateModeCaption}>Il tuo immobile</Text>
                <Text accessible={false} style={styles.swapRealEstateModeCardArrow}>›</Text>
              </LinearGradient>
            </Pressable>
          </View>
        </View>
      )}
      onClose={close}
      onSelect={(token) => {
        const next = ownedTokenSelection(token)
        if (target === 'send') setSendRealEstateSelection(next)
        else if (target === 'swap') {
          updateSwapRealEstateSelection('from', next)
          const mode = oppositeSwapRealEstateMode(token.mode)
          if (swapToAsset.id === 'real-estate' && swapRealEstateSelections.to.mode !== mode) {
            updateSwapRealEstateSelection('to', { ...emptySwapRealEstateSelection(), mode,
              marketFilter: mode === 'funds' ? 'country' : null })
          }
          setSwapAmount('')
          setSwapValidationMessage('')
        } else setDefiRealEstateSelection(next)
        close()
      }}
    />
  }

  const swapRealEstateSelectionLabel = (selector: SwapSelector): string => {
    const selection = swapRealEstateSelections[selector]

    if (selection.ownedTokenCode != null) return `${selection.mode === 'funds' ? 'Fondo' : 'Immobile'}: ${selection.ownedTokenCode}`

    if (selection.mode === 'funds') {
      return `Fondi: ${selection.marketCode ? '#' + selection.marketCode : 'seleziona mercato'}`
    }

    if (selection.mode === 'single-property') {
      return 'Singolo immobile'
    }

    return 'Fondi o Singolo immobile'
  }

  const swapNetworkSelectionLabel = (selector: SwapSelector): string => {
    const networkId = swapNetworkSelections[selector]

    if (networkId == null) {
      return 'Seleziona rete'
    }

    const networkOptions = [
      ...SWAP_NETWORK_OPTIONS.usdt,
      ...SWAP_NETWORK_OPTIONS.bitcoin
    ]

    return networkOptions.find((network) => network.id === networkId)?.label ??
      'Seleziona rete'
  }

  const openReceive = (): void => {
    setIsReceiveVisible(true)
  }

  const closeReceive = (): void => {
    setIsReceiveVisible(false)
  }

  const resetSwap = (): void => {
    setSwapFromAsset(SWAP_ASSETS[1])
    setSwapToAsset(SWAP_ASSETS[3])
    setSwapAmount('')
    setOpenSwapSelector(null)
    setOpenSwapMarketSelector(null)
    setOpenSwapNetworkSelector(null)
    setSwapNetworkSelections(defaultSwapNetworkSelections())
    setSwapRealEstateSelections(emptySwapRealEstateSelections())
    setSwapValidationMessage('')
  }

  const openSwap = (): void => {
    resetSwap()
    setIsSwapVisible(true)
  }

  const closeSwap = (): void => {
    Keyboard.dismiss()
    setIsSwapVisible(false)
    resetSwap()
  }

  const selectSwapAsset = (selector: SwapSelector, asset: SwapAsset): void => {
    const otherSelector: SwapSelector = selector === 'from' ? 'to' : 'from'
    const otherAsset = selector === 'from' ? swapToAsset : swapFromAsset
    const currentAsset = selector === 'from' ? swapFromAsset : swapToAsset
    const supportsSameAssetSwap = asset.id === 'usdt' || asset.id === 'bitcoin'
    const mustMoveOtherSideToUsdtEthereum = asset.id === 'real-estate' && otherAsset.id !== 'real-estate' &&
      (otherAsset.id !== 'usdt' || swapNetworkSelections[otherSelector] !== 'ethereum')

    if (
      (otherAsset.id === 'real-estate' &&
        asset.id !== 'real-estate' && asset.id !== 'usdt') ||
      asset.id === otherAsset.id &&
      asset.id !== 'real-estate' &&
      !supportsSameAssetSwap
    ) {
      return
    }

    if (selector === 'from') {
      setSwapFromAsset(asset)
      if (mustMoveOtherSideToUsdtEthereum) {
        setSwapToAsset(SWAP_ASSETS[1])
      }
    } else {
      setSwapToAsset(asset)
      if (mustMoveOtherSideToUsdtEthereum) {
        setSwapFromAsset(SWAP_ASSETS[1])
      }
    }

    setSwapNetworkSelections((currentSelections) => {
      const selectedNetwork = asset.id === 'usdt' && otherAsset.id === 'real-estate' ? 'ethereum'
        : asset.id === otherAsset.id && supportsSameAssetSwap
        ? oppositeSwapNetworkForAsset(asset, currentSelections[otherSelector])
        : currentAsset.id === asset.id
        ? currentSelections[selector] ?? defaultSwapNetworkForAsset(asset)
        : defaultSwapNetworkForAsset(asset)

      const nextSelections: SwapNetworkSelections = {
        ...currentSelections,
        [selector]: selectedNetwork
      }

      if (mustMoveOtherSideToUsdtEthereum) {
        nextSelections[otherSelector] = 'ethereum'
      }

      return nextSelections
    })

    if (currentAsset.id === 'real-estate' && asset.id !== 'real-estate') {
      updateSwapRealEstateSelection(selector, emptySwapRealEstateSelection())
    }

    if (asset.id === 'real-estate') {
      const otherMode = otherAsset.id === 'real-estate' ? swapRealEstateSelections[otherSelector].mode : null
      const mode = otherMode == null ? null : oppositeSwapRealEstateMode(otherMode)
      updateSwapRealEstateSelection(selector, { ...emptySwapRealEstateSelection(), mode,
        marketFilter: mode === 'funds' ? 'country' : null })
      if (mustMoveOtherSideToUsdtEthereum) {
        updateSwapRealEstateSelection(otherSelector, emptySwapRealEstateSelection())
      }
      if (selector === 'from') setOwnedPickerMode(mode)
      setOpenSwapNetworkSelector(null)
      setOpenSwapMarketSelector(selector)
      if (selector === 'from') setOpenSwapSelector(null)
      setSwapAmount('')
      setSwapValidationMessage('')
      return
    }

    if (asset.id === 'usdt' || asset.id === 'bitcoin') {
      setOpenSwapMarketSelector(null)
      setOpenSwapNetworkSelector(selector)
      setSwapAmount('')
      setSwapValidationMessage('')
      return
    }

    setOpenSwapSelector(null)
    setOpenSwapMarketSelector(null)
    setOpenSwapNetworkSelector(null)
    setSwapAmount('')
    setSwapValidationMessage('')
  }

  const selectSwapNetwork = (
    selector: SwapSelector,
    networkId: SwapNetworkId
  ): void => {
    const otherSelector: SwapSelector = selector === 'from' ? 'to' : 'from'
    const selectedAsset = selector === 'from' ? swapFromAsset : swapToAsset
    const otherAsset = selector === 'from' ? swapToAsset : swapFromAsset

    if (
      selectedAsset.id === 'usdt' &&
      otherAsset.id === 'real-estate' &&
      networkId !== 'ethereum'
    ) {
      return
    }

    setSwapNetworkSelections((currentSelections) => {
      const nextSelections: SwapNetworkSelections = {
        ...currentSelections,
        [selector]: networkId
      }

      if (
        selectedAsset.id === otherAsset.id &&
        (selectedAsset.id === 'usdt' || selectedAsset.id === 'bitcoin')
      ) {
        nextSelections[otherSelector] = oppositeSwapNetworkForAsset(
          selectedAsset,
          networkId
        )
      }

      return nextSelections
    })
    setOpenSwapSelector(null)
    setOpenSwapMarketSelector(null)
    setOpenSwapNetworkSelector(null)
    setSwapAmount('')
    setSwapValidationMessage('')
  }

  const selectSwapRealEstateCategory = (
    selector: SwapSelector,
    category: SwapRealEstateCategory
  ): void => {
    const selection = swapRealEstateSelections[selector]
    const placeCode = DEFI_MARKET_PLACES.find(
      (place) => place.id === selection.marketPlace
    )?.code
    const countryCode = DEFI_MARKET_COUNTRIES.find(
      (country) => country.id === selection.marketCountry
    )?.code

    updateSwapRealEstateSelection(selector, {
      category,
      marketCode: countryCode != null && placeCode != null
        ? `${countryCode}${placeCode}${category.code}`
        : ''
    })
    setOpenSwapSelector(null)
    setOpenSwapMarketSelector(null)
    setSwapAmount('')
    setSwapValidationMessage('')
  }

  const selectSwapRealEstateMode = (
    selector: SwapSelector,
    mode: SwapRealEstateMode
  ): void => {
    updateSwapRealEstateSelection(selector, {
      ...emptySwapRealEstateSelection(),
      mode,
      marketFilter: mode === 'funds' ? 'country' : null
    })
    const otherSelector = selector === 'from' ? 'to' : 'from'
    const otherAsset = selector === 'from' ? swapToAsset : swapFromAsset
    const opposite = oppositeSwapRealEstateMode(mode)
    if (otherAsset.id === 'real-estate' && swapRealEstateSelections[otherSelector].mode !== opposite) {
      updateSwapRealEstateSelection(otherSelector, { ...emptySwapRealEstateSelection(), mode: opposite,
        marketFilter: opposite === 'funds' ? 'country' : null })
    }
    setSwapAmount('')
    setSwapValidationMessage('')
  }

  const invertSwapAssets = (): void => {
    swapInvertRotation.stopAnimation()
    swapInvertRotation.setValue(0)
    if (!reduceMotionEnabledRef.current) {
      Animated.timing(swapInvertRotation, {
        toValue: 1,
        duration: 450,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true
      }).start()
    }
    setSwapFromAsset(swapToAsset)
    setSwapToAsset(swapFromAsset)
    setSwapRealEstateSelections((currentSelections) => ({
      from: swapToAsset.id === 'real-estate' && currentSelections.to.ownedTokenKey == null
        ? { ...emptySwapRealEstateSelection(), mode: currentSelections.to.mode,
            marketFilter: currentSelections.to.mode === 'funds' ? 'country' : null } : currentSelections.to,
      to: currentSelections.from
    }))
    setSwapNetworkSelections((currentSelections) => ({
      from: currentSelections.to,
      to: currentSelections.from
    }))
    setSwapAmount('')
    setOpenSwapSelector(null)
    setOpenSwapMarketSelector(swapToAsset.id === 'real-estate' && swapRealEstateSelections.to.ownedTokenKey == null ? 'from' : null)
    setOpenSwapNetworkSelector(null)
    setSwapValidationMessage('')
    Keyboard.dismiss()
  }

  const handleSwapPress = (): void => {
    if (!canSwap) return
    if (fundSwapRoute) { void fundSwap.execute(); return }
    if (!propertyConversion.quote || propertyConversion.quoteExpired) {
      propertyConversion.updateQuote()
      return
    }
    void propertyConversion.submit()
  }

  const deactivateLiquidityFields = (): void => {
    if (liquidityFocusTimeoutRef.current != null) {
      clearTimeout(liquidityFocusTimeoutRef.current)
      liquidityFocusTimeoutRef.current = null
    }

    setActiveLiquidityField(null)
    usdtLiquidityInputRef.current?.blur()
    rothbitLiquidityInputRef.current?.blur()
    Keyboard.dismiss()
  }

  const activateLiquidityField = (
    field: 'usdt' | 'rothbit',
    inputRef: React.RefObject<TextInput | null>
  ): void => {
    if (liquidityFocusTimeoutRef.current != null) {
      clearTimeout(liquidityFocusTimeoutRef.current)
    }

    setActiveLiquidityField(field)
    liquidityFocusTimeoutRef.current = setTimeout(() => {
      inputRef.current?.focus()
      liquidityFocusTimeoutRef.current = null
    }, 50)
  }

  const toggleDefiMarketInfo = (): void => {
    Keyboard.dismiss()
    setIsDefiInfoVisible(false)
    setIsDefiWithdrawInfoVisible(false)
    setOwnedPickerMode(null)
    setIsDefiMarketInfoVisible((isVisible) => !isVisible)
  }

  const toggleTokenizationMarketSelector = (): void => {
    setIsTokenizationMarketSelectorVisible((isVisible) => {
      if (!isVisible) {
        setSelectedTokenizationMarketFilter('country')
      }

      return !isVisible
    })
  }

  const closeReferralCodesModal = (): void => {
    if (referralCopyFeedbackTimeoutRef.current != null) {
      clearTimeout(referralCopyFeedbackTimeoutRef.current)
      referralCopyFeedbackTimeoutRef.current = null
    }

    setCopiedReferralCode(null)
    setIsReferralCodesModalVisible(false)
  }

  const openReferralCodesModal = (): void => {
    setCopiedReferralCode(null)
    setIsReferralCodesModalVisible(true)
  }

  const copyReferralCode = async (code: string): Promise<void> => {
    const didCopy = await rothbitClipboard?.setStringAsync(code)

    if (didCopy !== true) {
      return
    }

    setCopiedReferralCode(code)
    if (referralCopyFeedbackTimeoutRef.current != null) {
      clearTimeout(referralCopyFeedbackTimeoutRef.current)
    }
    referralCopyFeedbackTimeoutRef.current = setTimeout(() => {
      setCopiedReferralCode(null)
      setIsReferralCodesModalVisible(false)
      referralCopyFeedbackTimeoutRef.current = null
    }, REFERRAL_COPY_FEEDBACK_DURATION_MS)
  }



  const openTokenizationCallDatePicker = (): void => {
    const datePickerValue = selectedTokenizationCallDate ?? new Date()
    const firstDayOfDisplayedMonth = new Date(
      datePickerValue.getFullYear(),
      datePickerValue.getMonth(),
      1
    ).getDay() as 0 | 1 | 2 | 3 | 4 | 5 | 6

    DateTimePickerAndroid.open({
      value: datePickerValue,
      mode: 'date',
      firstDayOfWeek: firstDayOfDisplayedMonth,
      title: 'Scegli la data della videochiamata',
      positiveButton: { label: 'Scegli', textColor: '#B9D9FF' },
      negativeButton: { label: 'Annulla', textColor: '#B9D9FF' },
      onValueChange: (_event, date) => setSelectedTokenizationCallDate(date)
    })
  }

  const openTokenizationCallTimePicker = (): void => {
    DateTimePickerAndroid.open({
      value: selectedTokenizationCallTime ?? new Date(),
      mode: 'time',
      is24Hour: true,
      title: 'Scegli l’ora della videochiamata',
      positiveButton: { label: 'Scegli', textColor: '#B9D9FF' },
      negativeButton: { label: 'Annulla', textColor: '#B9D9FF' },
      onValueChange: (_event, date) => setSelectedTokenizationCallTime(date)
    })
  }

  const handleConfirmTokenizationPress = (): void => {
    if (
      tokenizationMarketCode === '' ||
      selectedTokenizationCallDate == null ||
      selectedTokenizationCallTime == null
    ) {
      return
    }

    const padWithZero = (value: number): string => String(value).padStart(2, '0')
    const callDate = [
      padWithZero(selectedTokenizationCallDate.getDate()),
      padWithZero(selectedTokenizationCallDate.getMonth() + 1),
      selectedTokenizationCallDate.getFullYear()
    ].join('/')
    const callTime = [
      padWithZero(selectedTokenizationCallTime.getHours()),
      padWithZero(selectedTokenizationCallTime.getMinutes())
    ].join(':')
    let invitation: string
    try { invitation = tokenizationInvitation(getInvitationCode()) }
    catch {
      setTokenizationContactError('Impossibile leggere il codice di invito salvato. Riprova.')
      return
    }
    setTokenizationContactError('')
    const message =
      `Richiesta di tokenizzazione immobiliare: tipo di asset = #${tokenizationMarketCode}, ` +
      `videochiamata = ${callDate} ${callTime}` + invitation
    const whatsappUrl =
      `https://wa.me/${TOKENIZATION_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`

    void Linking.openURL(whatsappUrl).catch(() => setTokenizationContactError('Impossibile aprire WhatsApp. Riprova.'))
  }

  const handleExecuteLiquidityPress = (): void => {
    if (canExecuteLiquidity) {
      deactivateLiquidityFields()
      setLiquidityAction('add')
      return
    }

    if (executeValidationTimeoutRef.current != null) {
      clearTimeout(executeValidationTimeoutRef.current)
    }

    setIsExecuteValidationMessageVisible(true)
    executeValidationTimeoutRef.current = setTimeout(() => {
      setIsExecuteValidationMessageVisible(false)
      executeValidationTimeoutRef.current = null
    }, 2200)
  }

  useEffect(() => {
    installStrictNumericFilter(usdtLiquidityInputRef.current)
    installStrictNumericFilter(rothbitLiquidityInputRef.current)
  }, [])

  useEffect(() => {
    if (Platform.OS !== 'android') {
      return
    }

    const updateReduceMotion = (isEnabled: boolean): void => {
      reduceMotionEnabledRef.current = isEnabled

      if (isEnabled && isSectionTransitioningRef.current) {
        sectionTransitionIdRef.current += 1
        defiSectionOpacity.stopAnimation()
        aiSectionOpacity.stopAnimation()
        settingsSectionOpacity.stopAnimation()
        defiSectionOpacity.setValue(selectedSectionRef.current === 1 ? 1 : 0)
        aiSectionOpacity.setValue(selectedSectionRef.current === 2 ? 1 : 0)
        settingsSectionOpacity.setValue(selectedSectionRef.current === 3 ? 1 : 0)
        isSectionTransitioningRef.current = false

        if (isMountedRef.current) {
          setIsSectionTransitioning(false)
        }
      }
    }

    AccessibilityInfo.isReduceMotionEnabled()
      .then(updateReduceMotion)
      .catch(() => undefined)

    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      updateReduceMotion
    )

    return () => subscription.remove()
  }, [defiSectionOpacity, aiSectionOpacity, settingsSectionOpacity])

  useEffect(() => {
    if (reduceMotionEnabledRef.current) {
      defiInfoBubbleProgress.setValue(isDefiInfoVisible ? 1 : 0)
      return
    }

    const animation = Animated.timing(defiInfoBubbleProgress, {
      toValue: isDefiInfoVisible ? 1 : 0,
      duration: isDefiInfoVisible ? 180 : 140,
      easing: isDefiInfoVisible
        ? Easing.out(Easing.cubic)
        : Easing.in(Easing.quad),
      useNativeDriver: true
    })

    animation.start()

    return () => animation.stop()
  }, [defiInfoBubbleProgress, isDefiInfoVisible])

  useEffect(() => {
    if (reduceMotionEnabledRef.current) {
      defiWithdrawInfoBubbleProgress.setValue(isDefiWithdrawInfoVisible ? 1 : 0)
      return
    }

    const animation = Animated.timing(defiWithdrawInfoBubbleProgress, {
      toValue: isDefiWithdrawInfoVisible ? 1 : 0,
      duration: isDefiWithdrawInfoVisible ? 180 : 140,
      easing: isDefiWithdrawInfoVisible
        ? Easing.out(Easing.cubic)
        : Easing.in(Easing.quad),
      useNativeDriver: true
    })

    animation.start()

    return () => animation.stop()
  }, [defiWithdrawInfoBubbleProgress, isDefiWithdrawInfoVisible])

  useEffect(() => {
    if (reduceMotionEnabledRef.current) {
      defiMarketInfoBubbleProgress.setValue(isDefiMarketInfoVisible ? 1 : 0)
      return
    }

    const animation = Animated.timing(defiMarketInfoBubbleProgress, {
      toValue: isDefiMarketInfoVisible ? 1 : 0,
      duration: isDefiMarketInfoVisible ? 180 : 140,
      easing: isDefiMarketInfoVisible
        ? Easing.out(Easing.cubic)
        : Easing.in(Easing.quad),
      useNativeDriver: true
    })

    animation.start()

    return () => animation.stop()
  }, [defiMarketInfoBubbleProgress, isDefiMarketInfoVisible])

  useEffect(() => {
    if (reduceMotionEnabledRef.current) {
      tokenizationAffiliationInfoBubbleProgress.setValue(
        isTokenizationAffiliationInfoVisible ? 1 : 0
      )
      return
    }

    const animation = Animated.timing(tokenizationAffiliationInfoBubbleProgress, {
      toValue: isTokenizationAffiliationInfoVisible ? 1 : 0,
      duration: isTokenizationAffiliationInfoVisible ? 180 : 140,
      easing: isTokenizationAffiliationInfoVisible
        ? Easing.out(Easing.cubic)
        : Easing.in(Easing.quad),
      useNativeDriver: true
    })

    animation.start()

    return () => animation.stop()
  }, [
    isTokenizationAffiliationInfoVisible,
    tokenizationAffiliationInfoBubbleProgress
  ])

  useEffect(() => {
    if (!isTokenizationMarketSelectorVisible) {
      setSelectedTokenizationMarketFilter(null)
      setSelectedTokenizationMarketCountry(null)
      setSelectedTokenizationMarketPlace(null)
      setSelectedTokenizationMarketCategory(null)
    }
  }, [isTokenizationMarketSelectorVisible])

  useEffect(() => {
    isMountedRef.current = true

    return () => {
      isMountedRef.current = false
      sectionTransitionIdRef.current += 1
      defiSectionOpacity.stopAnimation()
      aiSectionOpacity.stopAnimation()
      settingsSectionOpacity.stopAnimation()
      if (executeValidationTimeoutRef.current != null) {
        clearTimeout(executeValidationTimeoutRef.current)
      }
      if (referralCopyFeedbackTimeoutRef.current != null) {
        clearTimeout(referralCopyFeedbackTimeoutRef.current)
      }


    }
  }, [defiSectionOpacity, aiSectionOpacity, settingsSectionOpacity])

  const selectSection = (nextSection: number): void => {
    setIsDefiInfoVisible(false)
    setIsDefiWithdrawInfoVisible(false)
    setIsDefiMarketInfoVisible(false)
    setIsTokenizationMarketSelectorVisible(false)
    setIsTokenizationAffiliationInfoVisible(false)
    closeReferralCodesModal()
    deactivateLiquidityFields()
    const currentSection = selectedSectionRef.current

    if (nextSection === currentSection || isSectionTransitioningRef.current) {
      return
    }

    setDefiRealEstateSelection(emptySwapRealEstateSelection())
    setLiquidityAmount('')
    setIsExecuteValidationMessageVisible(false)
    setSelectedTokenizationMarketFilter(null)
    setSelectedTokenizationMarketCountry(null)
    setSelectedTokenizationMarketPlace(null)
    setSelectedTokenizationMarketCategory(null)
    setTokenizationMarketCode('')
    setSelectedTokenizationCallDate(null)
    setSelectedTokenizationCallTime(null)
    if (executeValidationTimeoutRef.current != null) {
      clearTimeout(executeValidationTimeoutRef.current)
      executeValidationTimeoutRef.current = null
    }
    dismissSearch()
    selectedSectionRef.current = nextSection
    setSelectedSection(nextSection)

    if (reduceMotionEnabledRef.current) {
      defiSectionOpacity.setValue(nextSection === 1 ? 1 : 0)
      aiSectionOpacity.setValue(nextSection === 2 ? 1 : 0)
      settingsSectionOpacity.setValue(nextSection === 3 ? 1 : 0)
      return
    }

    isSectionTransitioningRef.current = true
    setIsSectionTransitioning(true)
    const transitionId = sectionTransitionIdRef.current + 1
    sectionTransitionIdRef.current = transitionId

    const overlayOpacities = [
      defiSectionOpacity,
      aiSectionOpacity,
      settingsSectionOpacity
    ]
    const currentOpacity = currentSection === 0
      ? undefined
      : overlayOpacities[currentSection - 1]
    const nextOpacity = nextSection === 0
      ? undefined
      : overlayOpacities[nextSection - 1]
    const animatedOpacity = nextOpacity ?? currentOpacity

    if (animatedOpacity == null) {
      isSectionTransitioningRef.current = false
      setIsSectionTransitioning(false)
      return
    }

    if (nextOpacity != null) {
      nextOpacity.setValue(0)
    }

    Animated.timing(animatedOpacity, {
      toValue: nextOpacity == null ? 0 : 1,
      duration: SECTION_TRANSITION_DURATION_MS,
      easing: Easing.inOut(Easing.ease),
      useNativeDriver: true
    }).start(() => {
      if (transitionId !== sectionTransitionIdRef.current) {
        return
      }

      overlayOpacities.forEach((opacity, index) => {
        opacity.setValue(nextSection === index + 1 ? 1 : 0)
      })
      isSectionTransitioningRef.current = false

      if (isMountedRef.current) {
        setIsSectionTransitioning(false)
      }
    })
  }

  const renderSwapNetworkSelector = (
    selector: SwapSelector
  ): React.JSX.Element | null => {
    if (openSwapNetworkSelector !== selector) {
      return null
    }

    const asset = selector === 'from' ? swapFromAsset : swapToAsset
    const otherAsset = selector === 'from' ? swapToAsset : swapFromAsset
    const networkOptions = asset.id === 'usdt'
      ? otherAsset.id === 'real-estate'
        ? SWAP_NETWORK_OPTIONS.usdt.filter((network) => network.id === 'ethereum')
        : SWAP_NETWORK_OPTIONS.usdt
      : asset.id === 'bitcoin'
        ? SWAP_NETWORK_OPTIONS.bitcoin
        : null

    if (networkOptions == null) {
      return null
    }

    return (
      <View
        accessibilityLabel={`Rete ${asset.name} ${selector === 'from' ? 'da' : 'a'}`}
        style={styles.swapNetworkMenu}
      >
        <Text numberOfLines={1} adjustsFontSizeToFit style={styles.swapNetworkMenuTitle}>
          Rete attuale: {swapNetworkSelectionLabel(selector)}
        </Text>
        <Text style={styles.swapNetworkMenuHint}>
          Tocca un’altra rete per cambiarla
        </Text>
        <View style={styles.swapNetworkOptions}>
          {networkOptions.map((network) => {
            const isSelected = swapNetworkSelections[selector] === network.id

            return (
              <Pressable
                accessibilityLabel={isSelected
                  ? `${network.label}, rete attualmente selezionata per ${asset.name}`
                  : `Usa ${network.label} per ${asset.name}`}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                key={network.id}
                onPress={() => selectSwapNetwork(selector, network.id)}
                style={({ pressed }) => [
                  styles.swapNetworkOption,
                  isSelected && styles.swapNetworkOptionSelected,
                  pressed && styles.swapNetworkOptionPressed
                ]}
              >
                <Text style={styles.swapNetworkOptionText}>{network.label}</Text>
                {isSelected && (
                  <Text style={styles.swapNetworkOptionStatus}>✓ Selezionata</Text>
                )}
              </Pressable>
            )
          })}
        </View>
      </View>
    )
  }

  const renderSwapRealEstateMarketSelector = (
    selector: SwapSelector
  ): React.JSX.Element | null => {
    if (openSwapMarketSelector !== selector) {
      return null
    }

    const selection = swapRealEstateSelections[selector]
    const canAdvanceMarketFilter =
      (selection.marketFilter === 'country' && selection.marketCountry != null) ||
      (selection.marketFilter === 'place' && selection.marketPlace != null)

    if (selection.mode == null) {
      return (
        <View
          accessibilityLabel={`Tipo Immobiliare ${selector === 'from' ? 'da' : 'a'}`}
          style={[styles.swapMarketMenu, styles.swapRealEstateModeMenu]}
        >
          <Text style={styles.swapRealEstateModeEyebrow}>IMMOBILIARE</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.swapRealEstateModeTitle}>
            {selector === 'from' ? 'Cosa vuoi vendere?' : 'Come vuoi investire?'}
          </Text>
          <View style={styles.swapRealEstateModeOptions}>
            <Pressable
              accessibilityHint="Apre la selezione di Paese, Luogo e Tipo"
              accessibilityLabel="Fondi"
              accessibilityRole="button"
              onPress={() => selectSwapRealEstateMode(selector, 'funds')}
              style={({ pressed }) => [
                styles.swapRealEstateModeCard,
                pressed && styles.swapRealEstateModeCardPressed
              ]}
            >
              <LinearGradient
                colors={['#0C80DB', '#07509B', '#062E68']}
                style={styles.swapRealEstateModeCardGradient}
              >
                <View style={styles.swapRealEstateModeIconHalo}>
                  <Image
                    fadeDuration={0}
                    resizeMethod="resize"
                    source={ROTHBIT_ICON}
                    style={styles.swapRealEstateFundsIcon}
                  />
                </View>
                <Text numberOfLines={1} adjustsFontSizeToFit style={styles.swapRealEstateModeButtonText}>Fondi</Text>
                <Text style={styles.swapRealEstateModeCaption}>Mercato diversificato</Text>
                <Text accessible={false} style={styles.swapRealEstateModeCardArrow}>›</Text>
              </LinearGradient>
            </Pressable>
            <Pressable
              accessibilityHint="Apre il campo per l'indirizzo dell'immobile"
              accessibilityLabel="Singolo immobile"
              accessibilityRole="button"
              onPress={() => selectSwapRealEstateMode(selector, 'single-property')}
              style={({ pressed }) => [
                styles.swapRealEstateModeCard,
                pressed && styles.swapRealEstateModeCardPressed
              ]}
            >
              <LinearGradient
                colors={['#155DB4', '#0A3B83', '#061F55']}
                style={styles.swapRealEstateModeCardGradient}
              >
                <View style={styles.swapRealEstateModeIconHalo}>
                  <View style={styles.swapRealEstateHouseIcon}>
                    <View style={styles.swapRealEstateHouseRoof} />
                    <View style={styles.swapRealEstateHouseBody}>
                      <View style={styles.swapRealEstateHouseDoor} />
                    </View>
                  </View>
                </View>
                <Text numberOfLines={1} adjustsFontSizeToFit style={styles.swapRealEstateModeButtonText}>Singolo</Text>
                <Text style={styles.swapRealEstateModeCaption}>Il tuo immobile</Text>
                <Text accessible={false} style={styles.swapRealEstateModeCardArrow}>›</Text>
              </LinearGradient>
            </Pressable>
          </View>
        </View>
      )
    }

    if (selection.mode === 'single-property') {
      const isAddressInvalid = !isValidEthereumAddress(selection.propertyAddress)

      return (
        <View
          accessibilityLabel={`Indirizzo singolo immobile ${selector === 'from' ? 'da' : 'a'}`}
          style={[styles.swapMarketMenu, styles.swapPropertyAddressMenu]}
        >
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.swapPropertyAddressTitle}>
            Inserisci l’indirizzo dell’immobile
          </Text>
          <TextInput
            accessibilityLabel="Indirizzo dell'immobile"
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={(value) => {
              updateSwapRealEstateSelection(selector, { propertyAddress: value })
              setSwapValidationMessage('')
            }}
            onSubmitEditing={Keyboard.dismiss}
            placeholder="Indirizzo Ethereum dell'immobile"
            placeholderTextColor="rgba(221, 247, 255, 0.45)"
            returnKeyType="done"
            style={styles.swapPropertyAddressInput}
            value={selection.propertyAddress}
          />
          <Pressable
            accessibilityLabel="Conferma indirizzo immobile"
            accessibilityRole="button"
            accessibilityState={{ disabled: isAddressInvalid }}
            disabled={isAddressInvalid}
            onPress={() => {
              if (isAddressInvalid) return
              updateSwapRealEstateSelection(selector, { propertyAddress: selection.propertyAddress.trim() })
              Keyboard.dismiss()
              setOpenSwapSelector(null)
              setOpenSwapMarketSelector(null)
            }}
            style={[
              styles.swapPropertyAddressConfirmButton,
              isAddressInvalid && styles.swapPropertyAddressConfirmButtonDisabled
            ]}
          >
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.swapPropertyAddressConfirmButtonText}>Conferma</Text>
          </Pressable>
        </View>
      )
    }

    return (
      <View
        accessibilityLabel={`Selezione mercato Immobiliare ${selector === 'from' ? 'da' : 'a'}`}
        style={styles.swapMarketMenu}
      >
        <View style={styles.defiMarketFilterList}>
          {DEFI_MARKET_FILTERS.map((filter) => {
            const isSelected = selection.marketFilter === filter.id

            return (
              <View
                accessibilityLabel={filter.label}
                accessibilityState={{ selected: isSelected }}
                key={`swap-${selector}-${filter.id}`}
                style={[
                  styles.defiMarketFilterButton,
                  isSelected && [styles.defiMarketFilterButtonSelected, styles.swapMarketSelectionStable]
                ]}
              >
                {isSelected && (
                  <Image fadeDuration={0} source={BLUE_LIGHT_IMAGE} style={styles.defiMarketSelectedBackground} />
                )}
                <Text numberOfLines={1} adjustsFontSizeToFit style={[
                  styles.defiMarketFilterButtonText,
                  isSelected && styles.defiMarketFilterButtonTextSelected
                ]}>
                  {filter.label}
                </Text>
              </View>
            )
          })}
        </View>

        {selection.marketFilter === 'country' && (
          <View style={styles.defiMarketCountryList}>
            {DEFI_MARKET_COUNTRIES.map((country) => {
              const isSelected = selection.marketCountry === country.id

              return (
                <Pressable
                  accessibilityLabel={country.label}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !country.enabled, selected: isSelected }}
                  disabled={!country.enabled}
                  key={`swap-${selector}-${country.id}`}
                  onPress={() => {
                    updateSwapRealEstateSelection(selector, {
                      marketCountry: country.id,
                      marketPlace: null,
                      category: null,
                      marketCode: ''
                    })
                  }}
                  style={[
                    styles.defiMarketCountryButton,
                    !country.enabled && styles.defiMarketCountryButtonDisabled,
                    isSelected && [styles.defiMarketCountryButtonSelected, styles.swapMarketSelectionStable]
                  ]}
                >
                  {isSelected && (
                    <Image fadeDuration={0} source={BLUE_LIGHT_IMAGE} style={styles.defiMarketSelectedBackground} />
                  )}
                  <Text numberOfLines={1} adjustsFontSizeToFit style={[
                    styles.defiMarketCountryButtonText,
                    !country.enabled && styles.defiMarketCountryButtonTextDisabled,
                    isSelected && styles.defiMarketCountryButtonTextSelected
                  ]}>
                    {country.label}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        )}

        {selection.marketFilter === 'place' && (
          <ScrollView
            contentContainerStyle={[
              styles.defiMarketPlaceListContent,
              selection.marketCountry !== 'italy' &&
                styles.defiMarketPlaceListContentCentered
            ]}
            decelerationRate={0.9}
            overScrollMode="never"
            style={styles.defiMarketPlaceList}
          >
            {DEFI_MARKET_PLACES.filter(
              (place) => place.countryId === selection.marketCountry
            ).map((place) => {
              const isSelected = selection.marketPlace === place.id

              return (
                <Pressable
                  accessibilityLabel={place.label}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  key={`swap-${selector}-${place.id}`}
                  onPress={() => updateSwapRealEstateSelection(
                    selector,
                    { marketPlace: place.id }
                  )}
                  style={[
                    styles.defiMarketCountryButton,
                    styles.defiMarketPlaceButton,
                    isSelected && [styles.defiMarketCountryButtonSelected, styles.swapMarketSelectionStable]
                  ]}
                >
                  {isSelected && (
                    <Image fadeDuration={0} source={BLUE_LIGHT_IMAGE} style={styles.defiMarketSelectedBackground} />
                  )}
                  <Text numberOfLines={1} adjustsFontSizeToFit style={[
                    styles.defiMarketCountryButtonText,
                    styles.defiMarketPlaceButtonText,
                    isSelected && styles.defiMarketCountryButtonTextSelected
                  ]}>
                    {place.label}
                  </Text>
                </Pressable>
              )
            })}
          </ScrollView>
        )}

        {selection.marketFilter === 'category' && (
          <View style={styles.defiMarketCategoryList}>
            {DEFI_MARKET_CATEGORIES.map((category) => {
              const isSelected = selection.category?.id === category.id

              return (
                <Pressable
                  accessibilityLabel={category.label}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  key={`swap-${selector}-${category.id}`}
                  onPress={() => selectSwapRealEstateCategory(selector, category)}
                  style={[
                    styles.defiMarketCountryButton,
                    styles.defiMarketCategoryButton,
                    isSelected && [styles.defiMarketCountryButtonSelected, styles.swapMarketSelectionStable]
                  ]}
                >
                  {isSelected && (
                    <Image fadeDuration={0} source={BLUE_LIGHT_IMAGE} style={styles.defiMarketSelectedBackground} />
                  )}
                  <Text numberOfLines={1} adjustsFontSizeToFit style={[
                    styles.defiMarketCountryButtonText,
                    styles.defiMarketCategoryButtonText,
                    isSelected && styles.defiMarketCountryButtonTextSelected
                  ]}>
                    {category.label}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        )}

        <Pressable
          accessibilityLabel="Passaggio successivo"
          accessibilityRole="button"
          accessibilityState={{ disabled: !canAdvanceMarketFilter }}
          disabled={!canAdvanceMarketFilter}
          onPress={() => {
            const currentIndex = DEFI_MARKET_FILTERS.findIndex(
              (filter) => filter.id === selection.marketFilter
            )
            const nextFilter = DEFI_MARKET_FILTERS[Math.min(
              currentIndex + 1,
              DEFI_MARKET_FILTERS.length - 1
            )]?.id ?? 'country'

            updateSwapRealEstateSelection(selector, {
              marketFilter: nextFilter
            })
          }}
          style={[
            styles.defiMarketNextButton,
            !canAdvanceMarketFilter && styles.defiMarketNextButtonDisabled
          ]}
        >
          <View style={styles.defiMarketNextArrow}>
            <View style={styles.defiMarketNextArrowShaft} />
            <View style={styles.defiMarketNextArrowUpperWing} />
            <View style={styles.defiMarketNextArrowLowerWing} />
          </View>
        </Pressable>
      </View>
    )
  }


  const euroTradeAssetPicker = (
    <View style={styles.euroTradeCard}>
      <Text numberOfLines={1} adjustsFontSizeToFit accessibilityRole="header" style={styles.euroTradeHeading}>
        {selectedEuroAction === 'buy' ? 'Cosa vuoi comprare?' : 'Cosa vuoi vendere?'}
      </Text>
      {EURO_TRADE_ASSETS.map((asset) => (
        <Pressable
          key={asset.id}
          accessibilityRole="radio"
          accessibilityState={{ checked: euroTradeAsset?.id === asset.id }}
          accessibilityLabel={`Seleziona ${asset.name}`}
          disabled={(!(selectedEuroAction === 'buy' && asset.id === 'usdt') && (selectedEuroAction === 'buy' ? buyAvailability : sellAvailability) != null && !(selectedEuroAction === 'buy' ? buyAvailability : sellAvailability)?.assets[buyAssetId(asset.id) as 'btc' | 'usdt' | 'xaut'])}
          onPress={() => setEuroTradeAsset(asset)}
          style={({ pressed }) => [
            styles.euroTradeAsset,
            euroTradeAsset?.id === asset.id && styles.euroTradeAssetSelected,
            pressed && { opacity: 0.8 }
          ]}
        >
          <Image
            source={asset.id === 'bitcoin' ? BTC_MAINNET_ICON : asset.icon}
            style={[
              styles.euroTradeAssetIcon,
              asset.id === 'bitcoin' && styles.euroTradeBitcoinIcon
            ]}
          />
          <Text numberOfLines={1} adjustsFontSizeToFit style={[
            styles.euroTradeAssetName,
            asset.id === 'bitcoin' && styles.euroTradeBitcoinName
          ]}>{asset.name}{!(selectedEuroAction === 'buy' && asset.id === 'usdt') && buyAssetLabel(asset.id, selectedEuroAction === 'buy' ? buyAvailability : sellAvailability) ? ' · ' + buyAssetLabel(asset.id, selectedEuroAction === 'buy' ? buyAvailability : sellAvailability) : ''}</Text>
          <View style={styles.euroTradeRadio}>
            {euroTradeAsset?.id === asset.id && <View style={styles.euroTradeRadioSelected} />}
          </View>
        </Pressable>
      ))}
    </View>
  )


  return (
    <ImageBackground
      source={BACKGROUND_IMAGE}
      resizeMode="cover"
      style={styles.screen}
    >
      <View style={{ flex: 1, marginLeft: navigation.left, marginRight: navigation.right, marginBottom: navigation.bottom }}>
      {renderOwnedRealEstatePicker('liquidity')}
      <LiquidityWithdrawAmount visible={!!withdrawChoosing && withdrawChoosing === `${withdrawSnapshot?.account}:${withdrawSnapshot?.pool}`}
        snapshot={withdrawSnapshot} percent={withdrawPercent} onPercent={setWithdrawPercent} price={liquidityPrice} ready={liquidityPortfolio.ready}
        onClose={() => setWithdrawChoosing('')} onContinue={() => {
          if (canRemoveLiquidity) { setWithdrawChoosing(''); setLiquidityAction('remove') }
        }} />
      <LiquidityReview request={liquidityRequest} visible={liquidityAction != null} onClose={() => setLiquidityAction(null)}
        onConfirmed={() => setLiquidityRevision(value => value + 1)} />
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={styles.walletAssetIconPreloader}
      >
        {/* Warm the same decoded sizes used by the swap selectors and menus. */}
        {[
          styles.swapAssetIcon,
          styles.swapAssetMenuIcon,
          styles.swapRealEstateFundsIcon
        ].map((iconStyle, index) => (
          <Image
            key={`swap-real-estate-preload-${index}`}
            fadeDuration={0}
            resizeMethod="resize"
            source={ROTHBIT_ICON}
            style={[iconStyle, { position: 'absolute' }]}
          />
        ))}
        <Image
          fadeDuration={0}
          source={BTC_MAINNET_ICON}
          style={styles.walletAssetPreloadImage}
        />
        <Image
          fadeDuration={0}
          source={LIGHTNING_NETWORK_ICON}
          style={styles.walletAssetPreloadImage}
        />
        {[
          styles.walletAssetModalUsdtCardIconImage,
          styles.walletAssetNetworkDetailIconEthereum
        ].map((iconStyle, index) => (
          <Image
            key={`ethereum-preload-${index}`}
            fadeDuration={0}
            resizeMethod="resize"
            source={ETHEREUM_ICON}
            style={[iconStyle, { position: 'absolute' }]}
          />
        ))}
        <Image
          fadeDuration={0}
          source={RGB_ICON}
          style={styles.walletAssetPreloadImage}
        />
        <Image
          fadeDuration={0}
          source={SWAP_INVERT_ICON}
          style={styles.walletAssetPreloadImage}
        />
      </View>
      <View
        accessibilityElementsHidden={selectedSection !== 0}
        importantForAccessibility={selectedSection === 0 ? 'auto' : 'no-hide-descendants'}
        pointerEvents={selectedSection === 0 ? 'auto' : 'none'}
        style={styles.homeSection}
      >
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.homeCanvas}>
          <Pressable
            accessibilityLabel="Chiudi ricerca"
            onPress={dismissSearch}
            style={styles.dismissArea}
          />

          <Pressable accessibilityLabel="Profilo" accessibilityRole="button" onPress={openWalletSetup} hitSlop={10} style={styles.profileButton}>
          <ImageBackground
            source={BLUE_LIGHT_IMAGE}
            resizeMode="cover"
            style={{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }}
            imageStyle={styles.topControlBackgroundImage}
          >
            <View style={styles.profileHead} />
            <View style={styles.profileShoulders} />
          </ImageBackground>
          </Pressable>

      <ImageBackground
        accessibilityLabel="Azione uno"
        source={BLUE_LIGHT_IMAGE}
        resizeMode="cover"
        imageStyle={styles.topControlBackgroundImage}
        style={[
          styles.actionCircle,
          styles.firstActionCircle
        ]}
      />
      <ImageBackground
        accessibilityLabel="Azione due"
        source={BLUE_LIGHT_IMAGE}
        resizeMode="cover"
        imageStyle={styles.topControlBackgroundImage}
        style={[
          styles.actionCircle,
          styles.secondActionCircle
        ]}
      />

      <View accessible accessibilityLabel={`Saldo wallet ${summary.total.euroText} EUR. Variazione 24h: ${summary.total.variation}. ${summary.total.notice}`}
        style={styles.walletBalance}>
        <GoldText value={summary.total.euroText} />
        <View style={styles.walletExchangeRow}>
          <GoldExchangeLabel />
          <Text numberOfLines={1} adjustsFontSizeToFit style={[
            styles.walletExchangeValue,
            summary.total.trend === 'negative' && styles.assetVariationNegative,
            summary.total.trend === 'neutral' && styles.assetVariationNeutral
          ]}>
            {summary.total.variation}
          </Text>
        </View>
        {summary.total.notice !== '' && <Text numberOfLines={1} adjustsFontSizeToFit style={styles.walletPartialBalance}>
          {summary.total.notice}
        </Text>}
      </View>

      <View style={styles.lowerActions}>
        <View style={[styles.lowerAction, styles.firstLowerAction]}>
          <Pressable
            accessibilityLabel="Apri Invia"
            accessibilityRole="button"
            onPress={openSend}
          >
            <ImageBackground
              source={BLUE_LIGHT_IMAGE}
              resizeMode="cover"
              style={styles.lowerActionCircle}
              imageStyle={styles.lowerActionCircleBackground}
            >
              <Image source={SEND_ICON} style={styles.sendPlaneIcon} />
            </ImageBackground>
          </Pressable>
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.lowerActionLabel}>Invia</Text>
        </View>
        <View style={styles.lowerAction}>
          <Pressable
            accessibilityLabel="Apri Ricevi"
            accessibilityRole="button"
            onPress={openReceive}
          >
            <ImageBackground
              source={BLUE_LIGHT_IMAGE}
              resizeMode="cover"
              style={styles.lowerActionCircle}
              imageStyle={styles.lowerActionCircleBackground}
            >
              <Image source={RECEIVE_ICON} style={styles.receiveIcon} />
            </ImageBackground>
          </Pressable>
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.lowerActionLabel}>Ricevi</Text>
        </View>
        <View style={styles.lowerAction}>
          <Pressable
            accessibilityLabel="Apri Compra"
            accessibilityRole="button"
            onPress={openBuyMenu}
          >
            <ImageBackground
              source={BLUE_LIGHT_IMAGE}
              resizeMode="cover"
              style={styles.lowerActionCircle}
              imageStyle={styles.lowerActionCircleBackground}
            >
              <Image source={BUY_ICON} style={styles.buyIcon} />
            </ImageBackground>
          </Pressable>
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.lowerActionLabel}>Compra</Text>
        </View>
        <View style={styles.lowerAction}>
          <Pressable
            accessibilityLabel="Apri Scambia"
            accessibilityRole="button"
            onPress={openSwap}
          >
            <ImageBackground
              source={BLUE_LIGHT_IMAGE}
              resizeMode="cover"
              style={styles.lowerActionCircle}
              imageStyle={styles.lowerActionCircleBackground}
            >
              <Image source={SWAP_ICON} style={styles.swapIcon} />
            </ImageBackground>
          </Pressable>
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.lowerActionLabel}>Scambia</Text>
        </View>
      </View>

      <View accessibilityLabel="Riepilogo wallet" style={styles.walletOverviewBlocks}>
        <Pressable
          accessibilityLabel="Apri dettaglio Immobiliare"
          accessibilityRole="button"
          onPress={() => setSelectedWalletAsset(WALLET_ASSETS[3])}
        >
          <GoldBorder>
            <Image source={ROTHBIT_ICON} style={styles.rothbitIcon} />
            <AssetName>Immobiliare</AssetName>
            <AssetBalance
              value={summary.realEstate.euroText}
              variation="+0% 0,00 EUR"
              notice={summary.realEstate.notice}
              trend="neutral"
            />
          </GoldBorder>
        </Pressable>
        <Pressable
          accessibilityLabel="Apri dettaglio Bitcoin"
          accessibilityRole="button"
          onPress={() => setSelectedWalletAsset(WALLET_ASSETS[0])}
        >
          <GoldBorder>
            <Image source={BTC_ICON} style={styles.btcIcon} />
            <AssetName>Bitcoin</AssetName>
            <AssetBalance
              value={summary.bitcoin.euroText}
              variation={summary.bitcoin.variation.replace('Mercato 24h: ', '')}
              trend={summary.bitcoin.trend}
              notice={summary.bitcoin.notice}
            />
          </GoldBorder>
        </Pressable>
        <Pressable
          accessibilityLabel="Apri dettaglio USDT"
          accessibilityRole="button"
          onPress={() => setSelectedWalletAsset(WALLET_ASSETS[1])}
        >
          <GoldBorder>
            <Image source={USDT_ICON} style={styles.usdtIcon} />
            <AssetName>USDT</AssetName>
            <AssetBalance
              value={summary.usdt.euroText}
              variation={summary.usdt.variation.replace('Mercato 24h: ', '')}
              trend={summary.usdt.trend}
              notice={summary.usdt.notice}
            />
          </GoldBorder>
        </Pressable>
        <Pressable
          accessibilityLabel="Apri dettaglio XAUT"
          accessibilityRole="button"
          onPress={() => setSelectedWalletAsset(WALLET_ASSETS[2])}
        >
          <GoldBorder>
            <Image source={XAUT_ICON} style={styles.xautIcon} />
            <AssetName>XAUT</AssetName>
            <AssetBalance
              value={summary.xaut.euroText}
              variation={summary.xaut.variation.replace('Mercato 24h: ', '')}
              trend={summary.xaut.trend}
              notice={summary.xaut.notice}
            />
          </GoldBorder>
        </Pressable>
      </View>

          <ImageBackground
            source={BLUE_LIGHT_IMAGE}
            resizeMode="cover"
            style={styles.topBar}
            imageStyle={styles.topControlBackgroundImage}
          >
            <Pressable
              accessibilityLabel="Apri ricerca"
              onPress={() => searchInputRef.current?.focus()}
              style={styles.searchIcon}
            >
              <View style={[
                styles.searchIconLens,
                isSearchFocused && styles.searchIconLensActive
              ]} />
              <View style={[
                styles.searchIconHandle,
                isSearchFocused && styles.searchIconHandleActive
              ]} />
            </Pressable>

            <TextInput
              accessibilityLabel="Cerca"
              ref={searchInputRef}
              placeholder="Cerca"
              placeholderTextColor="#FFFFFF"
              returnKeyType="search"
              onFocus={() => setIsSearchFocused(true)}
              onBlur={() => setIsSearchFocused(false)}
              style={styles.searchBar}
            />
          </ImageBackground>
          <WalletConnectionNotice />
        </ScrollView>
      <Modal
        animationType="none"
        navigationBarTranslucent
        onRequestClose={closeBuyMenu}
        statusBarTranslucent
        transparent
        visible={isBuyMenuVisible}
      >
        <Pressable
          accessible={false}
          onPress={closeBuyMenu}
          style={styles.buyMenuBackdrop}
        >
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              styles.buyMenuBackdropShade,
              { opacity: buyMenuAnimation }
            ]}
          />
          <AnimatedPressable
            accessible={false}
            onPress={(event) => event.stopPropagation()}
            style={[
              styles.buyMenuSheet,
              {
                transform: [{
                  translateY: buyMenuAnimation.interpolate({
                    inputRange: [0, 1],
                    outputRange: [360, 0]
                  })
                }]
              }
            ]}
          >
            <View style={styles.buyMenuHandle} />
            <Pressable
              accessibilityLabel="Compra in euro"
              accessibilityRole="button"
              onPress={() => openEuroActionScreen('buy')}
              style={({ pressed }) => [
                styles.buyMenuOption,
                pressed && styles.buyMenuOptionPressed
              ]}
            >
              <Text style={styles.buyMenuOptionText}>Compra in euro</Text>
            </Pressable>
            <Pressable
              accessibilityLabel="Vendi per euro"
              accessibilityRole="button"
              onPress={() => openEuroActionScreen('sell')}
              style={({ pressed }) => [
                styles.buyMenuOption,
                pressed && styles.buyMenuOptionPressed
              ]}
            >
              <Text style={styles.buyMenuOptionText}>Vendi per euro</Text>
            </Pressable>
          </AnimatedPressable>
        </Pressable>
      </Modal>

      <Modal
        animationType="fade"
        navigationBarTranslucent
        onRequestClose={closeEuroActionScreen}
        statusBarTranslucent
        visible={selectedEuroAction != null}
      >
        <ImageBackground
          source={BLUE_DEFI_IMAGE}
          resizeMode="cover"
          style={styles.swapScreen}
        >
          <View style={styles.swapNightOverlay} />
          <View style={styles.swapHeader}>
            <Pressable
              accessibilityLabel={selectedEuroAction === 'buy'
                ? 'Chiudi Compra'
                : 'Chiudi Vendi'}
              accessibilityRole="button"
              hitSlop={12}
              onPress={closeEuroActionScreen}
              style={styles.swapBackButton}
            >
              <View accessible={false} pointerEvents="none" style={styles.swapBackArrow} />
            </Pressable>
            <Text
              accessibilityRole="header"
              adjustsFontSizeToFit
              minimumFontScale={0.82}
              numberOfLines={1}
              style={[styles.swapTitle, styles.euroActionTitle]}
            >
              {selectedEuroAction === 'buy' ? 'Compra' : 'Vendi'}
            </Text>
            <View style={styles.swapHeaderSpacer} />
          </View>
          {selectedEuroAction === 'buy' ? <ScrollView
            contentContainerStyle={styles.euroTradeContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {euroTradeAssetPicker}
            {selectedEuroAction === 'buy' && <View style={[styles.euroTradeCard, { marginTop: 12 }]}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={styles.euroTradeHeading}>Importo in euro</Text>
              <View style={styles.sendAmountField}>
                <TextInput
                  accessibilityLabel="Importo in euro"
                  accessibilityHint="Importo minimo 20 euro"
                  autoCorrect={false}
                  keyboardType="decimal-pad"
                  maxLength={12}
                  onChangeText={setEuroTradeAmount}
                  onSubmitEditing={Keyboard.dismiss}
                  placeholder="0,00"
                  placeholderTextColor="rgba(221, 247, 255, 0.45)"
                  returnKeyType="done"
                  style={styles.sendAmountInput}
                  value={euroTradeAmount}
                />
                <Text style={styles.sendAmountUnit}>EUR</Text>
              </View>
              {euroTradeAmount !== '' && euroTradeAmountIssue && euroTradeAmountIssue !== euroTradeMinimumHint ? <Text
                accessibilityLiveRegion="polite"
                adjustsFontSizeToFit
                minimumFontScale={0.65}
                numberOfLines={1}
                style={[styles.euroTradeHint, styles.euroTradeError, { fontSize: 15, lineHeight: 20 }]}
              >
                {euroTradeCents == null ? 'Inserisci un importo valido con massimo due decimali.' : euroTradeAmountIssue}
              </Text> : <Text
                accessibilityLiveRegion="polite"
                style={[
                  styles.euroTradeHint,
                  { lineHeight: 20 },
                  euroTradeAmount !== '' && !isEuroTradeAmountValid && euroTradeAmountIssue === euroTradeMinimumHint && styles.euroTradeError
                ]}
              >
                {euroTradeMinimumHint}
              </Text>}
            </View>}
            {selectedEuroAction === 'buy' ? <EuroBuyFlow
              asset={euroTradeAsset?.id === 'bitcoin' ? 'btc' : euroTradeAsset?.id ?? null} cents={euroTradeCents} onAvailability={setBuyAvailability}
            /> : null}
          </ScrollView> : <EuroSellFlow asset={euroTradeAsset?.id === 'bitcoin' ? 'btc' : euroTradeAsset?.id ?? null}
            onAvailability={setSellAvailability} renderFrame={(content, action) => <ScrollView contentContainerStyle={styles.euroTradeContent}
                keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                {euroTradeAssetPicker}
                {content}
                {action}
              </ScrollView>} />}
        </ImageBackground>
      </Modal>

      <Modal
        animationType="fade"
        navigationBarTranslucent
        onRequestClose={closeSend}
        statusBarTranslucent
        visible={isSendVisible}
      >
        <ImageBackground
          source={BLUE_DEFI_IMAGE}
          resizeMode="cover"
          style={styles.swapScreen}
        >
          <View style={styles.swapNightOverlay} />
          <View style={styles.swapHeader}>
            <Pressable
              accessibilityLabel="Chiudi Invia"
              accessibilityRole="button"
              hitSlop={12}
              onPress={closeSend}
              style={[styles.swapBackButton, styles.sendBackButton]}
            >
              <View accessible={false} pointerEvents="none" style={styles.swapBackArrow} />
            </Pressable>
            <Text numberOfLines={1} adjustsFontSizeToFit accessibilityRole="header" style={[styles.swapTitle, styles.sendTitle]}>Invia</Text>
            <View style={styles.swapHeaderSpacer} />
          </View>
          <ScrollView
            ref={sendScrollRef}
            contentContainerStyle={styles.sendContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.sendAssetPrompt}>Seleziona l'asset da inviare</Text>
            <View
              accessibilityLabel="Asset disponibili da inviare"
              style={styles.sendAssetGrid}
            >
              {WALLET_ASSETS.map((asset) => {
                const isSelected = selectedSendAsset?.id === asset.id

                return (
                  <Pressable
                    accessibilityLabel={`Seleziona ${asset.name} da inviare`}
                    accessibilityRole="button"
                    disabled={sendTransaction.busy}
                    accessibilityState={{ selected: isSelected }}
                    key={asset.id}
                    onPress={() => selectSendAsset(asset)}
                    style={({ pressed }) => [
                      styles.sendAssetOption,
                      isSelected && styles.sendAssetOptionSelected,
                      pressed && styles.sendAssetOptionPressed
                    ]}
                  >
                    <Image
                      fadeDuration={0}
                      source={asset.icon}
                      style={[
                        styles.sendAssetIcon,
                        asset.id === 'bitcoin' && styles.sendAssetIconBitcoin
                      ]}
                    />
                    <Text numberOfLines={1} adjustsFontSizeToFit style={styles.sendAssetName}>{asset.name}</Text>
                    <View
                      accessible={false}
                      style={[
                        styles.sendAssetSelectionIndicator,
                        isSelected && styles.sendAssetSelectionIndicatorSelected
                      ]}
                    >
                      {isSelected && <Text style={styles.sendAssetCheckmark}>✓</Text>}
                    </View>
                  </Pressable>
                )
              })}
            </View>
            {isSendNetworkSelectorVisible &&
              sendNetworkOptions != null &&
              selectedSendAsset != null && (
              <View
                accessibilityLabel={`Rete ${selectedSendAsset.name} da inviare`}
                style={styles.sendNetworkSelector}
              >
                <Text numberOfLines={1} adjustsFontSizeToFit style={styles.swapNetworkMenuTitle}>
                  Rete attuale: {sendNetworkSelectionLabel}
                </Text>
                <Text style={styles.swapNetworkMenuHint}>
                  Tocca un’altra rete per cambiarla
                </Text>
                <View style={styles.swapNetworkOptions}>
                  {sendNetworkOptions.map((network) => {
                    const isSelected = selectedSendNetwork === network.id

                    return (
                      <Pressable
                        accessibilityLabel={isSelected
                          ? `${network.label}, rete attualmente selezionata per ${selectedSendAsset.name}`
                          : `Usa ${network.label} per ${selectedSendAsset.name}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected: isSelected }}
                        key={network.id}
                        onPress={() => selectSendNetwork(network.id)}
                        style={({ pressed }) => [
                          styles.swapNetworkOption,
                          isSelected && styles.swapNetworkOptionSelected,
                          pressed && styles.swapNetworkOptionPressed
                        ]}
                      >
                        <Text style={styles.swapNetworkOptionText}>{network.label}</Text>
                        {isSelected && (
                          <Text style={styles.swapNetworkOptionStatus}>✓ Selezionata</Text>
                        )}
                      </Pressable>
                    )
                  })}
                </View>
              </View>
              )}
            {selectedSendAsset?.id === 'real-estate' && (
              <Pressable accessibilityRole="button" accessibilityLabel="Scegli token immobiliare da inviare"
                onPress={() => { Keyboard.dismiss(); setIsSendRealEstateSelectorVisible(true) }}
                style={styles.sendRealEstateSelector}>
                {sendPropertyHolding != null ? (
                  <PropertyHoldingCard item={sendPropertyHolding}
                    copyAddress={async (address) => rothbitClipboard?.setStringAsync(address)} />
                ) : sendFundHolding != null ? (
                  <FundHoldingCard item={sendFundHolding} />
                ) : (
                  <Text numberOfLines={1} adjustsFontSizeToFit style={styles.swapNetworkMenuTitle}>Scegli un token immobiliare posseduto</Text>
                )}
              </Pressable>
            )}
            {renderOwnedRealEstatePicker('send')}
            {canShowSendDetails && selectedSendAsset != null && (
              <View onLayout={(event) => { sendResultOffset.current = event.nativeEvent.layout.y }}
                style={[styles.sendAddressCard, selectedSendAsset.id === 'real-estate' && { marginTop: 28 }, (sendTransaction.record || sendTransaction.busy) && styles.sendResultContainer]}>
                {sendTransaction.record || sendTransaction.busy ? (
                  <SendTransactionResult record={sendTransaction.record} busy={sendTransaction.busy} error={sendTransaction.error}
                    amount={sendAmount} recipient={sendRecipientAddress} unit={sendAssetUnitLabel}
                    decimals={sendBalance.decimals} network={sendTransactionNetworkLabel}
                    copyText={async (value) => rothbitClipboard?.setStringAsync(value)}
                    onNewSend={() => { if (sendTransaction.reset()) { setSendAmount(''); setSendRecipientAddress('') } }} />
                ) : <>
                <Text style={styles.sendAmountLabel}>Inserisci l'importo da inviare</Text>
                <Text accessibilityLiveRegion="polite" style={styles.sendAvailableBalance}>
                  Saldo disponibile: {sendBalance.text}
                </Text>
                <View style={styles.sendAmountField}>
                  <TextInput
                    accessibilityLabel={`Importo ${sendAssetUnitLabel} da inviare`}
                    editable={!sendTransaction.busy && !sendTransaction.record}
                    autoCorrect={false}
                    keyboardType="decimal-pad"
                    onChangeText={setSendAmount}
                    onSubmitEditing={Keyboard.dismiss}
                    placeholder="0,00"
                    placeholderTextColor="rgba(221, 247, 255, 0.45)"
                    returnKeyType="done"
                    style={styles.sendAmountInput}
                    value={sendAmount}
                  />
                  <Text style={styles.sendAmountUnit}>{sendAssetUnitLabel}</Text>
                </View>
                <Text numberOfLines={1} adjustsFontSizeToFit style={styles.sendAddressTitle}>
                  {sendRecipientPrompt}
                </Text>
                <TextInput
                  accessibilityLabel={`${sendRecipientAddressLabel} di destinazione`}
                  editable={!sendTransaction.busy && !sendTransaction.record}
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={setSendRecipientAddress}
                  onSubmitEditing={Keyboard.dismiss}
                  placeholder={sendRecipientAddressLabel}
                  placeholderTextColor="rgba(221, 247, 255, 0.45)"
                  returnKeyType="done"
                  style={styles.sendAddressInput}
                  value={sendRecipientAddress}
                />
                <Text
                  adjustsFontSizeToFit
                  minimumFontScale={0.82}
                  numberOfLines={1}
                  style={styles.sendNetworkNotice}
                >
                  La transazione avverrà sulla rete{' '}
                  <Text style={styles.sendNetworkNoticeName}>
                    {sendTransactionNetworkLabel}
                  </Text>
                </Text>
                {selectedSendAsset.id === 'bitcoin' && sendTransaction.bitcoinPreview && <View style={{ marginTop: 22 }}>
                  <View style={styles.sendEstimatedFee}>
                    <Text style={styles.sendEstimatedFeeLabel}>Commissione stimata</Text>
                    <Text style={styles.sendEstimatedFeeValue}>
                      {quantityText(sendTransaction.bitcoinPreview.fee, 8)} BTC
                    </Text>
                  </View>
                </View>}
                {['real-estate', 'usdt'].includes(selectedSendAsset.id) && sendTransaction.propertyPreview && <View style={{ marginTop: 22 }}>
                  <View style={styles.sendEstimatedFee}>
                    <Text style={styles.sendEstimatedFeeLabel}>Commissione stimata</Text>
                    <Text style={styles.sendEstimatedFeeValue}>
                      {quantityText(sendTransaction.propertyPreview.fee, 6)} USDT
                    </Text>
                  </View>
                  {sendTransaction.propertyPreview.feeBalance < sendTransaction.propertyPreview.maxFee && <Text style={styles.sendTransactionMessage}>
                    Saldo USDT insufficiente. Rifornisci lo smart account di USDT per continuare.
                  </Text>}
                </View>}
                <Pressable
                  accessibilityLabel="Conferma Invia"
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !isSendEnabled }}
                  disabled={!isSendEnabled}
                  onPress={() => {
                    if (!isSendEnabled) return
                    Keyboard.dismiss()
                    void sendTransaction.send({ recipient: sendRecipientAddress, amount: sendAmount })
                  }}
                  style={({ pressed }) => [
                    styles.sendSubmitButton,
                    !isSendEnabled && styles.sendSubmitButtonDisabled,
                    pressed && styles.sendSubmitButtonPressed
                  ]}
                >
                  <LinearGradient
                    colors={['#0AAEE0', '#0767BC', '#063F88']}
                    style={styles.sendSubmitButtonGradient}
                  >
                    <Text numberOfLines={1} adjustsFontSizeToFit style={styles.sendSubmitButtonText}>{sendTransaction.busy ? 'Invio…' : 'Invia'}</Text>
                  </LinearGradient>
                </Pressable>
                {!!sendTransaction.error && <View style={{ marginTop: 20 }}>
                  <SendTransactionResult record={null} busy={false} error={sendTransaction.error}
                    amount={sendAmount} recipient={sendRecipientAddress} unit={sendAssetUnitLabel}
                    decimals={sendBalance.decimals} network={sendTransactionNetworkLabel}
                    copyText={async (value) => rothbitClipboard?.setStringAsync(value)} onNewSend={() => {}} />
                </View>}
                </>}

              </View>
            )}
          </ScrollView>
        </ImageBackground>
      </Modal>

      <Modal
        animationType="fade"
        navigationBarTranslucent
        onRequestClose={closeReceive}
        statusBarTranslucent
        visible={isReceiveVisible}
      >
        <ImageBackground
          source={BLUE_DEFI_IMAGE}
          resizeMode="cover"
          style={styles.swapScreen}
        >
          <View style={styles.swapNightOverlay} />
          <ScrollView
            contentContainerStyle={styles.receiveScrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.swapHeader}>
              <Pressable
                accessibilityLabel="Chiudi Ricevi"
                accessibilityRole="button"
                hitSlop={12}
                onPress={closeReceive}
                style={styles.swapBackButton}
              >
                <View accessible={false} pointerEvents="none" style={styles.swapBackArrow} />
              </Pressable>
              <Text numberOfLines={1} adjustsFontSizeToFit accessibilityRole="header" style={styles.swapTitle}>Ricevi</Text>
              <View style={styles.swapHeaderSpacer} />
            </View>
            <View style={styles.receiveContent}>
              {isReceiveVisible && <ReceiveWalletContent onConfigureWallet={openWalletSetup} />}
            </View>
          </ScrollView>
        </ImageBackground>
      </Modal>

      <Modal
        animationType="fade"
        navigationBarTranslucent
        onRequestClose={closeSwap}
        statusBarTranslucent
        visible={isSwapVisible}
      >
        <ImageBackground
          source={BLUE_DEFI_IMAGE}
          resizeMode="cover"
          style={styles.swapScreen}
        >
          <View style={styles.swapNightOverlay} />
          <View style={styles.swapHeader}>
            <Pressable
              accessibilityLabel="Chiudi Scambia"
              accessibilityRole="button"
              hitSlop={12}
              onPress={closeSwap}
              style={styles.swapBackButton}
            >
              <View accessible={false} pointerEvents="none" style={styles.swapBackArrow} />
            </Pressable>
            <Text numberOfLines={1} adjustsFontSizeToFit accessibilityRole="header" style={[styles.swapTitle, styles.swapScreenTitle]}>Scambia</Text>
            <View style={styles.swapHeaderSpacer} />
          </View>

          {!swapShowingResult && renderOwnedRealEstatePicker('swap')}
          <ScrollView ref={swapScrollRef} style={{ flex: 1 }} contentContainerStyle={[styles.swapContent, swapShowingResult && styles.swapResultContent]} keyboardShouldPersistTaps="handled">
            {/* Lo spazio del tasto viene fissato prima di mostrare le metriche; il pannello resta libero di espandersi. */}
            <View key={fundSwapRoute ? swapLayoutKey : 'swap-default'}
              onLayout={(event) => {
                if (swapShowingResult || !fundSwapRoute || swapOperation.quote || (swapEstimatedAmount != null && fundSwap.metrics && swapLayout?.key === swapLayoutKey)) return
                const height = event.nativeEvent.layout.height
                setSwapLayout(current => current?.key === swapLayoutKey ? current : { key: swapLayoutKey, height })
              }}
              style={!swapShowingResult && fundSwapRoute && !swapOperation.quote && swapLayout?.key === swapLayoutKey
                ? { height: swapLayout.height } : undefined}>
            {!swapShowingResult && <View style={[
              styles.swapPanel,
              (openSwapSelector != null || openSwapMarketSelector != null || openSwapNetworkSelector != null) && styles.swapPanelExpanded
            ]}>
            <View style={[
              styles.swapAssetCard,
              styles.swapAssetCardFrom,
              openSwapSelector === 'from' && styles.swapAssetCardExpanded
            ]}>
              <Text style={styles.swapCardLabel}>Da</Text>
              <Pressable
                accessibilityLabel={`Seleziona asset da, ${swapFromAsset.name}`}
                accessibilityRole="button"
                accessibilityState={{ expanded: openSwapSelector === 'from' }}
                onPress={() => {
                  setOpenSwapMarketSelector(null)
                  setOpenSwapNetworkSelector(null)
                  setOpenSwapSelector(openSwapSelector === 'from' ? null : 'from')
                }}
                style={styles.swapAssetSelectorButton}
              >
                <Image
                  fadeDuration={0}
                  resizeMethod="resize"
                  source={swapFromAsset.icon}
                  style={[
                    styles.swapAssetIcon,
                    swapFromAsset.id === 'bitcoin' && styles.swapAssetIconBitcoin
                  ]}
                />
                <View style={styles.swapAssetNameContainer}>
                  <Text numberOfLines={1} adjustsFontSizeToFit style={styles.swapAssetName}>{swapFromAsset.name}</Text>
                  {swapFromAsset.id === 'real-estate' && (
                    <Text style={styles.swapAssetCategoryName}>
                      {swapRealEstateSelectionLabel('from')}
                    </Text>
                  )}
                  {(swapFromAsset.id === 'usdt' || swapFromAsset.id === 'bitcoin') && (
                    <Text style={styles.swapAssetCategoryName}>
                      {swapNetworkSelectionLabel('from')}
                    </Text>
                  )}
                </View>
                <SwapSelectorArrow expanded={openSwapSelector === 'from'} />
              </Pressable>
              <Text accessibilityLiveRegion="polite" style={styles.swapBalance}>{swapBalance.label}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <TextInput
                accessibilityLabel={`Importo ${fundSwapRoute && fundSwapDirection === 'tag-to-usdt' ? fundSwapCategory : swapFromAsset.symbol}`}
                autoCorrect={false}
                keyboardType="decimal-pad"
                onChangeText={(value) => {
                  setSwapAmount(value)
                  setSwapValidationMessage('')
                }}
                onSubmitEditing={Keyboard.dismiss}
                placeholder="0,00"
                placeholderTextColor="rgba(221, 247, 255, 0.45)"
                returnKeyType="done"
                style={[styles.swapAmountInput, { flex: 1, minWidth: 0 }]}
                value={swapAmount}
              />
              </View>
              <SwapValueText adjustsFontSizeToFit accessibilityLabel={`Controvalore in euro da: ${swapEuroText(swapFromEuro)}`}
                accessibilityLiveRegion="polite" numberOfLines={1} minimumFontScale={0.75} ellipsizeMode="tail" style={styles.swapEuroValue}>
                {swapEuroText(swapFromEuro)}
              </SwapValueText>
              {openSwapSelector === 'from' && (
                <View
                  accessibilityLabel={openSwapMarketSelector === 'from'
                    ? 'Mercato Immobiliare da'
                    : openSwapNetworkSelector === 'from'
                      ? 'Reti disponibili da'
                      : 'Asset disponibili da'}
                  style={styles.swapAssetMenu}
                >
                  {openSwapNetworkSelector === 'from'
                      ? renderSwapNetworkSelector('from')
                      : availableSwapAssetsForCounterpart(swapToAsset).map((asset) => (
                        <Pressable
                          accessibilityLabel={`Usa ${asset.name} come asset da`}
                          accessibilityRole="button"
                          key={asset.id}
                          onPress={() => selectSwapAsset('from', asset)}
                          style={styles.swapAssetMenuItem}
                        >
                          <Image
                            fadeDuration={0}
                            resizeMethod="resize"
                            source={asset.icon}
                            style={[
                              styles.swapAssetMenuIcon,
                              asset.id === 'bitcoin' && styles.swapAssetMenuIconBitcoin,
                              asset.id === 'real-estate' && styles.swapAssetMenuIconRealEstate
                            ]}
                          />
                          <Text style={styles.swapAssetMenuText}>{asset.name}</Text>
                        </Pressable>
                      ))}
                </View>
              )}
            </View>

            <View style={styles.swapDivider}>
            <View style={styles.swapDividerLine} />
            <Pressable
              accessibilityLabel="Inverti asset"
              accessibilityRole="button"
              onPress={invertSwapAssets}
              style={styles.swapInvertButton}
            >
              <Animated.Image
                fadeDuration={0}
                source={SWAP_INVERT_ICON}
                style={[
                  styles.swapInvertButtonIcon,
                  {
                    transform: [{
                      rotate: swapInvertRotation.interpolate({
                        inputRange: [0, 1],
                        outputRange: ['0deg', '180deg']
                      })
                    }]
                  }
                ]}
              />
            </Pressable>
            <View style={styles.swapDividerLine} />
            </View>

            <View style={[
              styles.swapAssetCard,
              styles.swapAssetCardTo,
              openSwapSelector === 'to' && styles.swapAssetCardExpanded
            ]}>
              <Text style={styles.swapCardLabel}>A</Text>
              <Pressable
                accessibilityLabel={`Seleziona asset a, ${swapToAsset.name}`}
                accessibilityRole="button"
                accessibilityState={{ expanded: openSwapSelector === 'to' }}
                onPress={() => {
                  setOpenSwapMarketSelector(null)
                  setOpenSwapNetworkSelector(null)
                  setOpenSwapSelector(openSwapSelector === 'to' ? null : 'to')
                }}
                style={styles.swapAssetSelectorButton}
              >
                <Image
                  fadeDuration={0}
                  resizeMethod="resize"
                  source={swapToAsset.icon}
                  style={[
                    styles.swapAssetIcon,
                    swapToAsset.id === 'bitcoin' && styles.swapAssetIconBitcoin
                  ]}
                />
                <View style={styles.swapAssetNameContainer}>
                  <Text numberOfLines={1} adjustsFontSizeToFit style={styles.swapAssetName}>{swapToAsset.name}</Text>
                  {swapToAsset.id === 'real-estate' && (
                    <Text style={styles.swapAssetCategoryName}>
                      {swapRealEstateSelectionLabel('to')}
                    </Text>
                  )}
                  {(swapToAsset.id === 'usdt' || swapToAsset.id === 'bitcoin') && (
                    <Text style={styles.swapAssetCategoryName}>
                      {swapNetworkSelectionLabel('to')}
                    </Text>
                  )}
                </View>
                <SwapSelectorArrow expanded={openSwapSelector === 'to'} />
              </Pressable>
              <SwapValueText
                accessibilityLabel={swapNeedsRealEstateType ? 'Risultato swap 0.00' : swapEstimatedAmount == null
                  ? `Risultato swap non disponibile ${swapResultUnit}`
                  : `Risultato swap ${swapEstimatedAmount} ${swapResultUnit}`}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
                ellipsizeMode="tail"
                style={[styles.swapResult, swapNeedsRealEstateType && {
                  color: 'rgba(221, 247, 255, 0.45)',
                  fontSize: styles.swapAmountInput.fontSize,
                  fontWeight: styles.swapAmountInput.fontWeight
                }]}
              >
                {swapNeedsRealEstateType ? '0.00' : swapEstimatedAmount == null
                  ? `— ${swapResultUnit}`
                  : `${swapEstimatedAmount} ${swapResultUnit}`}
              </SwapValueText>
              <SwapValueText adjustsFontSizeToFit accessibilityLabel={`Controvalore in euro a: ${swapEuroText(swapToEuro)}`}
                accessibilityLiveRegion="polite" numberOfLines={1} minimumFontScale={0.75} ellipsizeMode="tail" style={styles.swapEuroValue}>
                {swapEuroText(swapToEuro)}
              </SwapValueText>
              {fundSwapRoute && swapEstimatedAmount != null && fundSwap.metrics && swapLayout?.key === swapLayoutKey && <>
                <Text accessibilityLabel={`Price Impact ${swapPercent((fundSwap.metrics?.priceImpact ?? null))}`}
                  accessibilityHint="Scostamento rispetto al prezzo iniziale della pool, commissione pool inclusa"
                  style={styles.swapPriceImpact}>
                  Price Impact: {swapPercent((fundSwap.metrics?.priceImpact ?? null))}
                </Text>
                <View style={styles.swapDelta} accessible
                  accessibilityLabel={`Delta attuale ${swapPercent((fundSwap.metrics?.deltaBefore ?? null), true)}, dopo lo swap ${swapPercent((fundSwap.metrics?.deltaAfter ?? null), true)}`}
                  accessibilityHint="Scostamento del prezzo del TAG nella pool rispetto al suo valore intrinseco">
                  <Text style={[styles.swapDeltaText, styles.swapDeltaValue]}>Delta:</Text>
                  <Text style={[styles.swapDeltaText, styles.swapDeltaValue, { color: swapDeltaColor((fundSwap.metrics?.deltaBefore ?? null)), marginLeft: 3 }]}>
                    {swapPercent((fundSwap.metrics?.deltaBefore ?? null), true)}
                  </Text>
                  <Text style={[styles.swapDeltaText, styles.swapDeltaArrow]}>→</Text>
                  <Text style={[styles.swapDeltaText, styles.swapDeltaValue, { color: swapDeltaColor((fundSwap.metrics?.deltaAfter ?? null)) }]}>
                    {swapPercent((fundSwap.metrics?.deltaAfter ?? null), true)}
                  </Text>
                </View>
              </>}
              {swapEstimatedAmount != null && !propertyConversionRoute && !fundSwapRoute && (
                <Text
                  accessibilityLabel="Price Impact 3%"
                  style={styles.swapPriceImpact}
                >
                  Price Impact: 3%
                </Text>
              )}
              {swapEstimatedAmount != null && !fundSwapRoute && (
                (swapFromAsset.id === 'usdt' && swapToAsset.id === 'real-estate') ||
                (swapFromAsset.id === 'real-estate' && swapToAsset.id === 'usdt')
              ) && <View style={styles.swapDelta}>
                <Text style={[styles.swapDeltaText, styles.swapDeltaValue]}>Delta:</Text>
                <Text style={[styles.swapDeltaText, styles.swapDeltaValue, { color: '#FF5757', marginLeft: 3 }]}>-2</Text>
                <Text style={[styles.swapDeltaText, styles.swapDeltaArrow]}>→</Text>
                <Text style={[styles.swapDeltaText, styles.swapDeltaValue, { color: '#39FF14' }]}>+1</Text>
              </View>}
              {openSwapSelector === 'to' && (
                <View
                  accessibilityLabel={openSwapMarketSelector === 'to'
                    ? 'Mercato Immobiliare a'
                    : openSwapNetworkSelector === 'to'
                      ? 'Reti disponibili a'
                      : 'Asset disponibili a'}
                  style={styles.swapAssetMenu}
                >
                  {openSwapMarketSelector === 'to'
                    ? renderSwapRealEstateMarketSelector('to')
                    : openSwapNetworkSelector === 'to'
                      ? renderSwapNetworkSelector('to')
                      : availableSwapAssetsForCounterpart(swapFromAsset).map((asset) => (
                        <Pressable
                          accessibilityLabel={`Usa ${asset.name} come asset a`}
                          accessibilityRole="button"
                          key={asset.id}
                          onPress={() => selectSwapAsset('to', asset)}
                          style={styles.swapAssetMenuItem}
                        >
                          <Image
                            fadeDuration={0}
                            resizeMethod="resize"
                            source={asset.icon}
                            style={[
                              styles.swapAssetMenuIcon,
                              asset.id === 'bitcoin' && styles.swapAssetMenuIconBitcoin,
                              asset.id === 'real-estate' && styles.swapAssetMenuIconRealEstate
                            ]}
                          />
                          <Text style={styles.swapAssetMenuText}>{asset.name}</Text>
                        </Pressable>
                      ))}
                </View>
              )}
            </View>

            </View>}
            <View style={[styles.swapQuoteDetails, swapOperation.quote && styles.swapQuoteDetailsWithPreview]}>
            <View>
              {fundSwapRoute ? <FundSwapDetails quote={fundSwap.quote} record={fundSwap.record}
                busy={fundSwap.busy} preparing={fundSwap.preparing} error={swapNeedsRealEstateType ? '' : fundSwap.error} availability={swapAvailability}
                walletAddress={fundSwap.address} amount={swapAmount} euroPerUsd={swapEuroPerUsd} direction={fundSwapDirection} category={fundSwapCategory}
                copyText={async (value) => rothbitClipboard?.setStringAsync(value)} onReset={fundSwap.reset} /> :
              <PropertyConversionDetails quote={propertyConversion.quote} record={propertyConversion.record}
                busy={propertyConversion.busy} preparing={propertyConversion.preparing}
                error={swapNeedsRealEstateType ? '' : propertyConversion.error} availability={swapAvailability}
                walletAddress={propertyConversion.address}
                amount={swapAmount}
                copyText={async (value) => rothbitClipboard?.setStringAsync(value)}
                onReset={propertyConversion.reset} />}
            </View>
            {!swapShowingResult && !swapOperation.quote && <Text
              accessibilityLiveRegion="polite"
              style={[
                styles.swapValidationMessage,
                (isSwapInvalidAmountMessage || isSwapMissingCategoryMessage) &&
                  styles.swapValidationMessageError,
                isSwapSuccessMessage && styles.swapValidationMessageSuccess
              ]}
            >
              {swapValidationMessage}
            </Text>}
            </View>
            </View>
            {!swapShowingResult && <View style={styles.swapFooter}>
            <Pressable
              accessibilityLabel={swapButtonLabel}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSwap }}
              disabled={!canSwap}
              onPress={handleSwapPress}
              style={({ pressed }) => [
                styles.swapSubmitButton,
                !swapOperation.quote && styles.swapSubmitButtonWithoutPreview,
                swapOperation.quote && styles.swapSubmitButtonWithPreview,
                !canSwap && styles.swapSubmitButtonDisabled,
                pressed && canSwap && styles.swapSubmitButtonPressed
              ]}
            >
              <LinearGradient
                colors={['#168BFF', '#075BDD']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.swapSubmitButtonGradient}
              >
                <Text numberOfLines={1} adjustsFontSizeToFit style={styles.swapSubmitButtonText}>{swapButtonLabel}</Text>
              </LinearGradient>
            </Pressable>
            </View>}
          </ScrollView>
        </ImageBackground>
      </Modal>

      <Modal
        animationType="fade"
        navigationBarTranslucent
        onRequestClose={closeWalletAssetModal}
        statusBarTranslucent
        transparent
        visible={selectedWalletAsset != null}
      >
        <View
          style={[
            styles.referralCodesModalBackdrop,
            styles.walletAssetModalBackdrop
          ]}
        >
          <View
            style={[
              styles.referralCodesModalPanel,
              styles.walletAssetModalPanel,
              selectedRealEstateSection != null && styles.walletAssetHoldingsPanel,
              selectedWalletAsset?.id === 'real-estate' &&
                selectedRealEstateSection == null &&
                styles.walletAssetModalRealEstatePanel
            ]}
          >
            <Image
              accessible={false}
              fadeDuration={0}
              resizeMode="cover"
              source={BLUE_DEFI_IMAGE}
              style={[StyleSheet.absoluteFill, styles.referralCodesModalBackgroundImage]}
            />
            <MaskedView
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
              maskElement={<View style={styles.referralCodesModalBorderMask} />}
            >
              <LinearGradient
                colors={[
                  '#b47b20',
                  '#d4af37',
                  '#f3df8f',
                  '#c49618',
                  '#f6d365',
                  '#aa7418'
                ]}
                locations={[0, 0.25, 0.48, 0.66, 0.82, 1]}
                start={{ x: 0, y: 0.7 }}
                end={{ x: 1, y: 0.3 }}
                style={StyleSheet.absoluteFill}
              />
            </MaskedView>
            {selectedWalletAsset != null && (
              <>
                {selectedRealEstateSection != null ? (
                  <RealEstateHoldings
                    key={selectedRealEstateSection.id}
                    portfolio={summary.realEstate.portfolio}
                    notice={summary.realEstate.notice}
                    section={selectedRealEstateSection.id}
                    title={selectedRealEstateSection.label}
                    description={selectedRealEstateSection.id === 'my-properties'
                      ? MY_PROPERTIES_DESCRIPTION
                      : selectedRealEstateSection.id === 'real-estate-funds'
                        ? REAL_ESTATE_FUNDS_DESCRIPTION : LIQUIDITY_MINING_DESCRIPTION}
                    copyAddress={async (address) => rothbitClipboard?.setStringAsync(address)}
                  />
                ) : selectedWalletNetwork != null ? (
                  <>
                    <View
                      accessibilityLabel={`Dettaglio ${selectedWalletNetwork.label}`}
                      style={[
                        styles.walletAssetNetworkDetailHeader,
                        (selectedWalletNetwork.id === 'ethereum-mainnet' ||
                          selectedWalletNetwork.id === 'xaut-ethereum-mainnet') &&
                          styles.walletAssetNetworkDetailHeaderEthereum,
                        selectedWalletNetwork.id === 'rgb-protocol' &&
                          styles.walletAssetNetworkDetailRgbHeaderShift
                      ]}
                    >
                      {selectedWalletNetwork.id === 'bitcoin-mainnet' ? (
                        <View style={styles.walletAssetNetworkDetailIconBitcoin}>
                          <View style={styles.walletAssetNetworkDetailIconBitcoinFallback}>
                            <Text style={styles.walletAssetNetworkDetailIconBitcoinFallbackText}>
                              ₿
                            </Text>
                          </View>
                          <Image
                            defaultSource={BTC_MAINNET_ICON}
                            fadeDuration={0}
                            source={BTC_MAINNET_ICON}
                            style={styles.walletAssetNetworkDetailIconBitcoinImage}
                          />
                        </View>
                      ) : (
                        <Image
                          fadeDuration={0}
                          resizeMethod="resize"
                          source={selectedWalletNetwork.icon}
                          style={[
                            styles.walletAssetNetworkDetailIcon,
                            selectedWalletNetwork.icon === ETHEREUM_ICON &&
                              styles.walletAssetNetworkDetailIconEthereum
                          ]}
                        />
                      )}
                      <Text numberOfLines={1} adjustsFontSizeToFit
                        style={[
                          styles.walletAssetNetworkDetailTitle,
                          selectedWalletNetwork.id === 'lightning-network' &&
                            styles.walletAssetNetworkDetailTitleLightning,
                          selectedWalletNetwork.id === 'ethereum-mainnet' &&
                            styles.walletAssetNetworkDetailTitleEthereum
                        ]}
                      >
                        {selectedWalletNetwork.label}
                      </Text>
                    </View>
                    {selectedWalletNetwork.id === 'bitcoin-mainnet' && (
                      <>
                        <Text style={styles.walletAssetNetworkDetailDescription}>
                          {BITCOIN_MAINNET_DESCRIPTION}
                        </Text>
                        <View style={styles.walletAssetNetworkDetailDivider} />
                        <View style={styles.walletAssetNetworkDetailBalance}>
                          <Text style={styles.walletAssetNetworkDetailBalanceUsd}>
                            {summary.bitcoin.euroText + ' EUR'}
                          </Text>
                          <Text style={styles.walletAssetNetworkDetailBalanceBtc}>
                            {summary.bitcoin.quantityText}
                          </Text>
                        </View>
                      </>
                    )}
                    {selectedWalletNetwork.id === 'lightning-network' && (
                      <>
                        <Text
                          style={[
                            styles.walletAssetNetworkDetailDescription,
                            styles.walletAssetNetworkDetailDescriptionLightning
                          ]}
                        >
                          {LIGHTNING_NETWORK_DESCRIPTION}
                        </Text>
                        <View
                          style={[
                            styles.walletAssetNetworkDetailDivider,
                            styles.walletAssetNetworkDetailDividerLightning
                          ]}
                        />
                        <View
                          style={[
                            styles.walletAssetNetworkDetailBalance,
                            styles.walletAssetNetworkDetailBalanceLightning
                          ]}
                        >
                          <Text style={styles.walletAssetNetworkDetailBalanceUsd}>
                            {summary.lightning.euroText}
                          </Text>
                          <Text style={styles.walletAssetNetworkDetailBalanceBtc}>
                            {summary.lightning.quantityText}
                          </Text>
                        </View>
                      </>
                    )}
                    {selectedWalletNetwork.id === 'ethereum-mainnet' && (
                      <>
                        <Text style={styles.walletAssetNetworkDetailDescription}>
                          {ETHEREUM_MAINNET_DESCRIPTION}
                        </Text>
                        <View style={styles.walletAssetNetworkDetailDivider} />
                        <View style={styles.walletAssetNetworkDetailBalance}>
                          <Text style={styles.walletAssetNetworkDetailBalanceUsd}>
                            {summary.usdt.euroText + ' EUR'}
                          </Text>
                          <Text style={styles.walletAssetNetworkDetailBalanceBtc}>
                            {summary.usdt.quantityText}
                          </Text>
                        </View>
                      </>
                    )}
                    {selectedWalletNetwork.id === 'rgb-protocol' && (
                      <>
                        <Text
                          style={[
                            styles.walletAssetNetworkDetailDescription,
                            styles.walletAssetNetworkDetailDescriptionLightning,
                            styles.walletAssetNetworkDetailDescriptionRgb,
                            styles.walletAssetNetworkDetailRgbShift
                          ]}
                        >
                          {RGB_PROTOCOL_DESCRIPTION}
                        </Text>
                        <View
                          style={[
                            styles.walletAssetNetworkDetailDivider,
                            styles.walletAssetNetworkDetailDividerLightning,
                            styles.walletAssetNetworkDetailDividerRgb,
                            styles.walletAssetNetworkDetailRgbShift
                          ]}
                        />
                        <View
                          style={[
                            styles.walletAssetNetworkDetailBalance,
                            styles.walletAssetNetworkDetailBalanceLightning,
                            styles.walletAssetNetworkDetailBalanceRgb,
                            styles.walletAssetNetworkDetailRgbShift
                          ]}
                        >
                          <Text style={styles.walletAssetNetworkDetailBalanceUsd}>
                            {summary.rgb.euroText}
                          </Text>
                          <Text style={styles.walletAssetNetworkDetailBalanceBtc}>
                            {summary.rgb.quantityText}
                          </Text>
                        </View>
                      </>
                    )}
                    {selectedWalletNetwork.id === 'xaut-ethereum-mainnet' && (
                      <>
                        <Text style={styles.walletAssetNetworkDetailDescription}>
                          {XAUT_ETHEREUM_MAINNET_DESCRIPTION}
                        </Text>
                        <View style={styles.walletAssetNetworkDetailDivider} />
                        <View style={styles.walletAssetNetworkDetailBalance}>
                          <Text style={styles.walletAssetNetworkDetailBalanceUsd}>
                            {summary.xaut.euroText + ' EUR'}
                          </Text>
                          <Text style={styles.walletAssetNetworkDetailBalanceBtc}>
                            {summary.xaut.quantityText}
                          </Text>
                        </View>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <View
                      accessibilityLabel={`Dettaglio ${selectedWalletAsset.name}`}
                      style={[
                        styles.walletAssetModalHeader,
                        selectedWalletAsset.id === 'bitcoin' &&
                          styles.walletAssetModalHeaderBitcoin,
                        selectedWalletAsset.id === 'xaut' &&
                          styles.walletAssetModalHeaderXaut,
                        selectedWalletAsset.id === 'real-estate' &&
                          styles.walletAssetModalHeaderRealEstate
                      ]}
                    >
                      <Image
                        source={selectedWalletAsset.icon}
                        style={[
                          styles.walletAssetModalIcon,
                          selectedWalletAsset.id === 'bitcoin' &&
                            styles.walletAssetModalIconBitcoin,
                          selectedWalletAsset.id === 'usdt' &&
                            styles.walletAssetModalIconUsdt,
                          selectedWalletAsset.id === 'xaut' &&
                            styles.walletAssetModalIconXaut,
                          selectedWalletAsset.id === 'real-estate' &&
                            styles.walletAssetModalIconRealEstate
                        ]}
                      />
                      <AssetName
                        style={[
                          styles.walletAssetModalName,
                          selectedWalletAsset.id === 'bitcoin' &&
                            styles.walletAssetModalNameBitcoin,
                          selectedWalletAsset.id === 'usdt' &&
                            styles.walletAssetModalNameUsdt,
                          selectedWalletAsset.id === 'xaut' &&
                            styles.walletAssetModalNameXaut,
                          selectedWalletAsset.id === 'real-estate' &&
                            styles.walletAssetModalNameRealEstate
                        ]}
                        textStyle={[
                          styles.walletAssetModalNameText,
                          selectedWalletAsset.id === 'bitcoin' &&
                            styles.walletAssetModalNameTextBitcoin,
                          selectedWalletAsset.id === 'usdt' &&
                            styles.walletAssetModalNameTextUsdt,
                          selectedWalletAsset.id === 'xaut' &&
                            styles.walletAssetModalNameTextXaut,
                          selectedWalletAsset.id === 'real-estate' &&
                            styles.walletAssetModalNameTextRealEstate
                        ]}
                      >
                        {selectedWalletAsset.name}
                      </AssetName>
                    </View>
                    {selectedWalletAsset.id === 'usdt' && (
                      <>
                        <Text
                          style={[
                            styles.walletAssetModalBitcoinDescription,
                            styles.walletAssetModalUsdtDescription
                          ]}
                        >
                          {USDT_DESCRIPTION}
                        </Text>
                        <View
                          style={[
                            styles.walletAssetModalBitcoinCards,
                            styles.walletAssetModalUsdtCards
                          ]}
                        >
                          <Pressable
                            accessibilityLabel="Apri Ethereum Mainnet"
                            accessibilityRole="button"
                            onPress={() => setSelectedUsdtNetwork(USDT_NETWORKS[0])}
                            style={styles.walletAssetModalBitcoinCard}
                          >
                            <View style={styles.walletAssetModalUsdtCardIcon}>
                              <Image
                                fadeDuration={0}
                                resizeMethod="resize"
                                source={ETHEREUM_ICON}
                                style={styles.walletAssetModalUsdtCardIconImage}
                              />
                            </View>
                            <Text style={styles.walletAssetModalBitcoinCardText}>
                              Ethereum Mainnet
                            </Text>
                          </Pressable>
                          <Pressable
                            accessibilityLabel="Apri RGB Protocol"
                            accessibilityRole="button"
                            onPress={() => setSelectedUsdtNetwork(USDT_NETWORKS[1])}
                            style={styles.walletAssetModalBitcoinCard}
                          >
                            <View style={styles.walletAssetModalRgbCardIcon}>
                              <Image
                                fadeDuration={0}
                                source={RGB_ICON}
                                style={styles.walletAssetModalRgbCardIconImage}
                              />
                            </View>
                            <Text style={styles.walletAssetModalBitcoinCardText}>
                              RGB Protocol
                            </Text>
                          </Pressable>
                        </View>
                      </>
                    )}
                    {selectedWalletAsset.id === 'xaut' && (
                      <>
                        <Text
                          style={[
                            styles.walletAssetModalBitcoinDescription,
                            styles.walletAssetModalXautDescription
                          ]}
                        >
                          {XAUT_DESCRIPTION}
                        </Text>
                        <View
                          style={[
                            styles.walletAssetModalBitcoinCards,
                            styles.walletAssetModalXautCards
                          ]}
                        >
                          <Pressable
                            accessibilityLabel="Apri Ethereum Mainnet per XAUT"
                            accessibilityRole="button"
                            onPress={() => setSelectedXautNetwork(XAUT_NETWORKS[0])}
                            style={styles.walletAssetModalBitcoinCard}
                          >
                            <View style={styles.walletAssetModalEthereumCardIcon}>
                              <Image
                                fadeDuration={0}
                                resizeMethod="resize"
                                source={ETHEREUM_ICON}
                                style={styles.walletAssetModalEthereumCardIconImage}
                              />
                            </View>
                            <Text style={styles.walletAssetModalBitcoinCardText}>
                              Ethereum Mainnet
                            </Text>
                          </Pressable>
                        </View>
                      </>
                    )}
                    {selectedWalletAsset.id === 'real-estate' && (
                      <>
                        <Text
                          style={[
                            styles.walletAssetModalBitcoinDescription,
                            styles.walletAssetModalRealEstateDescription
                          ]}
                        >
                          {REAL_ESTATE_DESCRIPTION}
                        </Text>
                        <View
                          style={[
                            styles.walletAssetModalBitcoinCards,
                            styles.walletAssetModalRealEstateCards
                          ]}
                        >
                          <Pressable
                            accessibilityLabel="Apri I miei immobili"
                            accessibilityRole="button"
                            onPress={() => setSelectedRealEstateSection(REAL_ESTATE_SECTIONS[0])}
                            style={styles.walletAssetModalBitcoinCard}
                          >
                            <Text
                              style={[
                                styles.walletAssetModalBitcoinCardText,
                                styles.walletAssetModalRealEstateCardText
                              ]}
                            >
                              I miei immobili
                            </Text>
                          </Pressable>
                          <Pressable
                            accessibilityLabel="Apri Fondi Real Estate"
                            accessibilityRole="button"
                            onPress={() => setSelectedRealEstateSection(REAL_ESTATE_SECTIONS[1])}
                            style={styles.walletAssetModalBitcoinCard}
                          >
                            <Text
                              style={[
                                styles.walletAssetModalBitcoinCardText,
                                styles.walletAssetModalRealEstateCardText
                              ]}
                            >
                              Fondi Real Estate
                            </Text>
                          </Pressable>
                          <Pressable
                            accessibilityLabel="Apri Liquidity Mining"
                            accessibilityRole="button"
                            onPress={() => setSelectedRealEstateSection(REAL_ESTATE_SECTIONS[2])}
                            style={styles.walletAssetModalBitcoinCard}
                          >
                            <Text
                              style={[
                                styles.walletAssetModalBitcoinCardText,
                                styles.walletAssetModalRealEstateCardText
                              ]}
                            >
                              Liquidity Mining
                            </Text>
                          </Pressable>
                        </View>
                      </>
                    )}
                    {selectedWalletAsset.id === 'bitcoin' && (
                      <>
                        <Text style={styles.walletAssetModalBitcoinDescription}>
                          {BITCOIN_DESCRIPTION}
                        </Text>
                        <View style={styles.walletAssetModalBitcoinCards}>
                          <Pressable
                            accessibilityLabel="Apri Bitcoin Mainnet"
                            accessibilityRole="button"
                            onPress={() => setSelectedBitcoinNetwork(BITCOIN_NETWORKS[0])}
                            style={styles.walletAssetModalBitcoinCard}
                          >
                            <View style={styles.walletAssetModalBitcoinCardIcon}>
                              <View style={styles.walletAssetModalBitcoinCardIconFallback}>
                                <Text style={styles.walletAssetModalBitcoinCardIconFallbackText}>
                                  ₿
                                </Text>
                              </View>
                              <Image
                                defaultSource={BTC_MAINNET_ICON}
                                fadeDuration={0}
                                source={BTC_MAINNET_ICON}
                                style={styles.walletAssetModalBitcoinCardIconImage}
                              />
                            </View>
                            <Text style={styles.walletAssetModalBitcoinCardText}>
                              Bitcoin Mainnet
                            </Text>
                          </Pressable>
                          <Pressable
                            accessibilityLabel="Apri Lightning Network"
                            accessibilityRole="button"
                            onPress={() => setSelectedBitcoinNetwork(BITCOIN_NETWORKS[1])}
                            style={styles.walletAssetModalBitcoinCard}
                          >
                            <View style={styles.walletAssetModalLightningCardIcon}>
                              <View style={styles.walletAssetModalLightningCardIconFallback}>
                                <Text style={styles.walletAssetModalLightningCardIconFallbackText}>
                                  ϟ
                                </Text>
                              </View>
                              <Image
                                defaultSource={LIGHTNING_NETWORK_ICON}
                                fadeDuration={0}
                                source={LIGHTNING_NETWORK_ICON}
                                style={styles.walletAssetModalLightningCardIconImage}
                              />
                            </View>
                            <Text style={styles.walletAssetModalBitcoinCardText}>
                              Lightning Network
                            </Text>
                          </Pressable>
                        </View>
                      </>
                    )}
                  </>
                )}
              </>
            )}
            <Pressable
              accessibilityLabel="Chiudi dettaglio asset"
              accessibilityRole="button"
              onPress={closeWalletAssetModal}
              style={styles.referralCodesModalCloseButton}
            >
              <Text style={styles.referralCodesModalCloseText}>×</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      </View>

      <Animated.View
        accessibilityElementsHidden={selectedSection !== 1}
        importantForAccessibility={selectedSection === 1 ? 'auto' : 'no-hide-descendants'}
        pointerEvents={selectedSection === 1 ? 'auto' : 'none'}
        style={[
          styles.defiSectionOverlay,
          selectedSection === 1 && styles.activeSectionOverlay,
          { opacity: defiSectionOpacity }
        ]}
      >
        <ScrollView style={styles.defiDismissArea} keyboardShouldPersistTaps="handled"
          removeClippedSubviews={false}
          keyboardDismissMode="on-drag" onScrollBeginDrag={deactivateLiquidityFields}
          contentContainerStyle={[styles.defiScrollContent, { paddingBottom: styles.bottomBar.height + styles.defiScrollContent.paddingBottom }]}>
          <Pressable accessible={false} onPress={deactivateLiquidityFields} style={styles.defiContent}>
          <Image source={BACKGROUND_IMAGE} style={styles.sectionBackgroundImage} />
          <View
            accessibilityRole="header"
            style={styles.defiSectionTitleContainer}
          >
            <MaskedView
              maskElement={
                <Text numberOfLines={1} adjustsFontSizeToFit style={styles.defiSectionTitle}>Monetizza</Text>
              }
            >
              <LinearGradient
                colors={['#986515', '#F6D365', '#FFF0A6', '#D4AF37', '#8A5A08']}
                locations={[0, 0.28, 0.5, 0.72, 1]}
                start={{ x: 0, y: 0.7 }}
                end={{ x: 1, y: 0.3 }}
              >
                <Text numberOfLines={1} adjustsFontSizeToFit
                  onTextLayout={({ nativeEvent }) => {
                    setDefiTitleWidth(nativeEvent.lines[0]?.width ?? 0)
                  }}
                  style={[styles.defiSectionTitle, { opacity: 0 }]}
                >
                  Monetizza
                </Text>
              </LinearGradient>
            </MaskedView>
          <View
            style={[
              styles.defiSectionTitleUnderline,
              { width: defiTitleWidth }
            ]}
          />
          </View>
          <View
            accessibilityLabel="Contenitore rendimento"
            pointerEvents="box-none"
            style={styles.defiEmptyCard}
          >
            <AnimatedPressable
              accessibilityElementsHidden={!isDefiInfoVisible}
              accessible={false}
              importantForAccessibility={isDefiInfoVisible ? 'auto' : 'no-hide-descendants'}
              onPress={(event) => event.stopPropagation()}
              pointerEvents={isDefiInfoVisible ? 'auto' : 'none'}
              style={[
                styles.defiInfoBubble,
                {
                  opacity: defiInfoBubbleProgress,
                  transform: [
                    { translateX: 18 },
                    {
                      translateY: defiInfoBubbleProgress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [2, -4]
                      })
                    },
                    {
                      scale: defiInfoBubbleProgress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.96, 1]
                      })
                    }
                  ]
                }
              ]}
            >
              <View
                accessible
                accessibilityLabel={`${DEFI_INFO_FIRST_PARAGRAPH_LINES.join(' ')} ${DEFI_INFO_SECOND_PARAGRAPH}`}
                style={styles.defiSectionDescriptionContainer}
              >
                <View
                  style={[
                    styles.defiSectionDescriptionParagraph,
                    styles.defiSectionDescriptionTextWidth,
                    styles.defiSectionDescriptionFirstParagraph
                  ]}
                >
                  {DEFI_INFO_FIRST_PARAGRAPH_LINES.map((line) => (
                    <JustifiedTextLine key={line} text={line} />
                  ))}
                </View>
                <View
                  style={[
                    styles.defiSectionDescriptionSpacedText,
                    styles.defiSectionDescriptionTextWidth,
                    styles.defiSectionDescriptionSecondParagraphWidth,
                    styles.defiSectionDescriptionSecondParagraph
                  ]}
                >
                  {DEFI_INFO_SECOND_PARAGRAPH.split(' ').map((word, index) => (
                    <Text
                      key={`${word}-${index}`}
                      style={styles.defiSectionDescription}
                    >
                      {word}
                    </Text>
                  ))}
                </View>
              </View>
              <View style={styles.defiInfoBubbleTail} />
            </AnimatedPressable>
              <GoldBorder
                backgroundSource={BLUE_DEFI_IMAGE}
                borderWidth={4}
                style={styles.defiEmptyCardSurface}
              >
                <View
                  accessible
                  accessibilityLabel="Aggiungi Liquidità"
                  accessibilityRole="header"
                  style={styles.defiLiquidityTitleContainer}
                >
                  {BLACK_OUTLINE_OFFSETS.map(({ x, y }) => (
                    <Text numberOfLines={1} adjustsFontSizeToFit
                      accessible={false}
                      key={`${x}-${y}`}
                      style={[
                        styles.defiEmptyCardTitleText,
                        styles.defiLiquidityTitleText,
                        styles.defiEmptyCardTitleOutline,
                        { transform: [{ translateX: x }, { translateY: y }] }
                      ]}
                    >
                      Aggiungi Liquidità
                    </Text>
                  ))}
                  <MaskedView
                    style={StyleSheet.absoluteFill}
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    maskElement={
                      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.defiEmptyCardTitleText, styles.defiLiquidityTitleText]}>
                        Aggiungi Liquidità
                      </Text>
                    }
                  >
                    <LinearGradient
                      colors={['#986515', '#F6D365', '#FFF0A6', '#D4AF37', '#8A5A08']}
                      locations={[0, 0.28, 0.5, 0.72, 1]}
                      start={{ x: 0, y: 0.7 }}
                      end={{ x: 1, y: 0.3 }}
                      style={[styles.defiEmptyCardTitleGradient, StyleSheet.absoluteFill]}
                    >
                      <Text numberOfLines={1} adjustsFontSizeToFit
                        accessible={false}
                        style={[
                          styles.defiEmptyCardTitleText,
                        styles.defiLiquidityTitleText,
                          styles.defiEmptyCardTitleTextPlaceholder
                        ]}
                      >
                        Aggiungi Liquidità
                      </Text>
                    </LinearGradient>
                  </MaskedView>
                </View>
              <View
                accessibilityLabel="Importi liquidità"
                style={styles.defiLiquidityFields}
              >
                <Pressable
                  accessible={false}
                  onPress={(event) => {
                    event.stopPropagation()
                    activateLiquidityField('usdt', usdtLiquidityInputRef)
                  }}
                  style={styles.defiLiquidityBlock}
                >
                  <Image
                    source={BLUE_LIGHT_IMAGE}
                    style={styles.defiLiquidityBlockBackground}
                  />
                  <View style={styles.defiLiquidityIconArea}>
                    <Image
                      source={USDT_LIQUIDITY_ICON}
                      style={styles.defiLiquidityUsdtIcon}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}
                    onLayout={event => setLiquidityInputWidth(event.nativeEvent.layout.width)}>
                  <TextInput
                    accessibilityLabel="Importo USDT"
                    inputMode="numeric"
                    keyboardType="number-pad"
                    onChangeText={(value) => {
                      setLiquiditySource('usdt')
                      setLiquidityAmount(formatLiquidityAmount(value))
                    }}
                    onFocus={() => {
                      installStrictNumericFilter(usdtLiquidityInputRef.current)
                    }}
                    onBlur={() => {
                      setActiveLiquidityField((currentField) => (
                        currentField === 'usdt' ? null : currentField
                      ))
                    }}
                    placeholder={liquiditySource === 'usdt' || liquidityAmount === '' ? '0' : ''}
                    placeholderTextColor="#9AA3AD"
                    pointerEvents={activeLiquidityField === 'usdt' ? 'auto' : 'none'}
                    ref={usdtLiquidityInputRef}
                    selectTextOnFocus
                    showSoftInputOnFocus
                    style={liquidityInputStyle}
                    value={liquiditySource === 'usdt' ? liquidityAmount : ''}
                  />
                  {liquiditySource !== 'usdt' && liquidityAmount !== '' && (
                    <Text pointerEvents="none" numberOfLines={1} adjustsFontSizeToFit
                      style={[...liquidityInputStyle, { position: 'absolute', top: 0, bottom: 0, width: '100%' }]}
                      accessibilityLabel={`Importo USDT ${liquidity.usdt}`}>
                      {liquidity.usdt}
                    </Text>
                  )}
                  </View>
                  <Text numberOfLines={1} adjustsFontSizeToFit
                    accessibilityLabel="Quantità USDT"
                    style={styles.defiLiquidityCurrency}
                  >
                    USDT
                  </Text>
                </Pressable>

                <View
                  accessibilityLabel="Più"
                  style={styles.defiLiquidityPlusContainer}
                >
                  <Text numberOfLines={1} adjustsFontSizeToFit
                    pointerEvents="none"
                    style={styles.defiLiquidityPlusShadow}
                  >
                    +
                  </Text>
                  <MaskedView
                    pointerEvents="none"
                    style={StyleSheet.absoluteFill}
                    maskElement={
                      <Text numberOfLines={1} adjustsFontSizeToFit style={styles.defiLiquidityPlus}>+</Text>
                    }
                  >
                    <LinearGradient
                      colors={[
                        '#6F4E00',
                        '#D4AF37',
                        '#FFF3B0',
                        '#B8860B',
                        '#FFD96A',
                        '#8A5A08'
                      ]}
                      end={{ x: 1, y: 0.35 }}
                      locations={[0, 0.25, 0.43, 0.62, 0.8, 1]}
                      start={{ x: 0, y: 0.65 }}
                      style={StyleSheet.absoluteFill}
                    />
                  </MaskedView>
                </View>

                <Pressable
                  accessible={false}
                  onPress={(event) => {
                    event.stopPropagation()
                    activateLiquidityField('rothbit', rothbitLiquidityInputRef)
                  }}
                  style={styles.defiLiquidityBlock}
                >
                  <Image
                    source={BLUE_LIGHT_IMAGE}
                    style={styles.defiLiquidityBlockBackground}
                  />
                  <View style={styles.defiLiquidityIconArea}>
                    <Pressable
                      accessibilityHint="Mostra o nasconde la selezione del Immobiliare"
                      accessibilityLabel="Apri selezione Immobiliare da Rothbit"
                      accessibilityRole="button"
                      onPress={(event) => {
                        event.stopPropagation()
                        toggleDefiMarketInfo()
                      }}
                      style={styles.defiMarketIconButton}
                    >
                      <Image
                        source={ROTHBIT_ICON}
                        style={styles.defiLiquidityRothbitIcon}
                      />
                    </Pressable>
                    <Pressable
                      accessibilityHint="Mostra la selezione del Immobiliare"
                      accessibilityLabel="Seleziona Immobiliare"
                      accessibilityRole="button"
                      hitSlop={8}
                      onPress={(event) => {
                        event.stopPropagation()
                        toggleDefiMarketInfo()
                      }}
                      style={styles.defiMarketDropdownButton}
                    >
                      <Animated.View
                        style={[
                          styles.defiMarketDropdownArrow,
                          {
                            transform: [{
                              rotate: defiMarketInfoBubbleProgress.interpolate({
                                inputRange: [0, 1],
                                outputRange: ['0deg', '180deg']
                              })
                            }]
                          }
                        ]}
                      >
                        <View style={styles.defiMarketDropdownArrowShaft} />
                        <View style={styles.defiMarketDropdownArrowLeftWing} />
                        <View style={styles.defiMarketDropdownArrowRightWing} />
                      </Animated.View>
                    </Pressable>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}
                    onLayout={event => setLiquidityInputWidth(event.nativeEvent.layout.width)}>
                  <TextInput
                    accessibilityLabel="Importo Immobiliare EUR"
                    inputMode="numeric"
                    keyboardType="number-pad"
                    onChangeText={(value) => {
                      setLiquiditySource('rothbit')
                      setLiquidityAmount(formatLiquidityAmount(value))
                    }}
                    onFocus={() => {
                      installStrictNumericFilter(rothbitLiquidityInputRef.current)
                    }}
                    onBlur={() => {
                      setActiveLiquidityField((currentField) => (
                        currentField === 'rothbit' ? null : currentField
                      ))
                    }}
                    placeholder={liquiditySource === 'rothbit' || liquidityAmount === '' ? '0' : ''}
                    placeholderTextColor="#9AA3AD"
                    pointerEvents={activeLiquidityField === 'rothbit' ? 'auto' : 'none'}
                    ref={rothbitLiquidityInputRef}
                    selectTextOnFocus
                    showSoftInputOnFocus
                    style={liquidityInputStyle}
                    value={liquiditySource === 'rothbit' ? liquidityAmount : ''}
                  />
                  {liquiditySource !== 'rothbit' && liquidityAmount !== '' && (
                    <Text pointerEvents="none" numberOfLines={1} adjustsFontSizeToFit
                      style={[...liquidityInputStyle, { position: 'absolute', top: 0, bottom: 0, width: '100%' }]}
                      accessibilityLabel={`Importo Immobiliare EUR ${liquidity.realEstate}`}>
                      {liquidity.realEstate}
                    </Text>
                  )}
                  </View>
                  <Text numberOfLines={1} adjustsFontSizeToFit
                    accessibilityLabel="Valuta EUR"
                    style={styles.defiLiquidityCurrency}
                  >
                    EUR
                  </Text>
                </Pressable>
                <View style={styles.defiLiquiditySummary}>
                  {!!liquidityError && liquidityError !== 'Liquidità non aggiornata' && <Text adjustsFontSizeToFit numberOfLines={1} style={{ color: '#FF8888', fontSize: 13 }}>{liquidityError}</Text>}
                  <Text numberOfLines={1} adjustsFontSizeToFit
                    accessibilityLabel={`Totale ${liquidityTotal} euro`}
                    style={styles.defiLiquidityTotal}
                  >
                    Totale: <Text style={styles.defiLiquidityTotalAmount}>
                      {liquidityTotal} EUR
                    </Text>
                  </Text>
                  <Text numberOfLines={1} adjustsFontSizeToFit
                    accessibilityLabel={
                      defiRealEstateReference === ''
                        ? 'Immobiliare non selezionato'
                        : defiRealEstateSelection.mode === 'single-property'
                          ? `Immobile ${defiRealEstateSelection.ownedTokenCode}`
                          : `Fondo ${defiRealEstateReference}`
                    }
                    style={styles.defiLiquidityMarket}
                  >
                    {defiRealEstateReference === ''
                      ? 'Immobiliare: —'
                      : defiRealEstateSelection.mode === 'single-property'
                        ? `Immobile: ${defiRealEstateSelection.ownedTokenCode}`
                        : `Fondo: ${defiRealEstateReference}`}
                  </Text>
                </View>
              </View>

              <Pressable
                accessibilityHint={
                  canExecuteLiquidity
                    ? defiRealEstateSelection.mode === 'single-property' ? 'Prepara la conversione e il deposito di USDT e TAG' : 'Prepara il deposito di USDT e TAG'
                    : 'Mostra i dati mancanti per aggiungere liquidità'
                }
                accessibilityLabel="Aggiungi"
                accessibilityRole="button"
                accessibilityState={{ disabled: !canExecuteLiquidity }}
                onPress={handleExecuteLiquidityPress}
                style={[
                  styles.defiExecuteButton,
                  styles.defiAddExecuteButton,
                  !canExecuteLiquidity && styles.defiExecuteButtonDisabled
                ]}
              >
                <Image
                  resizeMode="cover"
                  source={BLUE_LIGHT_IMAGE}
                  style={styles.defiExecuteButtonBackground}
                />
                <View
                  pointerEvents="none"
                  style={styles.defiExecuteButtonInnerGlow}
                />
                <View style={styles.defiExecuteButtonTextContainer}>
                  {BLACK_OUTLINE_OFFSETS.map(({ x, y }) => (
                    <Text numberOfLines={1} adjustsFontSizeToFit
                      accessible={false}
                      key={`execute-outline-${x}-${y}`}
                      style={[
                        styles.defiExecuteButtonText,
                        styles.defiExecuteButtonTextOutline,
                        { transform: [{ translateX: x }, { translateY: y }] }
                      ]}
                    >
                      Aggiungi
                    </Text>
                  ))}
                  <Text numberOfLines={1} adjustsFontSizeToFit style={styles.defiExecuteButtonText}>Aggiungi</Text>
                </View>
              </Pressable>
              {isExecuteValidationMessageVisible && (
                <View
                  accessibilityLiveRegion="polite"
                  accessibilityRole="alert"
                  pointerEvents="none"
                  style={styles.defiExecuteValidationMessage}
                >
                  <Text style={styles.defiExecuteValidationMessageText}>
                    Seleziona il Immobiliare e l’importo che vuoi investire.
                  </Text>
                </View>
              )}
              </GoldBorder>

              <Pressable
                accessibilityHint="Mostra o nasconde le informazioni sul rendimento"
                accessibilityLabel="Informazioni sul rendimento"
                accessibilityRole="button"
                accessibilityState={{ expanded: isDefiInfoVisible }}
                onPress={(event) => {
                  event.stopPropagation()
                  setIsDefiWithdrawInfoVisible(false)
                  setIsDefiMarketInfoVisible(false)
                  setIsDefiInfoVisible((isVisible) => !isVisible)
                }}
                style={styles.defiInfoButton}
              >
                <View style={styles.defiInfoCircle}>
                  <Text numberOfLines={1} adjustsFontSizeToFit style={styles.defiInfoIcon}>i</Text>
                </View>
              </Pressable>
          </View>
          <View
            accessibilityLabel="Contenitore ritiro liquidità"
            pointerEvents="box-none"
            style={styles.defiWithdrawCard}
          >
            <AnimatedPressable
              accessibilityElementsHidden={!isDefiWithdrawInfoVisible}
              accessible={false}
              importantForAccessibility={isDefiWithdrawInfoVisible ? 'auto' : 'no-hide-descendants'}
              onPress={(event) => event.stopPropagation()}
              pointerEvents={isDefiWithdrawInfoVisible ? 'auto' : 'none'}
              style={[
                styles.defiInfoBubble,
                styles.defiWithdrawInfoBubble,
                {
                  opacity: defiWithdrawInfoBubbleProgress,
                  transform: [
                    { translateX: 23 },
                    {
                      translateY: defiWithdrawInfoBubbleProgress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [2, -4]
                      })
                    },
                    {
                      scale: defiWithdrawInfoBubbleProgress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.96, 1]
                      })
                    }
                  ]
                }
              ]}
            >
              <View
                accessible
                accessibilityLabel={DEFI_WITHDRAW_INFO_TEXT}
                style={styles.defiWithdrawInfoTextContainer}
              >
                <Text style={styles.defiWithdrawInfoText}>{DEFI_WITHDRAW_INFO_TEXT}</Text>
              </View>
              <View style={styles.defiInfoBubbleTail} />
            </AnimatedPressable>
            <View>
              <GoldBorder
                backgroundSource={BLUE_DEFI_IMAGE}
                borderWidth={4}
                style={[
                  styles.defiEmptyCardSurface,
                  styles.defiWithdrawCardSurface
                ]}
              >
                <View
                  accessible
                  accessibilityLabel="Rimuovi Liquidità"
                  accessibilityRole="header"
                  style={styles.defiLiquidityTitleContainer}
                >
                  {BLACK_OUTLINE_OFFSETS.map(({ x, y }) => (
                    <Text numberOfLines={1} adjustsFontSizeToFit
                      accessible={false}
                      key={`withdraw-title-${x}-${y}`}
                      style={[
                        styles.defiEmptyCardTitleText,
                        styles.defiLiquidityTitleText,
                        styles.defiEmptyCardTitleOutline,
                        { transform: [{ translateX: x }, { translateY: y }] }
                      ]}
                    >
                      Rimuovi Liquidità
                    </Text>
                  ))}
                  <MaskedView
                    style={StyleSheet.absoluteFill}
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    maskElement={
                      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.defiEmptyCardTitleText, styles.defiLiquidityTitleText]}>
                        Rimuovi Liquidità
                      </Text>
                    }
                  >
                    <LinearGradient
                      colors={['#986515', '#F6D365', '#FFF0A6', '#D4AF37', '#8A5A08']}
                      locations={[0, 0.28, 0.5, 0.72, 1]}
                      start={{ x: 0, y: 0.7 }}
                      end={{ x: 1, y: 0.3 }}
                      style={[styles.defiEmptyCardTitleGradient, StyleSheet.absoluteFill]}
                    >
                      <Text numberOfLines={1} adjustsFontSizeToFit
                        accessible={false}
                        style={[
                          styles.defiEmptyCardTitleText,
                        styles.defiLiquidityTitleText,
                          styles.defiEmptyCardTitleTextPlaceholder
                        ]}
                      >
                        Rimuovi Liquidità
                      </Text>
                    </LinearGradient>
                  </MaskedView>
                </View>
                <LiquidityPosition snapshots={liquidityPortfolio.snapshots} selected={withdrawPool} onSelect={setWithdrawPool}
                  removeButton={withdrawButton} ready={liquidityPortfolio.ready} price={liquidityPrice} />
              </GoldBorder>
            </View>
            <Pressable
              accessibilityHint="Mostra o nasconde le informazioni sul ritiro della liquidità"
              accessibilityLabel="Informazioni sul ritiro della liquidità"
              accessibilityRole="button"
              accessibilityState={{ expanded: isDefiWithdrawInfoVisible }}
              onPress={(event) => {
                event.stopPropagation()
                setIsDefiInfoVisible(false)
                setIsDefiMarketInfoVisible(false)
                setIsDefiWithdrawInfoVisible((isVisible) => !isVisible)
              }}
              style={styles.defiInfoButton}
            >
              <View style={styles.defiInfoCircle}>
                <Text numberOfLines={1} adjustsFontSizeToFit style={styles.defiInfoIcon}>i</Text>
              </View>
            </Pressable>

          </View>
          </Pressable>
        </ScrollView>
      </Animated.View>

      <Animated.View
        accessibilityElementsHidden={selectedSection !== 2}
        importantForAccessibility={selectedSection === 2 ? 'auto' : 'no-hide-descendants'}
        pointerEvents={selectedSection === 2 ? 'auto' : 'none'}
        style={[
          styles.aiSectionOverlay,
          selectedSection === 2 && styles.activeSectionOverlay,
          { opacity: aiSectionOpacity }
        ]}
      >
        <Image source={CHAT_BACKGROUND_IMAGE} style={styles.sectionBackgroundImage} />
        <View pointerEvents="none" style={styles.aiComingSoonContainer}>
          <Text style={styles.aiComingSoonText}>prossimamente...</Text>
        </View>
        <View accessibilityLabel="Barra prompt LLM" style={styles.chatComposer}>
          <TextInput
            accessibilityLabel="Messaggio per LLM"
            multiline
            placeholder="Chiedi a Rothbit AI"
            placeholderTextColor="rgba(221, 247, 255, 0.52)"
            returnKeyType="send"
            style={styles.chatInput}
          />
          <Pressable
            accessibilityLabel="Invia messaggio"
            accessibilityRole="button"
            style={styles.chatSendButton}
          >
            <ImageBackground
              fadeDuration={0}
              imageStyle={styles.chatSendButtonBackgroundImage}
              resizeMode="cover"
              source={BLUE_LIGHT_IMAGE}
              style={styles.chatSendButtonBackground}
            >
              <View style={styles.chatSendArrow}>
                <View style={styles.chatSendArrowShaft} />
                <View style={styles.chatSendArrowLeftWing} />
                <View style={styles.chatSendArrowRightWing} />
              </View>
            </ImageBackground>
          </Pressable>
        </View>
      </Animated.View>

      <Animated.View
        accessibilityElementsHidden={selectedSection !== 3}
        importantForAccessibility={selectedSection === 3 ? 'auto' : 'no-hide-descendants'}
        pointerEvents={selectedSection === 3 ? 'auto' : 'none'}
        style={[
          styles.settingsSectionOverlay,
          selectedSection === 3 && styles.activeSectionOverlay,
          { opacity: settingsSectionOpacity }
        ]}
      >
        <Image source={BACKGROUND_IMAGE} style={styles.sectionBackgroundImage} />
        <ScrollView
          accessibilityLabel="Contenuto tokenizzazione"
          style={{ flex: 1 }}
          contentContainerStyle={{
            minHeight: styles.tokenizationNewCardContainer.top + styles.tokenizationNewCardSurface.height + styles.bottomBar.height + 24
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
        <View
          accessible
          accessibilityLabel="Affiliazione"
          accessibilityRole="header"
          style={styles.tokenizationTitleContainer}
        >
          {BLACK_OUTLINE_OFFSETS.map(({ x, y }) => (
            <Text
              accessible={false}
              key={`tokenization-title-${x}-${y}`}
              style={[
                styles.defiEmptyCardTitleText,
                styles.tokenizationTitleText,
                styles.tokenizationAffiliationTitleText,
                styles.defiEmptyCardTitleOutline,
                { transform: [{ translateX: x }, { translateY: y }] }
              ]}
            >
              Affiliazione
            </Text>
          ))}
          <MaskedView
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            maskElement={
              <Text
                style={[
                  styles.defiEmptyCardTitleText,
                  styles.tokenizationTitleText,
                  styles.tokenizationAffiliationTitleText
                ]}
              >
                Affiliazione
              </Text>
            }
          >
            <LinearGradient
              colors={['#986515', '#F6D365', '#FFF0A6', '#D4AF37', '#8A5A08']}
              locations={[0, 0.28, 0.5, 0.72, 1]}
              start={{ x: 0, y: 0.7 }}
              end={{ x: 1, y: 0.3 }}
              style={styles.defiEmptyCardTitleGradient}
            >
              <Text
                accessible={false}
                style={[
                  styles.defiEmptyCardTitleText,
                  styles.tokenizationTitleText,
                  styles.tokenizationAffiliationTitleText,
                  styles.defiEmptyCardTitleTextPlaceholder
                ]}
              >
                Affiliazione
              </Text>
              <GoldShine />
            </LinearGradient>
          </MaskedView>
        </View>
        <View
          accessibilityLabel="Proprietà"
          style={[
            styles.tokenizationPropertyCardContainer,
            isTokenizationAffiliationInfoVisible &&
              styles.tokenizationPropertyCardContainerInfoVisible
          ]}
        >
          <GoldBorder
            backgroundSource={BLUE_DEFI_IMAGE}
            borderColors={[
              '#00BFFF',
              '#00BFFF',
              '#00BFFF',
              '#00BFFF',
              '#00BFFF',
              '#00BFFF'
            ]}
            style={styles.tokenizationPropertyCard}
          >
            <Text style={styles.tokenizationAffiliationCount}>0/5</Text>
            <Pressable
              accessibilityHint="Informazioni sull'affiliazione"
              accessibilityLabel="Informazioni sull'affiliazione"
              accessibilityRole="button"
              accessibilityState={{ expanded: isTokenizationAffiliationInfoVisible }}
              onPress={() => setIsTokenizationAffiliationInfoVisible((isVisible) => !isVisible)}
              style={[
                styles.defiInfoButton,
                styles.tokenizationPropertyInfoButton
              ]}
            >
              <View style={styles.defiInfoCircle}>
                <Text style={styles.defiInfoIcon}>i</Text>
              </View>
            </Pressable>
          </GoldBorder>
          <AnimatedPressable
            accessibilityElementsHidden={!isTokenizationAffiliationInfoVisible}
            accessibilityLabel={TOKENIZATION_AFFILIATION_INFO_TEXT}
            importantForAccessibility={
              isTokenizationAffiliationInfoVisible ? 'auto' : 'no-hide-descendants'
            }
            onPress={() => setIsTokenizationAffiliationInfoVisible(false)}
            pointerEvents={isTokenizationAffiliationInfoVisible ? 'auto' : 'none'}
            style={[
              styles.tokenizationAffiliationInfoBubble,
              {
                opacity: tokenizationAffiliationInfoBubbleProgress,
                transform: [
                  {
                    translateY: tokenizationAffiliationInfoBubbleProgress.interpolate({
                      inputRange: [0, 1],
                      outputRange: [2, -4]
                    })
                  },
                  {
                    scale: tokenizationAffiliationInfoBubbleProgress.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.96, 1]
                    })
                  }
                ]
              }
            ]}
          >
            <Text style={styles.tokenizationAffiliationInfoText}>
              {TOKENIZATION_AFFILIATION_INFO_TEXT}
            </Text>
            <View
              pointerEvents="none"
              style={styles.tokenizationAffiliationInfoBubbleTail}
            />
          </AnimatedPressable>
        </View>
        <Pressable
          accessibilityLabel="Aggiungi proprietà"
          accessibilityRole="button"
          onPress={openReferralCodesModal}
          style={styles.tokenizationAddPropertyCard}
        >
          <Text accessible={false} style={styles.tokenizationAddPropertyPlus}>
            +
          </Text>
        </Pressable>
        <View
          accessible
          accessibilityLabel="Tokenizzazione"
          accessibilityRole="header"
          style={styles.tokenizationNewLabelContainer}
        >
          {BLACK_OUTLINE_OFFSETS.map(({ x, y }) => (
            <Text
              accessible={false}
              key={`tokenization-new-label-${x}-${y}`}
              adjustsFontSizeToFit
              numberOfLines={1}
              style={[
                styles.defiEmptyCardTitleText,
                styles.tokenizationTitleText,
                styles.defiEmptyCardTitleOutline,
                { transform: [{ translateX: x }, { translateY: y }] }
              ]}
            >
              Tokenizzazione
            </Text>
          ))}
          <MaskedView
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            maskElement={
              <Text
                adjustsFontSizeToFit
                numberOfLines={1}
                style={[
                  styles.defiEmptyCardTitleText,
                  styles.tokenizationTitleText
                ]}
              >
                Tokenizzazione
              </Text>
            }
          >
            <LinearGradient
              colors={['#986515', '#F6D365', '#FFF0A6', '#D4AF37', '#8A5A08']}
              locations={[0, 0.28, 0.5, 0.72, 1]}
              start={{ x: 0, y: 0.7 }}
              end={{ x: 1, y: 0.3 }}
              style={styles.defiEmptyCardTitleGradient}
            >
              <Text
                accessible={false}
                adjustsFontSizeToFit
                numberOfLines={1}
                style={[
                  styles.defiEmptyCardTitleText,
                  styles.tokenizationTitleText,
                  styles.defiEmptyCardTitleTextPlaceholder
                ]}
              >
                Tokenizzazione
              </Text>
              <GoldShine />
            </LinearGradient>
          </MaskedView>
        </View>
        <View
          accessibilityLabel="Contenitore nuova tokenizzazione"
          style={styles.tokenizationNewCardContainer}
        >
          <GoldBorder
            backgroundSource={BLUE_DEFI_IMAGE}
            borderWidth={4}
            style={styles.tokenizationNewCardSurface}
          />
          {!isTokenizationMarketSelectorVisible && (
            <Pressable
              accessibilityHint="Apre la selezione del mercato dell'immobile"
              accessibilityLabel={
                tokenizationMarketCode === ''
                  ? 'Seleziona il mercato del tuo immobile'
                  : `Mercato selezionato ${tokenizationMarketCode}`
              }
              accessibilityRole="button"
              accessibilityState={{ expanded: isTokenizationMarketSelectorVisible }}
              onPress={(event) => {
                event.stopPropagation()
                toggleTokenizationMarketSelector()
              }}
              style={styles.tokenizationMarketPrompt}
            >
              <Text style={styles.tokenizationMarketPromptText}>
                {tokenizationMarketCode === ''
                  ? 'Seleziona il mercato\ndel tuo immobile'
                  : `Mercato: ${tokenizationMarketCode}`}
              </Text>
              <View
                style={[
                  styles.defiMarketDropdownArrow,
                  styles.tokenizationMarketPromptArrow,
                  isTokenizationMarketSelectorVisible &&
                    styles.tokenizationMarketPromptArrowExpanded
                ]}
              >
                <View style={styles.defiMarketDropdownArrowShaft} />
                <View style={styles.defiMarketDropdownArrowLeftWing} />
                <View style={styles.defiMarketDropdownArrowRightWing} />
              </View>
            </Pressable>
          )}
          {!isTokenizationMarketSelectorVisible && (
            <View
              accessibilityLabel="Prenotazione videochiamata"
              style={styles.tokenizationCallBooking}
            >
              <View style={styles.tokenizationCallHeader}>
                <View accessibilityElementsHidden style={styles.tokenizationCallCalendarIcon}>
                  <View style={styles.tokenizationCallCalendarTop} />
                  <Text style={styles.tokenizationCallCalendarDay}>15</Text>
                </View>
                <View style={styles.tokenizationCallHeaderText}>
                  <Text numberOfLines={1} adjustsFontSizeToFit style={styles.tokenizationCallTitle}>
                    Prenota una videochiamata
                  </Text>
                  <Text numberOfLines={1} adjustsFontSizeToFit style={styles.tokenizationCallSubtitle}>
                    Scegli data e ora per parlare con un consulente
                  </Text>
                </View>
              </View>

              <Pressable
                accessibilityHint="Apre il calendario completo"
                accessibilityLabel={
                  tokenizationCallDateLabel == null
                    ? 'Scegli una data'
                    : `Data scelta ${tokenizationCallDateLabel}`
                }
                accessibilityRole="button"
                onPress={openTokenizationCallDatePicker}
                style={[
                  styles.tokenizationCallPickerButton,
                  styles.tokenizationCallDatePickerButton
                ]}
              >
                <View style={styles.tokenizationCallPickerLabelContainer}>
                  <Text style={styles.tokenizationCallFieldLabel}>DATA</Text>
                  <Text
                    style={[
                      styles.tokenizationCallPickerValue,
                      tokenizationCallDateLabel == null &&
                        styles.tokenizationCallPickerPlaceholder
                    ]}
                  >
                    {tokenizationCallDateLabel ?? 'Scegli una data'}
                  </Text>
                </View>
                <Text accessibilityElementsHidden style={styles.tokenizationCallPickerAction}>
                  CALENDARIO ›
                </Text>
              </Pressable>

              <Pressable
                accessibilityHint="Apre l’orologio con selezione al minuto"
                accessibilityLabel={
                  tokenizationCallTimeLabel == null
                    ? 'Scegli un orario'
                    : `Orario scelto ${tokenizationCallTimeLabel}`
                }
                accessibilityRole="button"
                onPress={openTokenizationCallTimePicker}
                style={styles.tokenizationCallPickerButton}
              >
                <View style={styles.tokenizationCallPickerLabelContainer}>
                  <Text style={styles.tokenizationCallFieldLabel}>ORA</Text>
                  <Text
                    style={[
                      styles.tokenizationCallPickerValue,
                      tokenizationCallTimeLabel == null &&
                        styles.tokenizationCallPickerPlaceholder
                    ]}
                  >
                    {tokenizationCallTimeLabel ?? 'Scegli un orario'}
                  </Text>
                </View>
                <Text accessibilityElementsHidden style={styles.tokenizationCallPickerAction}>
                  OROLOGIO ›
                </Text>
              </Pressable>

            </View>
          )}
          <Pressable
            accessibilityHint="Avvia la tokenizzazione con il mercato e la videochiamata selezionati"
            accessibilityLabel="Conferma tokenizzazione"
            accessibilityRole="button"
            accessibilityState={{ disabled: !canExecuteTokenization }}
            disabled={!canExecuteTokenization}
            onPress={handleConfirmTokenizationPress}
            style={[
              styles.defiExecuteButton,
              styles.tokenizationExecuteButton,
              !canExecuteTokenization && styles.defiExecuteButtonDisabled
            ]}
          >
            <Image
              resizeMode="cover"
              source={BLUE_LIGHT_IMAGE}
              style={styles.defiExecuteButtonBackground}
            />
            <View
              pointerEvents="none"
              style={styles.defiExecuteButtonInnerGlow}
            />
            <View style={styles.defiExecuteButtonTextContainer}>
              {BLACK_OUTLINE_OFFSETS.map(({ x, y }) => (
                <Text numberOfLines={1} adjustsFontSizeToFit
                  accessible={false}
                  key={`tokenization-execute-outline-${x}-${y}`}
                  style={[
                    styles.defiExecuteButtonText,
                    styles.defiExecuteButtonTextOutline,
                    { transform: [{ translateX: x }, { translateY: y }] }
                  ]}
                >
                  Conferma
                </Text>
              ))}
              <Text numberOfLines={1} adjustsFontSizeToFit style={styles.defiExecuteButtonText}>Conferma</Text>
            </View>
          </Pressable>
          {!!tokenizationContactError && <Text accessibilityLiveRegion="polite" style={styles.tokenizationContactError}>{tokenizationContactError}</Text>}
          {isTokenizationMarketSelectorVisible && (
              <Pressable
                accessible={false}
                onPress={(event) => event.stopPropagation()}
                style={styles.tokenizationMarketSelector}
              >
                <View style={styles.defiMarketFilterList}>
                  {DEFI_MARKET_FILTERS.map((filter) => {
                    const isSelected = selectedTokenizationMarketFilter === filter.id

                    return (
                      <View
                        accessibilityLabel={filter.label}
                        accessibilityState={{ selected: isSelected }}
                        key={`tokenization-${filter.id}`}
                        style={[
                          styles.defiMarketFilterButton,
                          isSelected && styles.defiMarketFilterButtonSelected
                        ]}
                      >
                        {isSelected && (
                          <Image
                            source={BLUE_LIGHT_IMAGE}
                            style={styles.defiMarketSelectedBackground}
                          />
                        )}
                        <Text numberOfLines={1} adjustsFontSizeToFit
                          style={[
                            styles.defiMarketFilterButtonText,
                            isSelected && styles.defiMarketFilterButtonTextSelected
                          ]}
                        >
                          {filter.label}
                        </Text>
                      </View>
                    )
                  })}
                </View>
                {selectedTokenizationMarketFilter === 'country' && (
                  <View style={styles.defiMarketCountryList}>
                    {DEFI_MARKET_COUNTRIES.map((country) => {
                      const isSelected = selectedTokenizationMarketCountry === country.id

                      return (
                        <Pressable
                          accessibilityLabel={country.label}
                          accessibilityRole="button"
                          accessibilityState={{
                            disabled: !country.enabled,
                            selected: isSelected
                          }}
                          disabled={!country.enabled}
                          key={`tokenization-${country.id}`}
                          onPress={(event) => {
                            event.stopPropagation()
                            setSelectedTokenizationMarketCountry(country.id)
                            setSelectedTokenizationMarketPlace(null)
                            setSelectedTokenizationMarketCategory(null)
                            setTokenizationMarketCode('')
                          }}
                          style={[
                            styles.defiMarketCountryButton,
                            !country.enabled && styles.defiMarketCountryButtonDisabled,
                            isSelected && styles.defiMarketCountryButtonSelected
                          ]}
                        >
                          {isSelected && (
                            <Image
                              source={BLUE_LIGHT_IMAGE}
                              style={styles.defiMarketSelectedBackground}
                            />
                          )}
                          <Text numberOfLines={1} adjustsFontSizeToFit
                            style={[
                              styles.defiMarketCountryButtonText,
                              !country.enabled && styles.defiMarketCountryButtonTextDisabled,
                              isSelected && styles.defiMarketCountryButtonTextSelected
                            ]}
                          >
                            {country.label}
                          </Text>
                        </Pressable>
                      )
                    })}
                  </View>
                )}
                {selectedTokenizationMarketFilter === 'place' && (
                  <ScrollView
                    contentContainerStyle={[
                      styles.defiMarketPlaceListContent,
                      selectedTokenizationMarketCountry !== 'italy' &&
                        styles.defiMarketPlaceListContentCentered
                    ]}
                    decelerationRate={0.9}
                    overScrollMode="never"
                    style={styles.defiMarketPlaceList}
                  >
                    {DEFI_MARKET_PLACES.filter(
                      (place) => place.countryId === selectedTokenizationMarketCountry
                    ).map((place) => {
                      const isSelected = selectedTokenizationMarketPlace === place.id

                      return (
                        <Pressable
                          accessibilityLabel={place.label}
                          accessibilityRole="button"
                          accessibilityState={{ selected: isSelected }}
                          key={`tokenization-${place.id}`}
                          onPress={(event) => {
                            event.stopPropagation()
                            setSelectedTokenizationMarketPlace(place.id)
                          }}
                          style={[
                            styles.defiMarketCountryButton,
                            styles.defiMarketPlaceButton,
                            isSelected && styles.defiMarketCountryButtonSelected
                          ]}
                        >
                          {isSelected && (
                            <Image
                              source={BLUE_LIGHT_IMAGE}
                              style={styles.defiMarketSelectedBackground}
                            />
                          )}
                          <Text numberOfLines={1} adjustsFontSizeToFit
                            style={[
                              styles.defiMarketCountryButtonText,
                              styles.defiMarketPlaceButtonText,
                              isSelected && styles.defiMarketCountryButtonTextSelected
                            ]}
                          >
                            {place.label}
                          </Text>
                        </Pressable>
                      )
                    })}
                  </ScrollView>
                )}
                {selectedTokenizationMarketFilter === 'category' && (
                  <View style={styles.defiMarketCategoryList}>
                    {DEFI_MARKET_CATEGORIES.map((category) => {
                      const isSelected =
                        selectedTokenizationMarketCategory === category.id

                      return (
                        <Pressable
                          accessibilityLabel={category.label}
                          accessibilityRole="button"
                          accessibilityState={{ selected: isSelected }}
                          key={`tokenization-${category.id}`}
                          onPress={(event) => {
                            event.stopPropagation()
                            setSelectedTokenizationMarketCategory(category.id)
                            const placeCode = DEFI_MARKET_PLACES.find(
                              (place) => place.id === selectedTokenizationMarketPlace
                            )?.code
                            const countryCode = DEFI_MARKET_COUNTRIES.find(
                              (country) => country.id === selectedTokenizationMarketCountry
                            )?.code

                            if (countryCode != null && placeCode != null) {
                              setTokenizationMarketCode(
                                `${countryCode}${placeCode}${category.code}`
                              )
                            }
                            setIsTokenizationMarketSelectorVisible(false)
                          }}
                          style={[
                            styles.defiMarketCountryButton,
                            styles.defiMarketCategoryButton,
                            isSelected && styles.defiMarketCountryButtonSelected
                          ]}
                        >
                          {isSelected && (
                            <Image
                              source={BLUE_LIGHT_IMAGE}
                              style={styles.defiMarketSelectedBackground}
                            />
                          )}
                          <Text numberOfLines={1} adjustsFontSizeToFit
                            style={[
                              styles.defiMarketCountryButtonText,
                              styles.defiMarketCategoryButtonText,
                              isSelected && styles.defiMarketCountryButtonTextSelected
                            ]}
                          >
                            {category.label}
                          </Text>
                        </Pressable>
                      )
                    })}
                  </View>
                )}
                <Pressable
                  accessibilityLabel="Passaggio successivo"
                  accessibilityRole="button"
                  accessibilityState={{
                    disabled: !canAdvanceTokenizationMarketFilter
                  }}
                  disabled={!canAdvanceTokenizationMarketFilter}
                  onPress={(event) => {
                    event.stopPropagation()
                    setSelectedTokenizationMarketFilter((currentFilter) => {
                      const currentIndex = DEFI_MARKET_FILTERS.findIndex(
                        (filter) => filter.id === currentFilter
                      )
                      const nextIndex = Math.min(
                        currentIndex + 1,
                        DEFI_MARKET_FILTERS.length - 1
                      )

                      return DEFI_MARKET_FILTERS[nextIndex]?.id ?? 'country'
                    })
                  }}
                  style={[
                    styles.defiMarketNextButton,
                    !canAdvanceTokenizationMarketFilter &&
                      styles.defiMarketNextButtonDisabled
                  ]}
                >
                  <View style={styles.defiMarketNextArrow}>
                    <View style={styles.defiMarketNextArrowShaft} />
                    <View style={styles.defiMarketNextArrowUpperWing} />
                    <View style={styles.defiMarketNextArrowLowerWing} />
                  </View>
                </Pressable>
              </Pressable>
          )}
        </View>
        </ScrollView>
        <Modal
          animationType="fade"
          navigationBarTranslucent
          onRequestClose={closeReferralCodesModal}
          statusBarTranslucent
          transparent
          visible={isReferralCodesModalVisible}
        >
          <View style={styles.referralCodesModalBackdrop}>
            <View style={[styles.referralCodesModalPanel, styles.referralCodeCompactPanel]}>
              <Image
                accessible={false}
                fadeDuration={0}
                resizeMode="cover"
                source={BLUE_DEFI_IMAGE}
                style={[StyleSheet.absoluteFill, styles.referralCodesModalBackgroundImage]}
              />
              <MaskedView
                pointerEvents="none"
                style={StyleSheet.absoluteFill}
                maskElement={<View style={styles.referralCodesModalBorderMask} />}
              >
                <LinearGradient
                  colors={[
                    '#b47b20',
                    '#d4af37',
                    '#f3df8f',
                    '#c49618',
                    '#f6d365',
                    '#aa7418'
                  ]}
                  locations={[0, 0.25, 0.48, 0.66, 0.82, 1]}
                  start={{ x: 0, y: 0.7 }}
                  end={{ x: 1, y: 0.3 }}
                  style={StyleSheet.absoluteFill}
                />
              </MaskedView>
              <View style={styles.referralCodesModalHeader}>
                <View
                  accessible
                  accessibilityLabel="Codice di invito"
                  accessibilityRole="header"
                >
                  {REFERRAL_TITLE_OUTLINE_OFFSETS.map(({ x, y }) => (
                    <Text numberOfLines={1} adjustsFontSizeToFit
                      accessible={false}
                      key={`referral-modal-title-${x}-${y}`}
                      style={[
                        styles.referralCodesModalTitle,
                        styles.defiEmptyCardTitleOutline,
                        { transform: [{ translateX: x }, { translateY: y }] }
                      ]}
                    >
                      Codice di invito
                    </Text>
                  ))}
                  <MaskedView
                    maskElement={
                      <Text numberOfLines={1} adjustsFontSizeToFit style={styles.referralCodesModalTitle}>
                        Codice di invito
                      </Text>
                    }
                  >
                    <LinearGradient
                      colors={['#B07A20', '#F6D365', '#FFF0A6', '#D4AF37', '#A06F18']}
                      locations={[0, 0.28, 0.5, 0.72, 1]}
                      start={{ x: 0, y: 0.7 }}
                      end={{ x: 1, y: 0.3 }}
                      style={styles.defiEmptyCardTitleGradient}
                    >
                      <Text numberOfLines={1} adjustsFontSizeToFit
                        accessible={false}
                        style={[
                          styles.referralCodesModalTitle,
                          styles.referralCodesModalTitlePlaceholder
                        ]}
                      >
                        Codice di invito
                      </Text>
                    </LinearGradient>
                  </MaskedView>
                </View>
              </View>
              <Pressable
                accessibilityLabel="Chiudi codice di invito"
                accessibilityRole="button"
                onPress={closeReferralCodesModal}
                style={styles.referralCodesModalCloseButton}
              >
                <Text style={styles.referralCodesModalCloseText}>×</Text>
              </Pressable>
              <Text style={styles.referralCodeDescription}>
                La persona invitata dovrà inserire questo codice durante la creazione del wallet.
              </Text>
              <View style={styles.referralCodesList}>
                {visibleReferralCodes.length === 0 && <Text style={styles.referralCodeDescription}>
                  Attendi che l’indirizzo Ethereum del tuo wallet sia disponibile.
                </Text>}
                {visibleReferralCodes.map((code) => (
                  <View key={code} style={styles.referralCodeRow}>
                    <View style={styles.referralCodeContent}>
                      <Text style={styles.referralCodeLabel}>
                        INVITO
                      </Text>
                      <Text selectable accessibilityLabel={code} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}
                        style={styles.referralCodeText}>{code.slice(0, 6)}...{code.slice(-4)}</Text>
                    </View>
                    <Pressable
                      accessibilityLabel={`Copia codice ${code}`}
                      accessibilityRole="button"
                      disabled={copiedReferralCode != null}
                      onPress={() => void copyReferralCode(code)}
                      style={({ pressed }) => [
                        styles.referralCodeCopyButton,
                        copiedReferralCode === code && styles.referralCodeCopyButtonCopied,
                        pressed && styles.referralCodeCopyButtonPressed
                      ]}
                    >
                      <LinearGradient
                        colors={copiedReferralCode === code
                          ? ['#16754A', '#0D5937', '#073C27']
                          : ['#0AAEE0', '#0767BC', '#063F88']}
                        locations={[0, 0.52, 1]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.referralCodeCopyButtonGradient}
                      >
                        {copiedReferralCode !== code && (
                          <View
                            accessible={false}
                            style={styles.referralCodeCopyIcon}
                          >
                            <View style={styles.referralCodeCopyIconBack} />
                            <View style={styles.referralCodeCopyIconFront} />
                          </View>
                        )}
                        <Text numberOfLines={1} adjustsFontSizeToFit
                          style={[
                            styles.referralCodeCopyButtonText,
                            copiedReferralCode !== code &&
                              styles.referralCodeCopyButtonTextOutline,
                            copiedReferralCode === code &&
                              styles.referralCodeCopyButtonTextCopied
                          ]}
                        >
                          {copiedReferralCode === code ? '✓ COPIATO' : 'COPIA'}
                        </Text>
                      </LinearGradient>
                    </Pressable>
                  </View>
                ))}
              </View>
              <View style={styles.referralCopyFeedbackSlot}>
                {copiedReferralCode != null && (
                  <Text
                    accessibilityLiveRegion="polite"
                    style={styles.referralCopyFeedbackText}
                  >
                    ✓ Codice {copiedReferralCode} copiato
                  </Text>
                )}
              </View>
            </View>
          </View>
        </Modal>
      </Animated.View>

      <View
        accessibilityLabel="Navigazione sezioni"
        style={[styles.bottomBar, {
          bottom: -navigation.bottom / 2 - Math.min(4, navigation.bottom / 2),
          left: -navigation.left,
          right: -navigation.right
        }]}
      >
        {SECTIONS.map((section, index) => {
          const isSelected = selectedSection === index

          return (
            <Pressable
              accessibilityLabel={`Sezione ${section}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: isSelected }}
              disabled={isSectionTransitioning}
              key={section}
              onPress={() => selectSection(index)}
              style={styles.bottomBarItem}
            >
              {index === 0
                ? (
                    <View style={styles.bottomBitcoinIcon}>
                      <Image
                        fadeDuration={0}
                        source={BOTTOM_BTC_ICON}
                        style={[
                          styles.bottomBitcoinIconLayer,
                          { opacity: isSelected ? 0 : 1 }
                        ]}
                      />
                      <Image
                        fadeDuration={0}
                        source={BOTTOM_BTC_GOLD_ICON}
                        style={[
                          styles.bottomBitcoinIconLayer,
                          styles.bottomBitcoinGoldIconLayer,
                          { opacity: isSelected ? 1 : 0 }
                        ]}
                      />
                    </View>
                  )
                : index === 1
                  ? (
                      <View style={styles.bottomDefiIcon}>
                        <Image
                          fadeDuration={0}
                          source={BOTTOM_DEFI_ICON}
                          style={[
                            styles.bottomDefiIconLayer,
                            { opacity: isSelected ? 0 : 1 }
                          ]}
                        />
                        <Image
                          fadeDuration={0}
                          source={BOTTOM_DEFI_GOLD_ICON}
                          style={[
                            styles.bottomDefiIconLayer,
                            { opacity: isSelected ? 1 : 0 }
                          ]}
                        />
                      </View>
                    )
                  : index === 2
                    ? (
                      <View style={styles.bottomAiIcon}>
                        <Image
                          fadeDuration={0}
                          source={BOTTOM_AI_ICON}
                          style={[
                            styles.bottomAiIconLayer,
                            { opacity: isSelected ? 0 : 1 }
                          ]}
                        />
                        <Image
                          fadeDuration={0}
                          source={BOTTOM_AI_GOLD_ICON}
                          style={[
                            styles.bottomAiIconLayer,
                            { opacity: isSelected ? 1 : 0 }
                          ]}
                        />
                      </View>
                      )
                    : (
                        <View style={styles.bottomTokenizationIcon}>
                          <Image
                            fadeDuration={0}
                            source={BOTTOM_TOKENIZATION_GOLD_ICON}
                            style={styles.bottomTokenizationIconLayer}
                          />
                          <Image
                            fadeDuration={0}
                            source={BOTTOM_TOKENIZATION_ICON}
                            style={[
                              styles.bottomTokenizationIconLayer,
                              { opacity: isSelected ? 0 : 1 }
                            ]}
                          />
                        </View>
                      )}
            </Pressable>
          )
        })}
      </View>
      </View>
    </ImageBackground>
  )
}



const styles = StyleSheet.create({
  screen: {
    flex: 1
  },
  swapScreen: {
    flex: 1,
    backgroundColor: '#010020'
  },
  swapNightOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(1, 0, 32, 0.66)'
  },
  swapHeader: {
    height: 112,
    paddingTop: 42,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  swapBackButton: {
    flexShrink: 0,
    minWidth: 44,
    minHeight: 44,
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(88, 191, 255, 0.72)',
    borderRadius: 24,
    backgroundColor: 'rgba(25, 115, 250, 0.45)'
  },
  swapBackArrow: {
    width: 14,
    height: 14,
    borderLeftWidth: 2.5,
    borderBottomWidth: 2.5,
    borderColor: '#FFFFFF',
    transform: [{ rotate: '45deg' }]
  },
  swapTitle: {
    flex: 1,
    minWidth: 0,
    textAlign: 'center',
    color: '#FFFFFF',
    fontFamily: 'serif',
    fontSize: 48,
    fontWeight: '900',
    textShadowColor: 'rgba(0, 191, 255, 0.82)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 8
  },
  swapScreenTitle: {
    fontSize: 54,
    transform: [{ translateY: -3 }]
  },
  euroTradeContent: {
    paddingHorizontal: 24,
    paddingTop: 44,
    paddingBottom: 48,
    gap: 22
  },
  euroTradeCard: {
    padding: 20,
    gap: 14,
    borderWidth: 1.5,
    borderColor: 'rgba(88, 191, 255, 0.72)',
    borderRadius: 24,
    backgroundColor: 'rgba(9, 34, 92, 0.88)'
  },
  euroTradeHeading: { color: '#FFFFFF', fontSize: 22, fontWeight: '700' },
  euroTradeAsset: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 66,
    paddingHorizontal: 14,
    gap: 14,
    borderWidth: 1,
    borderColor: 'rgba(88, 191, 255, 0.35)',
    borderRadius: 16,
    backgroundColor: 'rgba(1, 0, 32, 0.35)'
  },
  euroTradeAssetSelected: { borderColor: '#58BFFF', backgroundColor: '#124D94' },
  euroTradeAssetIcon: { width: 40, height: 40, resizeMode: 'contain' },
  euroTradeBitcoinIcon: { width: 68, height: 68, transform: [{ translateX: -12 }] },
  euroTradeAssetName: { flex: 1, color: '#FFFFFF', fontSize: 22, fontWeight: '700' },
  euroTradeBitcoinName: { transform: [{ translateX: -28 }] },
  euroTradeRadio: {
    width: 22, height: 22, borderRadius: 11, borderWidth: 2,
    borderColor: '#79DFFF', alignItems: 'center', justifyContent: 'center'
  },
  euroTradeRadioSelected: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#79DFFF' },
  euroTradeHint: { color: '#AFCBE7', fontSize: 14 },
  euroTradeError: { color: '#FFB5B5' },
  euroTradeProceed: { borderRadius: 18, overflow: 'hidden' },
  euroTradeProceedGradient: { minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  euroActionTitle: {
    flex: 1,
    paddingHorizontal: 8,
    fontSize: 54,
    textAlign: 'center'
  },
  swapHeaderSpacer: {
    flexShrink: 0,
    minWidth: 44,
    width: 48
  },
  sendContent: {
    flexGrow: 1,
    paddingTop: 7,
    paddingHorizontal: 22,
    paddingBottom: 40
  },
  sendBackButton: {
    transform: [{ translateY: -6 }]
  },
  sendTitle: {
    transform: [{ translateY: -6 }]
  },
  sendAssetPrompt: {
    transform: [{ translateY: 6 }],
    color: '#FFFFFF',
    fontSize: 25,
    fontWeight: '800',
    textAlign: 'center',
    textShadowColor: 'rgba(0, 191, 255, 0.82)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 7
  },
  sendAssetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 14,
    marginTop: 22
  },
  sendAssetOption: {
    width: '47.5%',
    minHeight: 154,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 10,
    borderWidth: 1.5,
    borderColor: '#58BFFF',
    borderRadius: 22,
    backgroundColor: 'rgba(9, 34, 92, 0.9)',
    shadowColor: '#00BFFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.38,
    shadowRadius: 9,
    elevation: 5
  },
  sendAssetOptionSelected: {
    borderColor: '#39FF14',
    backgroundColor: 'rgba(8, 86, 104, 0.94)',
    shadowColor: '#39FF14',
    shadowOpacity: 0.58,
    elevation: 8
  },
  sendAssetOptionPressed: {
    opacity: 0.84,
    transform: [{ scale: 0.98 }]
  },
  sendAssetIcon: {
    width: 64,
    height: 64,
    resizeMode: 'contain'
  },
  sendAssetIconBitcoin: {
    transform: [{ scale: 1.45 }]
  },
  sendAssetName: {
    marginTop: 12,
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center'
  },
  sendAssetSelectionIndicator: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(119, 213, 255, 0.82)',
    borderRadius: 12,
    backgroundColor: 'rgba(1, 0, 32, 0.72)'
  },
  sendAssetSelectionIndicatorSelected: {
    borderColor: '#39FF14',
    backgroundColor: '#087F5B'
  },
  sendAssetCheckmark: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '900',
    lineHeight: 19
  },
  sendNetworkSelector: {
    marginTop: 26,
    paddingVertical: 18,
    paddingHorizontal: 16,
    borderWidth: 1.5,
    borderColor: '#58BFFF',
    borderRadius: 20,
    backgroundColor: 'rgba(9, 34, 92, 0.92)',
    shadowColor: '#00BFFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 9,
    elevation: 6
  },
  sendRealEstateSelector: {
    marginTop: 38
  },
  sendAddressCard: {
    minHeight: 316,
    marginTop: 30,
    paddingVertical: 18,
    paddingHorizontal: 18,
    borderWidth: 1.5,
    borderColor: '#58BFFF',
    borderRadius: 20,
    backgroundColor: 'rgba(9, 34, 92, 0.92)',
    shadowColor: '#00BFFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 9,
    elevation: 6
  },
  sendAddressTitle: {
    marginTop: 30,
    color: '#DDF7FF',
    fontSize: 16.5,
    fontWeight: '800',
    lineHeight: 23,
    textAlign: 'center'
  },
  sendAddressInput: {
    height: 48,
    marginTop: 7,
    paddingVertical: 0,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: 'rgba(88, 191, 255, 0.72)',
    borderRadius: 12,
    backgroundColor: 'rgba(1, 0, 32, 0.58)',
    color: '#FFFFFF',
    fontFamily: 'monospace',
    fontSize: 15
  },
  sendAmountLabel: {
    color: '#DDF7FF',
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center'
  },
  sendAmountField: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    paddingRight: 14,
    borderWidth: 1,
    borderColor: 'rgba(88, 191, 255, 0.72)',
    borderRadius: 12,
    backgroundColor: 'rgba(1, 0, 32, 0.58)'
  },
  sendAvailableBalance: {
    marginTop: 14,
    marginLeft: 8,
    color: 'rgba(221, 247, 255, 0.76)',
    fontSize: 13,
    textAlign: 'left'
  },
  sendAmountInput: {
    height: '100%',
    flex: 1,
    paddingVertical: 0,
    paddingHorizontal: 14,
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700'
  },
  sendAmountUnit: {
    marginLeft: 10,
    color: '#79DFFF',
    fontSize: 15,
    fontWeight: '900'
  },
  sendNetworkNotice: {
    marginTop: 6,
    color: 'rgba(221, 247, 255, 0.76)',
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center'
  },
  sendNetworkNoticeName: {
    color: '#79DFFF',
    fontWeight: '900'
  },
  sendSubmitButton: {
    width: '84%',
    height: 48,
    alignSelf: 'center',
    marginTop: 30,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: '#58BFFF',
    borderRadius: 18,
    shadowColor: '#00BFFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.58,
    shadowRadius: 9,
    elevation: 7
  },
  sendSubmitButtonPressed: {
    opacity: 0.84,
    transform: [{ scale: 0.985 }]
  },
  sendSubmitButtonDisabled: {
    opacity: 0.4
  },
  sendResultContainer: {
    padding: 0,
    paddingHorizontal: 0,
    paddingVertical: 0,
    marginHorizontal: -2,
    borderWidth: 0,
    backgroundColor: 'transparent',
    shadowOpacity: 0,
    elevation: 0
  },
  sendEstimatedFee: {
    alignSelf: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: 10,
    rowGap: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(121, 223, 255, 0.08)'
  },
  sendEstimatedFeeLabel: {
    color: '#B6CFEB',
    fontSize: 14
  },
  sendEstimatedFeeValue: {
    color: '#79DFFF',
    fontSize: 16,
    fontWeight: '700'
  },
  sendTransactionMessage: {
    marginTop: 14,
    color: '#DDF7FF',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center'
  },
  sendSubmitButtonGradient: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  sendSubmitButtonText: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '900'
  },
  receiveScrollContent: {
    paddingBottom: 40
  },
  receiveContent: {
    paddingTop: 26,
    paddingHorizontal: 22
  },
  swapContent: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingBottom: 48,
    paddingTop: 98
  },
  swapResultContent: {
    paddingTop: 26
  },
  swapPanel: {
    marginTop: -36,
    borderWidth: 1.5,
    borderColor: '#58BFFF',
    borderRadius: 22,
    backgroundColor: 'rgba(9, 34, 92, 0.9)',
    shadowColor: '#00BFFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 6
  },
  swapAssetCard: {
    minHeight: 190,
    padding: 18,
    zIndex: 2
  },
  swapPanelExpanded: {
    elevation: 24,
    zIndex: 30
  },
  swapAssetCardFrom: {
    zIndex: 4
  },
  swapAssetCardTo: {
    paddingTop: 0,
    zIndex: 2
  },
  swapAssetCardExpanded: {
    elevation: 20,
    zIndex: 20
  },
  swapCardLabel: {
    marginBottom: 10,
    color: '#B9D9FF',
    fontSize: 15,
    fontWeight: '700',
    textTransform: 'uppercase'
  },
  swapAssetSelectorButton: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center'
  },
  swapAssetIcon: {
    width: 46,
    height: 46,
    resizeMode: 'contain'
  },
  swapAssetIconBitcoin: {
    transform: [{ scale: 1.76 }]
  },
  swapAssetNameContainer: {
    flex: 1,
    marginLeft: 10
  },
  swapAssetName: {
    color: '#FFFFFF',
    fontSize: 25,
    fontWeight: '800'
  },
  swapAssetCategoryName: {
    marginTop: 1,
    color: '#79DFFF',
    fontSize: 12,
    fontWeight: '700'
  },
  swapSelectorArrowButton: {
    width: 44,
    height: 44,
    padding: 2,
    borderWidth: 1.5,
    borderColor: '#77D5FF',
    borderRadius: 22,
    backgroundColor: 'rgba(0, 191, 255, 0.18)',
    shadowColor: '#00BFFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 9,
    elevation: 7
  },
  swapSelectorArrowButtonExpanded: {
    borderColor: '#BCEEFF',
    shadowOpacity: 1,
    shadowRadius: 12,
    elevation: 9
  },
  swapSelectorArrowGradient: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 19
  },
  swapSelectorArrowInnerRing: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderWidth: 1,
    borderColor: 'rgba(221, 247, 255, 0.32)',
    borderRadius: 19
  },
  swapSelectorArrowHighlight: {
    position: 'absolute',
    top: 4,
    left: 9,
    width: 18,
    height: 5,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    transform: [{ rotate: '-12deg' }]
  },
  swapSelectorArrow: {
    position: 'relative',
    width: 22,
    height: 25
  },
  swapSelectorArrowShaft: {
    position: 'absolute',
    top: 2,
    left: 9.5,
    width: 3,
    height: 17,
    borderRadius: 1.5,
    backgroundColor: '#FFFFFF',
    boxShadow: '0 0 5px rgba(221, 247, 255, 0.95)'
  },
  swapSelectorArrowLeftWing: {
    position: 'absolute',
    bottom: 4,
    left: 1,
    width: 11,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: '#FFFFFF',
    transformOrigin: 'right center',
    transform: [{ rotate: '45deg' }],
    boxShadow: '0 0 5px rgba(221, 247, 255, 0.95)'
  },
  swapSelectorArrowRightWing: {
    position: 'absolute',
    right: 1,
    bottom: 4,
    width: 11,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: '#FFFFFF',
    transformOrigin: 'left center',
    transform: [{ rotate: '-45deg' }],
    boxShadow: '0 0 5px rgba(221, 247, 255, 0.95)'
  },
  swapBalance: {
    marginTop: 8,
    color: 'rgba(221, 247, 255, 0.72)',
    fontSize: 13
  },
  swapAmountInput: {
    height: 48,
    marginTop: 10,
    paddingVertical: 0,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: 'rgba(88, 191, 255, 0.72)',
    borderRadius: 12,
    backgroundColor: 'rgba(1, 0, 32, 0.58)',
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '700'
  },
  swapResult: {
    minHeight: 48,
    marginTop: 16,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: 'rgba(88, 191, 255, 0.42)',
    borderRadius: 12,
    backgroundColor: 'rgba(1, 0, 32, 0.4)',
    color: 'rgba(221, 247, 255, 0.72)',
    fontSize: 28,
    includeFontPadding: false,
    textAlignVertical: 'center'
  },
  swapEuroValue: {
    minHeight: 20,
    marginTop: 4,
    paddingHorizontal: 12,
    color: 'rgba(221, 247, 255, 0.72)',
    fontSize: 16,
    includeFontPadding: false,
    textAlign: 'right'
  },
  swapPriceImpact: {
    marginTop: 7,
    color: 'rgba(221, 247, 255, 0.72)',
    fontSize: 15,
    fontWeight: '600'
  },
  swapDelta: {
    marginTop: 7,
    height: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  swapDeltaText: {
    color: 'rgba(221, 247, 255, 0.72)',
    fontSize: 15,
    fontWeight: '600'
  },
  swapDeltaValue: {
    transform: [{ translateY: -2 }]
  },
  swapDeltaArrow: {
    fontSize: 19,
    lineHeight: 18,
    includeFontPadding: false,
    marginHorizontal: -2,
    transform: [{ translateY: -4 }]
  },
  swapAssetMenu: {
    position: 'absolute',
    top: 78,
    right: 16,
    left: 16,
    padding: 6,
    borderWidth: 1,
    borderColor: '#58BFFF',
    borderRadius: 14,
    backgroundColor: '#071844',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 12,
    zIndex: 8
  },
  swapAssetMenuItem: {
    height: 48,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10
  },
  swapNetworkMenu: {
    paddingVertical: 10,
    paddingHorizontal: 8
  },
  swapNetworkMenuTitle: {
    color: '#DDF7FF',
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center'
  },
  swapNetworkMenuHint: {
    marginTop: 3,
    color: 'rgba(221, 247, 255, 0.72)',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center'
  },
  swapNetworkOptions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10
  },
  swapNetworkOption: {
    minHeight: 52,
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: '#58BFFF',
    borderRadius: 12,
    backgroundColor: 'rgba(8, 91, 171, 0.72)'
  },
  swapNetworkOptionPressed: {
    opacity: 0.78
  },
  swapNetworkOptionSelected: {
    borderWidth: 2,
    borderColor: '#A5ECFF',
    backgroundColor: 'rgba(16, 130, 230, 0.95)'
  },
  swapNetworkOptionText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'center'
  },
  swapNetworkOptionStatus: {
    marginTop: 3,
    color: '#B9FFAE',
    fontSize: 10,
    fontWeight: '900',
    textAlign: 'center'
  },
  swapMarketMenu: {
    height: 220,
    overflow: 'hidden',
    borderRadius: 8
  },
  swapMarketSelectionStable: {
    backgroundColor: '#071844'
  },
  swapRealEstateModeMenu: {
    height: 'auto',
    minHeight: 220,
    paddingTop: 9,
    paddingHorizontal: 10,
    paddingBottom: 10
  },
  swapRealEstateModeEyebrow: {
    color: '#79DFFF',
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 2.1,
    textAlign: 'center'
  },
  swapRealEstateModeTitle: {
    marginTop: 2,
    marginBottom: 8,
    color: '#DDF7FF',
    fontFamily: 'serif',
    fontSize: 20,
    fontWeight: '900',
    textAlign: 'center'
  },
  swapRealEstateModeOptions: {
    flexDirection: 'row',
    gap: 10
  },
  swapRealEstateModeCard: {
    flex: 1,
    overflow: 'hidden',
    borderWidth: 1.25,
    borderColor: '#58BFFF',
    borderRadius: 15,
    backgroundColor: '#07336D',
    shadowColor: '#00BFFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.52,
    shadowRadius: 7,
    elevation: 7
  },
  swapRealEstateModeCardPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.97 }]
  },
  swapRealEstateModeCardGradient: {
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 9,
    paddingBottom: 24,
    paddingHorizontal: 6
  },
  swapRealEstateModeIconHalo: {
    width: 58,
    height: 58,
    marginBottom: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(121, 223, 255, 0.64)',
    borderRadius: 29,
    backgroundColor: 'rgba(1, 0, 32, 0.42)',
    boxShadow: '0 0 9px rgba(0, 191, 255, 0.72)'
  },
  swapRealEstateFundsIcon: {
    width: 48,
    height: 48,
    resizeMode: 'contain'
  },
  swapRealEstateModeButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '900',
    textAlign: 'center'
  },
  swapRealEstateModeCaption: {
    marginTop: 1,
    color: '#A9DFFF',
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center'
  },
  swapRealEstateModeCardArrow: {
    position: 'absolute',
    right: 7,
    bottom: 0,
    color: '#79DFFF',
    fontSize: 25,
    fontWeight: '700'
  },
  swapRealEstateHouseIcon: {
    position: 'relative',
    width: 42,
    height: 42
  },
  swapRealEstateHouseRoof: {
    position: 'absolute',
    top: 3,
    left: 8,
    width: 27,
    height: 27,
    borderTopWidth: 3,
    borderLeftWidth: 3,
    borderColor: '#DDF7FF',
    transform: [{ rotate: '45deg' }]
  },
  swapRealEstateHouseBody: {
    position: 'absolute',
    right: 7,
    bottom: 2,
    left: 7,
    height: 24,
    alignItems: 'center',
    justifyContent: 'flex-end',
    borderWidth: 3,
    borderColor: '#DDF7FF',
    backgroundColor: '#0A4D94'
  },
  swapRealEstateHouseDoor: {
    width: 8,
    height: 13,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
    backgroundColor: '#79DFFF'
  },
  swapPropertyAddressMenu: {
    height: 192,
    justifyContent: 'center',
    paddingHorizontal: 14,
    gap: 13
  },
  swapPropertyAddressTitle: {
    color: '#DDF7FF',
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
    transform: [{ translateY: -3 }]
  },
  swapPropertyAddressInput: {
    height: 50,
    paddingHorizontal: 12,
    borderWidth: 1.5,
    borderColor: '#58BFFF',
    borderRadius: 10,
    backgroundColor: 'rgba(1, 0, 32, 0.72)',
    color: '#FFFFFF',
    fontSize: 15
  },
  swapPropertyAddressConfirmButton: {
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: '#0874D1'
  },
  swapPropertyAddressConfirmButtonDisabled: {
    opacity: 0.38
  },
  swapPropertyAddressConfirmButtonText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800'
  },
  swapAssetMenuIcon: {
    width: 34,
    height: 34,
    resizeMode: 'contain'
  },
  swapAssetMenuIconBitcoin: {
    transform: [{ scale: 1.76 }]
  },
  swapAssetMenuIconRealEstate: {
    transform: [{ scale: 1.12 }]
  },
  swapAssetMenuText: {
    marginLeft: 10,
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700'
  },
  swapDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    gap: 14,
    zIndex: 6
  },
  swapDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: 'rgba(88, 191, 255, 0.35)'
  },
  swapInvertButton: {
    alignSelf: 'center',
    width: 76,
    height: 76,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#58BFFF',
    borderRadius: 38,
    backgroundColor: '#0758A7',
    shadowColor: '#00BFFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.65,
    shadowRadius: 7,
    elevation: 10,
    zIndex: 6
  },
  swapInvertButtonIcon: {
    width: 48,
    height: 48,
    resizeMode: 'contain'
  },
  swapQuoteSpacer: {
    height: 17,
    marginTop: 18,
  },
  swapQuoteDetails: {
    marginTop: 0
  },
  swapQuoteDetailsWithPreview: {
    marginTop: 24
  },
  swapFooter: {
    paddingTop: 0,
    zIndex: 1
  },
  swapValidationMessage: {
    height: 38,
    paddingTop: 7,
    color: '#F6D365',
    fontSize: 22,
    fontWeight: '700',
    lineHeight: 27,
    textAlign: 'center',
    transform: [{ translateY: -20 }]
  },
  swapValidationMessageSuccess: {
    color: '#39FF14',
    textShadowColor: 'rgba(57, 255, 20, 0.72)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 6
  },
  swapValidationMessageError: {
    color: '#FF073A',
    textShadowColor: 'rgba(255, 7, 58, 0.72)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 6
  },
  swapSubmitButton: {
    marginTop: 16,
    marginBottom: 10,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#72CFFF',
    shadowColor: '#009DFF',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 14,
    elevation: 8
  },
  swapSubmitButtonWithoutPreview: {
    marginTop: -8
  },
  swapSubmitButtonWithPreview: {
    marginTop: 8
  },
  swapSubmitButtonPressed: {
    transform: [{ scale: 0.98 }]
  },
  swapSubmitButtonDisabled: {
    opacity: 0.4,
    shadowOpacity: 0,
    elevation: 0
  },
  swapSubmitButtonGradient: {
    minHeight: 76,
    paddingVertical: 22,
    paddingHorizontal: 24,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center'
  },
  swapSubmitButtonText: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '700',
    textAlign: 'center'
  },
  homeSection: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 2
  },
  homeCanvas: {
    flexGrow: 1,
    minHeight: 880
  },
  defiSectionOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 2,
    backgroundColor: '#010020'
  },
  defiDismissArea: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0
  },
  defiScrollContent: {
    flexGrow: 1,
    paddingBottom: 24
  },
  defiContent: {
    paddingTop: 144,
    paddingHorizontal: 24,
    gap: 16
  },
  defiLiquidityTitleContainer: {
    height: 40,
    marginHorizontal: 48
  },
  defiLiquidityTitleText: {
    height: '100%',
    width: '100%',
    textAlignVertical: 'center'
  },
  defiAddExecuteButton: {
    marginTop: 20,
    marginBottom: 16
  },
  defiSectionTitleContainer: {
    position: 'absolute',
    top: 32,
    right: 24,
    left: 24,
    alignItems: 'center'
  },
  defiSectionTitle: {
    fontFamily: 'serif',
    fontSize: 58,
    fontWeight: '900',
    letterSpacing: 0.4,
    textAlign: 'center'
  },
  defiSectionTitleUnderline: {
    height: 3,
    marginTop: 5,
    borderRadius: 2,
    backgroundColor: '#F6D365',
    shadowColor: '#F6D365',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.95,
    shadowRadius: 8,
    elevation: 5
  },
  defiSectionDescription: {
    color: '#DDF7FF',
    fontFamily: 'serif',
    fontSize: 11.5,
    fontWeight: '500',
    letterSpacing: -0.4,
    lineHeight: 15,
    textShadowColor: 'rgba(0, 59, 143, 0.72)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3
  },
  defiSectionDescriptionContainer: {
    transform: [{ translateY: 2 }]
  },
  defiSectionDescriptionLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 3,
    justifyContent: 'space-between'
  },
  defiSectionDescriptionParagraph: {
    gap: 2
  },
  defiSectionDescriptionTextWidth: {
    marginHorizontal: 4
  },
  defiSectionDescriptionFirstParagraph: {
    transform: [{ translateY: -5 }]
  },
  defiSectionDescriptionSecondParagraph: {
    marginTop: 7,
    transform: [{ translateX: 10 }]
  },
  defiSectionDescriptionSecondParagraphWidth: {
    marginHorizontal: -6
  },
  defiSectionDescriptionSpacedText: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 4,
    rowGap: 2
  },
  defiInfoBubble: {
    position: 'absolute',
    top: -98.5,
    right: 12,
    left: 12,
    minHeight: 110,
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderWidth: 4,
    borderColor: '#00BFFF',
    borderRadius: 18,
    backgroundColor: 'rgba(1, 0, 32, 0.94)',
    shadowColor: '#00BFFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7,
    shadowRadius: 7,
    elevation: 8,
    zIndex: 2
  },
  defiInfoBubbleTail: {
    position: 'absolute',
    right: 26,
    bottom: -9,
    width: 0,
    height: 0,
    borderLeftWidth: 9,
    borderRightWidth: 9,
    borderTopWidth: 9,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: '#00BFFF'
  },
  defiEmptyCard: {
    position: 'relative'
  },
  defiEmptyCardMarketInfoVisible: {
    zIndex: 6
  },
  defiWithdrawCard: {
    position: 'relative',
    zIndex: 5
  },
  defiWithdrawCardSurface: {
    height: 'auto',
    minHeight: 0
  },
  defiWithdrawExecuteButton: {
    position: 'relative',
    top: undefined,
    bottom: undefined,
    left: undefined,
    alignSelf: 'center',
    transform: []
  },
  defiWithdrawMetrics: {
    position: 'absolute',
    top: 78,
    right: 20,
    left: 52,
    gap: 6
  },
  defiWithdrawMetricLabel: {
    color: '#FFFFFF',
    fontFamily: 'TimesNewRoman',
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 22,
    textAlign: 'left'
  },
  defiWithdrawMetricNeonValue: {
    color: '#00BFFF',
    fontFamily: 'monospace',
    fontSize: 14.5,
    fontWeight: '700',
    letterSpacing: 0.2,
    textShadowColor: 'rgba(0, 0, 0, 0.8)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 1
  },
  defiWithdrawMetricNeonCurrency: {
    fontSize: 13
  },
  defiWithdrawMetricDivider: {
    height: 1,
    marginVertical: 8,
    borderRadius: 0.5,
    shadowColor: '#F6D365',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 4,
    elevation: 3,
    transform: [{ translateX: -16 }]
  },
  defiWithdrawInfoBubble: {
    top: -60.5,
    right: 18,
    left: 16,
    minHeight: 72,
    zIndex: 3
  },
  defiWithdrawInfoTextContainer: {
    width: '92%',
    alignSelf: 'center'
  },
  defiWithdrawInfoText: {
    color: '#DDF7FF',
    fontFamily: 'serif',
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
    textAlign: 'center',
    letterSpacing: 0
  },
  defiEmptyCardSurface: {
    height: 'auto',
    minHeight: 360,
    paddingTop: 12
  },
  defiEmptyCardTitleContainer: {
    position: 'absolute',
    top: 12,
    right: 56,
    left: 56
  },
  defiAddLiquidityTitleContainer: {
    right: 48,
    left: 48
  },
  defiEmptyCardTitleText: {
    fontFamily: 'serif',
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: 0.4,
    textAlign: 'center'
  },
  defiEmptyCardTitleOutline: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: 0,
    color: '#2A2A2A'
  },
  defiEmptyCardTitleGradient: {
    shadowColor: '#F6D365',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.75,
    shadowRadius: 6,
    elevation: 4
  },
  defiEmptyCardTitleTextPlaceholder: {
    opacity: 0
  },
  defiLiquidityFields: {
    marginTop: 8,
    marginHorizontal: 32
  },
  defiLiquidityBlock: {
    minHeight: 60,
    flexDirection: 'row',
    overflow: 'hidden',
    borderRadius: 15,
    borderWidth: 2.5,
    borderColor: '#00BFFF',
    backgroundColor: '#0874D1',
    boxShadow: '0 0 14px rgba(0, 174, 255, 0.68)'
  },
  defiLiquidityBlockBackground: {
    ...StyleSheet.absoluteFill,
    resizeMode: 'cover'
  },
  defiLiquidityInput: {
    flex: 1,
    minHeight: 60,
    paddingHorizontal: 14,
    paddingVertical: 0,
    color: '#FFFFFF',
    fontFamily: 'monospace',
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: 0.8,
    textAlignVertical: 'center'
  },
  defiLiquidityCurrency: {
    width: 42,
    marginRight: 18,
    flexShrink: 0,
    color: '#FFFFFF',
    fontFamily: 'sans-serif-black',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.4,
    textAlign: 'right',
    textAlignVertical: 'center'
  },
  defiLiquidityIconArea: {
    width: 64,
    alignItems: 'center',
    justifyContent: 'center'
  },
  defiLiquidityUsdtIcon: {
    width: 40,
    height: 40,
    resizeMode: 'contain'
  },
  defiLiquidityRothbitIcon: {
    width: 42,
    height: 42,
    resizeMode: 'contain'
  },
  defiMarketIconButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center'
  },
  defiMarketDropdownButton: {
    position: 'absolute',
    right: -5,
    bottom: 3,
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2
  },
  defiMarketDropdownArrow: {
    position: 'relative',
    width: 20,
    height: 24
  },
  defiMarketDropdownArrowShaft: {
    position: 'absolute',
    top: 1,
    left: 9,
    width: 2,
    height: 19,
    borderRadius: 1,
    backgroundColor: '#00BFFF'
  },
  defiMarketDropdownArrowLeftWing: {
    position: 'absolute',
    bottom: 3,
    left: 1,
    width: 9,
    height: 2,
    borderRadius: 1,
    backgroundColor: '#00BFFF',
    transformOrigin: 'right center',
    transform: [{ rotate: '45deg' }]
  },
  defiMarketDropdownArrowRightWing: {
    position: 'absolute',
    right: 1,
    bottom: 3,
    width: 9,
    height: 2,
    borderRadius: 1,
    backgroundColor: '#00BFFF',
    transformOrigin: 'left center',
    transform: [{ rotate: '-45deg' }]
  },
  defiMarketInfoBubble: {
    top: 236,
    right: 32,
    left: 32,
    height: 220,
    minHeight: 220,
    justifyContent: 'flex-start',
    zIndex: 4
  },
  defiPropertyAddressContent: {
    flex: 1,
    justifyContent: 'center',
    gap: 13
  },
  defiMarketFilterList: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: 112,
    overflow: 'hidden',
    borderTopLeftRadius: 16,
    borderBottomLeftRadius: 16
  },
  defiMarketFilterButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(221, 247, 255, 0.45)',
    borderRadius: 0,
    backgroundColor: 'rgba(1, 0, 32, 0.62)'
  },
  defiMarketFilterButtonSelected: {
    borderColor: '#00BFFF',
    backgroundColor: '#0874D1',
    boxShadow: 'none'
  },
  defiMarketSelectedBackground: {
    ...StyleSheet.absoluteFill,
    resizeMode: 'cover'
  },
  defiMarketFilterButtonText: {
    color: '#DDF7FF',
    fontFamily: 'TimesNewRoman',
    fontSize: 20,
    fontWeight: '700',
    zIndex: 1
  },
  defiMarketFilterButtonTextSelected: {
    color: '#FFFFFF',
    textShadowColor: 'transparent',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 0
  },
  defiMarketCountryList: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 42,
    left: 112,
    justifyContent: 'center',
    paddingHorizontal: 16,
    gap: 10
  },
  defiMarketPlaceList: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 42,
    left: 112
  },
  defiMarketPlaceListContent: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 6
  },
  defiMarketPlaceListContentCentered: {
    flexGrow: 1,
    justifyContent: 'center'
  },
  defiMarketCategoryList: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 42,
    left: 112,
    justifyContent: 'center',
    paddingHorizontal: 16,
    gap: 10
  },
  defiMarketCountryButton: {
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: '#DDF7FF',
    borderRadius: 8,
    backgroundColor: 'rgba(1, 0, 32, 0.66)'
  },
  defiMarketCountryButtonDisabled: {
    borderColor: 'rgba(221, 247, 255, 0.2)',
    backgroundColor: 'rgba(1, 0, 32, 0.34)'
  },
  defiMarketCountryButtonSelected: {
    borderColor: '#00BFFF',
    backgroundColor: '#0874D1',
    boxShadow: 'none'
  },
  defiMarketPlaceButton: {
    height: 34
  },
  defiMarketCategoryButton: {
    height: 46
  },
  defiMarketCountryButtonText: {
    color: '#DDF7FF',
    fontFamily: 'TimesNewRoman',
    fontSize: 20,
    fontWeight: '700',
    zIndex: 1
  },
  defiMarketCountryButtonTextDisabled: {
    color: 'rgba(221, 247, 255, 0.28)'
  },
  defiMarketCountryButtonTextSelected: {
    color: '#FFFFFF',
    textShadowColor: 'transparent',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 0
  },
  defiMarketPlaceButtonText: {
    fontSize: 15
  },
  defiMarketCategoryButtonText: {
    fontSize: 18
  },
  defiMarketNextButton: {
    position: 'absolute',
    right: 10,
    bottom: 8,
    width: 40,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center'
  },
  defiMarketNextButtonDisabled: {
    opacity: 0.28
  },
  defiMarketNextArrow: {
    position: 'relative',
    width: 28,
    height: 20
  },
  defiMarketNextArrowShaft: {
    position: 'absolute',
    top: 9,
    left: 1,
    width: 24,
    height: 2,
    borderRadius: 1,
    backgroundColor: '#00BFFF'
  },
  defiMarketNextArrowUpperWing: {
    position: 'absolute',
    top: 5,
    right: 1,
    width: 11,
    height: 2,
    borderRadius: 1,
    backgroundColor: '#00BFFF',
    transform: [{ rotate: '45deg' }]
  },
  defiMarketNextArrowLowerWing: {
    position: 'absolute',
    right: 1,
    bottom: 5,
    width: 11,
    height: 2,
    borderRadius: 1,
    backgroundColor: '#00BFFF',
    transform: [{ rotate: '-45deg' }]
  },
  defiLiquidityPlusContainer: {
    height: 44,
    position: 'relative'
  },
  defiLiquidityPlus: {
    height: 44,
    color: '#000000',
    fontFamily: 'serif',
    fontSize: 34,
    fontWeight: '900',
    lineHeight: 42,
    textAlign: 'center'
  },
  defiLiquidityPlusShadow: {
    ...StyleSheet.absoluteFill,
    color: '#D4AF37',
    fontFamily: 'serif',
    fontSize: 34,
    fontWeight: '900',
    lineHeight: 42,
    textAlign: 'center',
    textShadowColor: 'rgba(212, 175, 55, 0.82)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 7
  },
  defiLiquiditySummary: {
    marginTop: 10
  },
  defiLiquidityTotal: {
    marginLeft: 8,
    color: '#FFFFFF',
    fontFamily: 'TimesNewRoman',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.4,
    textAlign: 'left'
  },
  defiLiquidityTotalAmount: {
    color: '#FFFFFF'
  },
  defiLiquidityMarket: {
    marginTop: -2,
    marginLeft: 8,
    color: '#FFFFFF',
    fontFamily: 'TimesNewRoman',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.4,
    textAlign: 'left'
  },
  defiExecuteButton: {
    position: 'relative',
    alignSelf: 'center',
    width: 148,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#00BFFF',
    borderRadius: 21,
    overflow: 'hidden',
    backgroundColor: '#0874D1',
    boxShadow: '0 0 14px rgba(0, 174, 255, 0.68)',
    zIndex: 2
  },
  defiExecuteButtonDisabled: {
    boxShadow: 'none',
    opacity: 0.55
  },
  defiExecuteValidationMessage: {
    marginHorizontal: 20,
    marginBottom: 12,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: '#00BFFF',
    borderRadius: 10,
    backgroundColor: 'rgba(1, 0, 32, 0.94)',
    zIndex: 4
  },
  defiExecuteValidationMessageText: {
    color: '#DDF7FF',
    fontFamily: 'TimesNewRoman',
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center'
  },
  defiExecuteButtonBackground: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '1300%',
    height: '1300%',
    borderRadius: 19
  },
  defiExecuteButtonInnerGlow: {
    ...StyleSheet.absoluteFill,
    borderRadius: 19,
    boxShadow: 'inset 0 0 8px 1px rgba(0, 191, 255, 0.58)'
  },
  defiExecuteButtonTextContainer: {
    position: 'relative'
  },
  defiExecuteButtonText: {
    color: '#00BFFF',
    fontFamily: 'sans-serif-black',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.7,
    textShadowColor: '#00BFFF',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 6
  },
  defiExecuteButtonTextOutline: {
    position: 'absolute',
    color: '#000000',
    textShadowColor: 'transparent',
    textShadowRadius: 0
  },
  defiInfoButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1
  },
  defiInfoCircle: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#DDF7FF',
    borderRadius: 12,
    backgroundColor: 'rgba(1, 0, 32, 0.48)'
  },
  defiInfoIcon: {
    color: '#DDF7FF',
    fontFamily: 'serif',
    fontSize: 16,
    fontWeight: '900',
    lineHeight: 19,
    textAlign: 'center'
  },
  aiSectionOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 3
  },
  settingsSectionOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 4
  },
  tokenizationTitleContainer: {
    position: 'absolute',
    top: 53,
    right: 24,
    left: 24
  },
  tokenizationTitleText: {
    fontSize: 40
  },
  tokenizationAffiliationTitleText: {
    fontSize: 42
  },
  tokenizationPropertyCardContainer: {
    position: 'absolute',
    top: 128,
    left: 38,
    width: 150,
    height: 150
  },
  tokenizationPropertyCardContainerInfoVisible: {
    zIndex: 7
  },
  tokenizationAddPropertyCard: {
    position: 'absolute',
    top: 128,
    left: 216,
    width: 150,
    height: 150,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#00BFFF',
    borderRadius: 22,
    backgroundColor: 'rgba(107, 112, 120, 0.58)',
    boxShadow: '0 0 14px 2px rgba(0, 191, 255, 0.65)'
  },
  tokenizationAddPropertyPlus: {
    color: '#00BFFF',
    fontFamily: 'sans-serif-light',
    fontSize: 78,
    fontWeight: '300',
    lineHeight: 84,
    textAlign: 'center',
    textShadowColor: 'rgba(0, 191, 255, 0.82)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 8
  },
  tokenizationNewLabelContainer: {
    position: 'absolute',
    top: 342,
    right: 12,
    left: 12
  },
  tokenizationNewCardContainer: {
    position: 'absolute',
    top: 408,
    right: 38,
    left: 38
  },
  tokenizationNewCardSurface: {
    height: 384
  },
  tokenizationMarketPrompt: {
    position: 'absolute',
    top: 18,
    right: 16,
    left: 18,
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingRight: 16,
    paddingLeft: 18,
    borderWidth: 1.5,
    borderColor: '#00BFFF',
    borderRadius: 14,
    backgroundColor: 'rgba(1, 0, 32, 0.78)',
    boxShadow: '0 0 10px 1px rgba(0, 191, 255, 0.48)',
    zIndex: 2
  },
  tokenizationMarketPromptText: {
    flex: 1,
    paddingHorizontal: 28,
    color: '#DDF7FF',
    fontFamily: 'TimesNewRoman',
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
    transform: [{ translateX: -6 }]
  },
  tokenizationMarketPromptArrow: {
    position: 'absolute',
    top: 16,
    right: 14,
    transform: [{ rotate: '0deg' }]
  },
  tokenizationMarketPromptArrowExpanded: {
    transform: [{ rotate: '180deg' }]
  },
  tokenizationCallBooking: {
    position: 'absolute',
    top: 106,
    right: 16,
    left: 16,
    minHeight: 196,
    paddingTop: 12,
    paddingRight: 12,
    paddingBottom: 10,
    paddingLeft: 12,
    borderWidth: 1,
    borderColor: 'rgba(0, 191, 255, 0.72)',
    borderRadius: 14,
    backgroundColor: 'rgba(1, 0, 32, 0.72)'
  },
  tokenizationCallHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20
  },
  tokenizationCallCalendarIcon: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginRight: 10,
    borderWidth: 1.5,
    borderColor: 'transparent',
    borderRadius: 8,
    backgroundColor: 'rgba(0, 191, 255, 0.12)'
  },
  tokenizationCallCalendarTop: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: 0,
    height: 9,
    backgroundColor: '#D4AF37'
  },
  tokenizationCallCalendarDay: {
    marginTop: 7,
    color: '#DDF7FF',
    fontFamily: 'sans-serif-black',
    fontSize: 15,
    fontWeight: '900'
  },
  tokenizationCallHeaderText: {
    flex: 1
  },
  tokenizationCallTitle: {
    color: '#FFF0A6',
    fontFamily: 'TimesNewRoman',
    fontSize: 17,
    fontWeight: '700'
  },
  tokenizationCallSubtitle: {
    marginTop: 1,
    color: '#A9DCEB',
    fontFamily: 'sans-serif',
    fontSize: 10.5,
    lineHeight: 13
  },
  tokenizationCallFieldLabel: {
    marginBottom: 2,
    color: '#8EDCF2',
    fontFamily: 'sans-serif',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8
  },
  tokenizationCallPickerButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 9,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: 'rgba(0, 191, 255, 0.6)',
    borderRadius: 10,
    backgroundColor: 'rgba(0, 43, 77, 0.62)'
  },
  tokenizationCallDatePickerButton: {
    marginBottom: 15
  },
  tokenizationCallPickerLabelContainer: {
    flex: 1,
    paddingRight: 8
  },
  tokenizationCallPickerValue: {
    color: '#FFFFFF',
    fontFamily: 'sans-serif',
    fontSize: 13,
    fontWeight: '700'
  },
  tokenizationCallPickerPlaceholder: {
    color: '#DDF7FF'
  },
  tokenizationCallPickerAction: {
    color: '#FFF0A6',
    fontFamily: 'sans-serif',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.45
  },
  tokenizationContactError: { position: 'absolute', top: 390, right: 24, left: 24, color: '#FFD1B8', fontSize: 12, lineHeight: 18, textAlign: 'center' },
  tokenizationExecuteButton: {
    position: 'absolute',
    top: 320,
    left: '50%',
    marginLeft: -74
  },
  tokenizationMarketSelector: {
    position: 'absolute',
    top: 16,
    right: 12,
    left: 12,
    height: 230,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#00BFFF',
    borderRadius: 16,
    backgroundColor: 'rgba(1, 0, 32, 0.98)',
    zIndex: 3
  },
  tokenizationPropertyCard: {
    width: 150,
    height: 150,
    boxShadow: '0 0 14px 2px rgba(0, 191, 255, 0.65)'
  },
  tokenizationPropertyInfoButton: {
    top: 1,
    right: 1
  },
  tokenizationAffiliationCount: {
    position: 'absolute',
    top: 49,
    right: 0,
    left: 0,
    color: '#DDF7FF',
    fontFamily: 'sans-serif-black',
    fontSize: 42,
    fontWeight: '900',
    letterSpacing: 1,
    textAlign: 'center',
    textShadowColor: '#00BFFF',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 9
  },
  tokenizationAffiliationInfoBubble: {
    position: 'absolute',
    top: 52,
    left: 0,
    width: 344,
    minHeight: 112,
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderWidth: 1.5,
    borderColor: '#00BFFF',
    borderRadius: 16,
    backgroundColor: 'rgba(1, 0, 32, 0.97)',
    boxShadow: '0 0 12px 2px rgba(0, 191, 255, 0.65)',
    zIndex: 4
  },
  tokenizationAffiliationInfoText: {
    color: '#DDF7FF',
    fontFamily: 'TimesNewRoman',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
    textAlign: 'justify'
  },
  tokenizationAffiliationInfoBubbleTail: {
    position: 'absolute',
    top: -9,
    left: 117,
    width: 0,
    height: 0,
    borderRightWidth: 9,
    borderBottomWidth: 9,
    borderLeftWidth: 9,
    borderRightColor: 'transparent',
    borderBottomColor: '#00BFFF',
    borderLeftColor: 'transparent'
  },
  referralCodesModalBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    backgroundColor: 'rgba(0, 0, 18, 0.78)'
  },
  referralCodesModalPanel: {
    width: '100%',
    maxWidth: 356,
    minHeight: 452,
    overflow: 'hidden',
    paddingTop: 20,
    paddingRight: 18,
    paddingBottom: 12,
    paddingLeft: 18,
    borderWidth: 2,
    borderColor: '#D4AF37',
    borderRadius: 22,
    backgroundColor: '#063CC7',
    boxShadow: '0 0 18px 3px rgba(0, 191, 255, 0.72)'
  },
  walletAssetModalBackdrop: {
    paddingHorizontal: 18
  },
  referralCodeCompactPanel: {
    minHeight: 180
  },
  walletAssetModalPanel: {
    maxWidth: 376
  },
  walletAssetHoldingsPanel: {
    height: '85%',
    maxHeight: 640,
    minHeight: 0
  },
  walletAssetModalRealEstatePanel: {
    height: 508
  },
  referralCodesModalBackgroundImage: {
    borderRadius: 20
  },
  referralCodesModalBorderMask: {
    flex: 1,
    borderWidth: 2,
    borderColor: '#000000',
    borderRadius: 22,
    backgroundColor: 'transparent'
  },
  walletAssetModalHeader: {
    position: 'relative',
    minHeight: 135,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginTop: 48,
    paddingHorizontal: 4,
    zIndex: 1
  },
  walletAssetModalIcon: {
    width: 92,
    height: 92,
    resizeMode: 'contain',
    transform: [{ scale: 1.25 }]
  },
  walletAssetModalName: {
    position: 'relative',
    top: 0,
    left: 0,
    width: 206,
    height: 58
  },
  walletAssetModalNameText: {
    fontSize: 40,
    lineHeight: 46
  },
  walletAssetModalHeaderBitcoin: {
    minHeight: 134,
    marginTop: -10,
    transform: [{ translateX: -10 }]
  },
  walletAssetModalIconBitcoin: {
    width: 112,
    height: 112,
    transform: [{ scale: 1.22 }, { translateX: 8 }, { translateY: -3 }]
  },
  walletAssetModalIconUsdt: {
    width: 84,
    height: 84,
    transform: [{ scale: 1.1 }, { translateX: 30 }, { translateY: -56 }]
  },
  walletAssetModalHeaderXaut: {
    minHeight: 106,
    marginTop: 18,
    gap: 10
  },
  walletAssetModalHeaderRealEstate: {
    gap: 8,
    transform: [{ translateX: 4.5 }, { translateY: -49 }]
  },
  walletAssetModalIconXaut: {
    width: 74,
    height: 74,
    transform: [{ scale: 1.05 }]
  },
  walletAssetModalIconRealEstate: {
    transform: [{ scale: 1.15 }, { translateY: -4 }]
  },
  walletAssetModalNameBitcoin: {
    width: 160,
    height: 58
  },
  walletAssetModalNameUsdt: {
    transform: [{ translateX: 49 }, { translateY: -58 }]
  },
  walletAssetModalNameXaut: {
    width: 160,
    height: 58
  },
  walletAssetModalNameRealEstate: {
    width: 200,
    height: 54
  },
  walletAssetModalNameTextBitcoin: {
    fontSize: 46,
    lineHeight: 52
  },
  walletAssetModalNameTextUsdt: {
    fontSize: 50,
    lineHeight: 56
  },
  walletAssetModalNameTextXaut: {
    fontSize: 50,
    lineHeight: 56
  },
  walletAssetModalNameTextRealEstate: {
    fontSize: 38,
    lineHeight: 44
  },
  walletAssetModalBitcoinDescription: {
    marginTop: -8,
    marginHorizontal: 18,
    color: '#DDF7FF',
    fontFamily: 'TimesNewRoman',
    fontSize: 18,
    lineHeight: 25,
    textAlign: 'justify',
    zIndex: 1
  },
  walletAssetModalUsdtDescription: {
    marginTop: -55,
    marginHorizontal: 26,
    transform: [{ translateY: -3 }]
  },
  walletAssetModalXautDescription: {
    marginTop: 0,
    marginHorizontal: 20
  },
  walletAssetModalRealEstateDescription: {
    marginTop: -55,
    marginHorizontal: 40
  },
  walletAssetModalRealEstateCardText: {
    flex: 1,
    textAlign: 'center',
    transform: [{ translateX: -6 }]
  },
  walletAssetModalRealEstateCards: {
    marginTop: 4
  },
  walletAssetModalBitcoinCards: {
    gap: 12,
    marginTop: 30,
    marginHorizontal: 18,
    zIndex: 1
  },
  walletAssetModalUsdtCards: {
    transform: [{ translateY: -4 }]
  },
  walletAssetModalXautCards: {
    marginTop: 38
  },
  walletAssetModalBitcoinCard: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    borderWidth: 1.5,
    borderColor: '#58BFFF',
    borderRadius: 16,
    backgroundColor: 'rgba(25, 115, 250, 0.88)',
    boxShadow: '0 0 10px 2px rgba(45, 150, 255, 0.65)'
  },
  walletAssetModalBitcoinCardIcon: {
    width: 82,
    height: 82,
    marginLeft: -12,
    marginRight: -14
  },
  walletAssetModalBitcoinCardIconImage: {
    position: 'absolute',
    width: 82,
    height: 82,
    resizeMode: 'contain'
  },
  walletAssetModalBitcoinCardIconFallback: {
    position: 'absolute',
    top: 19,
    left: 19,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: '#FF9418'
  },
  walletAssetModalBitcoinCardIconFallbackText: {
    color: '#FFFFFF',
    fontFamily: 'sans-serif',
    fontSize: 32,
    fontWeight: '900',
    lineHeight: 38
  },
  walletAssetModalUsdtCardIcon: {
    width: 50,
    height: 50,
    marginLeft: 4,
    marginRight: 2,
    alignItems: 'center',
    justifyContent: 'center'
  },
  walletAssetModalUsdtCardIconImage: {
    width: 44,
    height: 44,
    resizeMode: 'contain'
  },
  walletAssetModalEthereumCardIcon: {
    width: 50,
    height: 50,
    marginLeft: 4,
    marginRight: 2,
    alignItems: 'center',
    justifyContent: 'center'
  },
  walletAssetModalEthereumCardIconImage: {
    width: 44,
    height: 44,
    resizeMode: 'contain'
  },
  walletAssetModalRgbCardIcon: {
    width: 50,
    height: 50,
    marginLeft: 4,
    marginRight: 2
  },
  walletAssetModalRgbCardIconImage: {
    width: 50,
    height: 50,
    resizeMode: 'contain'
  },
  walletAssetModalLightningCardIcon: {
    width: 50,
    height: 50,
    marginLeft: 4,
    marginRight: 2
  },
  walletAssetModalLightningCardIconImage: {
    position: 'absolute',
    width: 50,
    height: 50,
    resizeMode: 'contain'
  },
  walletAssetModalLightningCardIconFallback: {
    position: 'absolute',
    top: 3,
    left: 3,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: '#7817F5'
  },
  walletAssetModalLightningCardIconFallbackText: {
    color: '#FFFFFF',
    fontFamily: 'sans-serif',
    fontSize: 35,
    fontWeight: '900',
    lineHeight: 40,
    transform: [{ translateY: -1 }]
  },
  walletAssetModalBitcoinCardText: {
    marginLeft: 14,
    color: '#FFFFFF',
    fontFamily: 'sans-serif-condensed',
    fontSize: 26,
    fontWeight: '700'
  },
  walletAssetNetworkDetailHeader: {
    minHeight: 120,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    paddingHorizontal: 4,
    zIndex: 1
  },
  walletAssetNetworkDetailHeaderEthereum: {
    marginTop: -2
  },
  walletAssetNetworkDetailIcon: {
    width: 68,
    height: 68,
    marginRight: 14,
    resizeMode: 'contain'
  },
  walletAssetNetworkDetailIconEthereum: {
    width: 56,
    height: 56,
    marginRight: 14
  },
  walletAssetNetworkDetailIconBitcoin: {
    width: 112,
    height: 112,
    marginLeft: -18,
    marginRight: -20,
    transform: [{ translateX: -10 }]
  },
  walletAssetNetworkDetailIconBitcoinImage: {
    position: 'absolute',
    width: 112,
    height: 112,
    resizeMode: 'contain'
  },
  walletAssetNetworkDetailIconBitcoinFallback: {
    position: 'absolute',
    top: 25,
    left: 25,
    width: 62,
    height: 62,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 31,
    backgroundColor: '#FF9418'
  },
  walletAssetNetworkDetailIconBitcoinFallbackText: {
    color: '#FFFFFF',
    fontFamily: 'sans-serif',
    fontSize: 45,
    fontWeight: '900',
    lineHeight: 52
  },
  walletAssetNetworkDetailTitle: {
    color: '#FFFFFF',
    fontFamily: 'sans-serif-condensed',
    fontSize: 36,
    fontWeight: '700'
  },
  walletAssetNetworkDetailTitleLightning: {
    fontSize: 32,
    transform: [{ translateY: -2 }]
  },
  walletAssetNetworkDetailTitleEthereum: {
    transform: [{ translateX: -4 }]
  },
  walletAssetNetworkDetailDescription: {
    marginTop: 0,
    marginHorizontal: 24,
    color: '#DDF7FF',
    fontFamily: 'TimesNewRoman',
    fontSize: 18,
    lineHeight: 25,
    textAlign: 'justify',
    zIndex: 1
  },
  walletAssetNetworkDetailDescriptionLightning: {
    marginHorizontal: 35
  },
  walletAssetNetworkDetailDescriptionRgb: {
    marginHorizontal: 35.5
  },
  walletAssetNetworkDetailDivider: {
    height: 2,
    marginTop: 40,
    marginHorizontal: 10,
    borderRadius: 1,
    backgroundColor: '#00BFFF',
    boxShadow: '0 0 8px 2px rgba(0, 191, 255, 0.85)',
    zIndex: 1
  },
  walletAssetNetworkDetailDividerLightning: {
    marginTop: 36
  },
  walletAssetNetworkDetailDividerRgb: {
    marginTop: 34
  },
  walletAssetNetworkDetailBalance: {
    alignItems: 'center',
    marginTop: 40,
    zIndex: 1
  },
  walletAssetNetworkDetailBalanceLightning: {
    marginTop: 33
  },
  walletAssetNetworkDetailBalanceRgb: {
    marginTop: 34
  },
  walletAssetNetworkDetailRgbShift: {
    transform: [{ translateY: -12 }]
  },
  walletAssetNetworkDetailRgbHeaderShift: {
    transform: [{ translateX: -6 }, { translateY: -12 }]
  },
  walletAssetNetworkDetailBalanceUsd: {
    color: '#00BFFF',
    fontFamily: 'sans-serif-condensed',
    fontSize: 40,
    fontWeight: '800',
    textShadowColor: 'rgba(0, 191, 255, 0.95)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 9
  },
  walletAssetNetworkDetailBalanceBtc: {
    marginTop: 6,
    color: '#00BFFF',
    fontFamily: 'sans-serif-condensed',
    fontSize: 28,
    fontWeight: '700',
    textShadowColor: 'rgba(0, 191, 255, 0.9)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 7
  },
  walletAssetIconPreloader: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 82,
    height: 82,
    opacity: 0
  },
  walletAssetPreloadImage: {
    position: 'absolute',
    width: 82,
    height: 82
  },
  referralCodesModalHeader: {
    alignItems: 'center',
    paddingTop: 7,
    paddingHorizontal: 28,
    marginBottom: 16
  },
  referralCodesModalTitle: {
    marginBottom: 3,
    color: '#000000',
    fontFamily: 'TimesNewRoman',
    fontSize: 29,
    fontWeight: '700',
    textAlign: 'center'
  },
  referralCodesModalTitlePlaceholder: {
    opacity: 0
  },
  referralCodesAvailabilityBadge: {
    minHeight: 24,
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 13,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: 'rgba(0, 191, 255, 0.48)',
    borderRadius: 12,
    backgroundColor: 'rgba(0, 191, 255, 0.1)'
  },
  referralCodesAvailabilityDot: {
    width: 6,
    height: 6,
    marginRight: 6,
    borderRadius: 3,
    backgroundColor: '#39FF14',
    boxShadow: '0 0 5px rgba(57, 255, 20, 0.8)'
  },
  referralCodesAvailabilityText: {
    color: '#DDF7FF',
    fontFamily: 'sans-serif',
    fontSize: 10,
    fontWeight: '700'
  },
  referralCodesModalCloseButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2
  },
  referralCodesModalCloseText: {
    color: '#DDF7FF',
    fontFamily: 'sans-serif-light',
    fontSize: 30,
    lineHeight: 32
  },
  referralCodesList: {
    gap: 8
  },
  referralCodeDescription: {
    color: '#DDF7FF',
    fontFamily: 'TimesNewRoman',
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 23,
    letterSpacing: 0.15,
    textAlign: 'center',
    marginBottom: 14
  },
  referralCodeRow: {
    minHeight: 56,
    paddingVertical: 10,
    gap: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 14,
    paddingRight: 7,
    borderWidth: 1,
    borderColor: 'rgba(0, 191, 255, 0.72)',
    borderRadius: 12,
    backgroundColor: 'rgba(1, 0, 32, 0.76)'
  },
  referralCodeContent: {
    flex: 1,
    justifyContent: 'center'
  },
  referralCodeLabel: {
    marginBottom: 4,
    color: '#79DFFF',
    fontFamily: 'sans-serif',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.2
  },
  referralCodeText: {
    color: '#FFFFFF',
    fontFamily: 'monospace',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 2
  },
  referralCodeCopyButton: {
    width: 108,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.25,
    borderColor: '#45CFF2',
    borderRadius: 20,
    backgroundColor: '#0874D1',
    boxShadow: '0 0 10px 1px rgba(0, 191, 255, 0.62)'
  },
  referralCodeCopyButtonGradient: {
    width: '100%',
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19
  },
  referralCodeCopyButtonPressed: {
    opacity: 0.86,
    transform: [{ scale: 0.97 }]
  },
  referralCodeCopyButtonCopied: {
    borderColor: '#39FF14',
    boxShadow: '0 0 8px rgba(57, 255, 20, 0.55)'
  },
  referralCodeCopyIcon: {
    position: 'relative',
    width: 16,
    height: 16,
    marginRight: 7
  },
  referralCodeCopyIconBack: {
    position: 'absolute',
    top: 1,
    left: 1,
    width: 10,
    height: 11,
    borderWidth: 1.25,
    borderColor: 'rgba(255, 240, 166, 0.7)',
    borderRadius: 2,
    boxShadow: '0 0 1.15px #000000'
  },
  referralCodeCopyIconFront: {
    position: 'absolute',
    right: 1,
    bottom: 1,
    width: 10,
    height: 11,
    borderWidth: 1.25,
    borderColor: '#FFF0A6',
    borderRadius: 2,
    backgroundColor: 'rgba(8, 116, 209, 0.92)',
    boxShadow: '0 0 1.15px #000000'
  },
  referralCodeCopyButtonText: {
    color: '#FFF0A6',
    fontFamily: 'sans-serif-black',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.6
  },
  referralCodeCopyButtonTextOutline: {
    textShadowColor: '#000000',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 1.15
  },
  referralCodeCopyButtonTextCopied: {
    color: '#FFFFFF',
    fontSize: 10
  },
  referralCopyFeedbackSlot: {
    height: 28,
    alignItems: 'center',
    justifyContent: 'flex-end'
  },
  referralCopyFeedbackText: {
    color: '#39FF14',
    fontFamily: 'sans-serif',
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
    textShadowColor: 'rgba(57, 255, 20, 0.72)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 5
  },
  activeSectionOverlay: {
    zIndex: 5
  },
  sectionBackgroundImage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
    resizeMode: 'cover'
  },
  bottomBar: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    height: 76,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: '#010020',
    borderTopWidth: 1,
    borderTopColor: '#003B8F',
    shadowColor: '#071C3A',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.38,
    shadowRadius: 12,
    elevation: 10,
    zIndex: 6
  },
  bottomBarItem: {
    minHeight: 44,
    width: '24%',
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18
  },
  bottomBitcoinIcon: {
    width: 56,
    height: 56
  },
  bottomBitcoinIconLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 56,
    height: 56,
    resizeMode: 'contain'
  },
  bottomBitcoinGoldIconLayer: {
    top: 0.75,
    left: 0,
    width: 55.5,
    height: 55.5
  },
  bottomDefiIcon: {
    width: 82,
    height: 82
  },
  bottomDefiIconLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 82,
    height: 82,
    resizeMode: 'contain'
  },
  bottomAiIcon: {
    width: 74,
    height: 74,
    transform: [{ translateY: 2 }]
  },
  bottomAiIconLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 74,
    height: 74,
    resizeMode: 'contain'
  },
  bottomTokenizationIcon: {
    width: 50,
    height: 50
  },
  bottomTokenizationIconLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 50,
    height: 50,
    resizeMode: 'contain'
  },
  aiComingSoonContainer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 76,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center'
  },
  aiComingSoonText: {
    color: '#FFFFFF',
    fontFamily: 'sans-serif-condensed',
    fontSize: 42,
    fontWeight: '800',
    letterSpacing: 0.4,
    textShadowColor: 'rgba(0, 191, 255, 0.85)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 10
  },
  chatComposer: {
    position: 'absolute',
    right: 16,
    bottom: 88,
    left: 16,
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingVertical: 7,
    paddingRight: 7,
    paddingLeft: 18,
    borderWidth: 0.8,
    borderColor: '#00BFFF',
    borderRadius: 27,
    backgroundColor: '#010020',
    boxShadow: '0 0 4px 1px rgba(0, 191, 255, 0.55)'
  },
  chatInput: {
    flex: 1,
    maxHeight: 112,
    minHeight: 38,
    paddingTop: 9,
    paddingBottom: 8,
    paddingHorizontal: 0,
    color: '#FFFFFF',
    fontFamily: 'serif',
    fontSize: 16,
    lineHeight: 20,
    textAlignVertical: 'center'
  },
  chatSendButton: {
    width: 40,
    height: 40,
    marginLeft: 8,
    borderRadius: 20,
    overflow: 'hidden'
  },
  chatSendButtonBackground: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  chatSendButtonBackgroundImage: {
    borderRadius: 20
  },
  chatSendArrow: {
    width: 20,
    height: 22,
    transform: [{ translateY: -1 }]
  },
  chatSendArrowShaft: {
    position: 'absolute',
    top: 4,
    bottom: 2,
    left: 9.35,
    width: 2.5,
    borderRadius: 2,
    backgroundColor: '#F8FCFF',
    shadowColor: '#7DD7FF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 5,
    elevation: 4
  },
  chatSendArrowLeftWing: {
    position: 'absolute',
    top: 4,
    left: 3,
    width: 9,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: '#F8FCFF',
    transform: [{ rotate: '-45deg' }]
  },
  chatSendArrowRightWing: {
    position: 'absolute',
    top: 4,
    right: 2,
    width: 9,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: '#F8FCFF',
    transform: [{ rotate: '45deg' }]
  },
  dismissArea: {
    ...StyleSheet.absoluteFill
  },
  walletBalance: {
    position: 'absolute',
    top: 171,
    right: 20,
    left: 20,
    alignItems: 'center',
    justifyContent: 'center'
  },
  walletBalanceText: {
    fontFamily: 'sans-serif-black',
    fontSize: 46,
    fontWeight: '900',
    letterSpacing: -0.4,
    textAlign: 'center',
    textShadowColor: 'rgba(122, 79, 0, 0.5)',
    textShadowOffset: {
      width: 0,
      height: 2
    },
    textShadowRadius: 5
  },
  walletBalanceCurrency: {
    fontSize: 36
  },
  walletBalanceGradient: {
    position: 'relative'
  },
  walletBalanceShine: {
    position: 'absolute',
    top: -12,
    bottom: -12,
    left: 0,
    width: 76
  },
  walletBalanceShineGradient: {
    flex: 1
  },
  walletExchangeRow: {
    maxWidth: '100%',
    marginTop: -2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  walletExchangeLabelContainer: {
    flexShrink: 1,
    alignSelf: 'center'
  },
  walletExchangeLabel: {
    fontFamily: 'sans-serif-black',
    fontSize: 19,
    fontWeight: '900',
    letterSpacing: 0.3,
    textAlign: 'center',
    textShadowColor: 'rgba(122, 79, 0, 0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3
  },
  walletPartialBalance: {
    color: '#D5DFEC',
    fontSize: 13,
    textAlign: 'center',
    marginTop: 6
  },
  walletExchangeValue: {
    flexShrink: 1,
    color: '#39FF14',
    fontFamily: 'monospace',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.2,
    textShadowColor: 'rgba(57, 255, 20, 0.72)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 6
  },
  topBar: {
    position: 'absolute',
    top: 32,
    right: 96,
    left: 56,
    flexDirection: 'row',
    alignItems: 'center',
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: 'rgba(48, 124, 210, 0.52)',
    shadowColor: '#173F5B',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.24,
    shadowRadius: 10,
    elevation: 5
  },
  topControlBackgroundImage: {
    borderRadius: 16,
    opacity: 0.4
  },
  profileButton: {
    position: 'absolute',
    top: 32,
    left: 16,
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    backgroundColor: 'rgba(48, 124, 210, 0.52)',
    shadowColor: '#173F5B',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.24,
    shadowRadius: 10,
    elevation: 5
  },
  profileHead: {
    position: 'absolute',
    top: 7,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.82)'
  },
  profileShoulders: {
    position: 'absolute',
    bottom: 8,
    width: 15,
    height: 7,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.72)'
  },
  actionCircle: {
    position: 'absolute',
    top: 32,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(48, 124, 210, 0.52)',
    shadowColor: '#173F5B',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.24,
    shadowRadius: 10,
    elevation: 5
  },
  firstActionCircle: {
    right: 56
  },
  secondActionCircle: {
    right: 16
  },
  lowerActions: {
    position: 'absolute',
    top: 350,
    right: 40,
    left: 40,
    flexDirection: 'row',
    justifyContent: 'space-between'
  },
  lowerActionCircle: {
    minWidth: 44,
    minHeight: 44,
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(48, 124, 210, 0.52)',
    shadowColor: '#173F5B',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.24,
    shadowRadius: 10,
    elevation: 5,
    alignItems: 'center',
    justifyContent: 'center'
  },
  lowerActionCircleBackground: {
    borderRadius: 25
  },
  sendPlaneIcon: {
    width: 30,
    height: 30,
    resizeMode: 'contain',
    transform: [{ translateX: -2 }, { translateY: 1 }]
  },
  receiveIcon: {
    width: 30,
    height: 30,
    resizeMode: 'contain'
  },
  buyIcon: {
    width: 38,
    height: 38,
    resizeMode: 'contain'
  },
  buyMenuBackdrop: {
    flex: 1,
    justifyContent: 'flex-end'
  },
  buyMenuBackdropShade: {
    backgroundColor: 'rgba(0, 0, 18, 0.64)'
  },
  buyMenuSheet: {
    width: '100%',
    paddingTop: 12,
    paddingRight: 22,
    paddingBottom: 34,
    paddingLeft: 22,
    borderTopWidth: 1.5,
    borderRightWidth: 1.5,
    borderLeftWidth: 1.5,
    borderColor: '#58BFFF',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: '#061F55',
    boxShadow: '0 -6px 18px 2px rgba(0, 191, 255, 0.48)'
  },
  buyMenuHandle: {
    alignSelf: 'center',
    width: 46,
    height: 5,
    marginBottom: 18,
    borderRadius: 3,
    backgroundColor: 'rgba(221, 247, 255, 0.58)'
  },
  buyMenuOption: {
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    borderWidth: 1.5,
    borderColor: '#58BFFF',
    borderRadius: 17,
    backgroundColor: '#0874D1',
    boxShadow: '0 0 9px rgba(0, 191, 255, 0.5)'
  },
  buyMenuOptionPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.985 }]
  },
  buyMenuOptionText: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center'
  },
  swapIcon: {
    width: 36,
    height: 36,
    resizeMode: 'contain'
  },
  lowerAction: {
    alignItems: 'center'
  },
  firstLowerAction: {
    transform: [{ translateX: -3 }]
  },
  lowerActionLabel: {
    marginTop: 8,
    color: 'rgba(255, 255, 255, 0.82)',
    fontFamily: 'sans-serif-condensed',
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center'
  },
  walletOverviewBlocks: {
    position: 'absolute',
    top: 460,
    right: 24,
    left: 24,
    gap: 12
  },
  walletOverviewBlock: {
    height: 76,
    borderRadius: 22,
    backgroundColor: 'rgba(48, 124, 210, 0.52)',
    boxShadow: '0 0 14px 2px rgba(246, 211, 101, 0.28)'
  },
  walletOverviewBackground: {
    flex: 1
  },
  walletOverviewBackgroundImage: {
    borderRadius: 22
  },
  walletOverviewBorderMask: {
    flex: 1,
    borderWidth: 3,
    borderRadius: 22,
    borderColor: '#000000'
  },
  btcIcon: {
    position: 'absolute',
    top: -6,
    left: 0,
    width: 88,
    height: 88,
    resizeMode: 'contain'
  },
  usdtIcon: {
    position: 'absolute',
    top: 12,
    left: 17,
    width: 52,
    height: 52,
    resizeMode: 'contain'
  },
  xautIcon: {
    position: 'absolute',
    top: 4,
    left: 15,
    width: 56,
    height: 68,
    resizeMode: 'contain'
  },
  rothbitIcon: {
    position: 'absolute',
    top: 8,
    left: 14,
    width: 60,
    height: 60,
    resizeMode: 'contain'
  },
  assetName: {
    position: 'absolute',
    top: 22,
    left: 86,
    right: '48%',
    height: 28
  },
  assetNameOutline: {
    position: 'absolute',
    right: 0,
    left: 0,
    height: '100%',
    color: '#05090D',
    fontFamily: 'sans-serif-condensed',
    fontSize: 24,
    fontWeight: '700'
  },
  assetNameText: {
    height: '100%',
    color: '#DDF7FF',
    fontFamily: 'sans-serif-condensed',
    fontSize: 24,
    fontWeight: '700'
  },
  assetBalance: {
    position: 'absolute',
    top: 17,
    right: 16,
    width: '42%',
    height: 46
  },
  assetBalanceOutline: {
    position: 'absolute',
    right: 0,
    left: 0,
    height: '55%',
    color: '#05090D',
    fontFamily: 'sans-serif-condensed',
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'right'
  },
  assetBalanceText: {
    height: '55%',
    color: '#FFFFFF',
    fontFamily: 'sans-serif-condensed',
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'right'
  },
  assetCurrency: {
    fontSize: 16
  },
  assetVariation: {
    position: 'absolute',
    top: '58%',
    right: 0,
    left: 0,
    fontFamily: 'monospace',
    fontSize: 12,
    fontWeight: '900',
    textAlign: 'right'
  },
  assetVariationPositive: {
    color: '#39FF14',
    textShadowColor: 'rgba(57, 255, 20, 0.9)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 6
  },
  assetVariationNeutral: {
    color: '#A9B1BA'
  },
  assetVariationNegative: {
    color: '#FF073A',
    textShadowColor: 'rgba(255, 7, 58, 0.9)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 6
  },
  searchIcon: {
    width: 16,
    height: 16,
    marginRight: 4,
    justifyContent: 'center',
    alignItems: 'center'
  },
  searchIconLens: {
    position: 'absolute',
    top: 1,
    left: 1,
    width: 10,
    height: 10,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    borderRadius: 5
  },
  searchIconLensActive: {
    borderColor: '#FFFFFF'
  },
  searchIconHandle: {
    position: 'absolute',
    width: 6,
    height: 2,
    right: 1,
    bottom: 3,
    borderRadius: 1,
    backgroundColor: '#FFFFFF',
    transform: [{ rotate: '45deg' }]
  },
  searchIconHandleActive: {
    backgroundColor: '#FFFFFF'
  },
  searchBar: {
    flex: 1,
    height: '100%',
    paddingVertical: 0,
    paddingRight: 4,
    fontSize: 12,
    color: '#FFFFFF'
  }
})


const designStyles = styles
