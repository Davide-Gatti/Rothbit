import React, { useEffect, useState } from 'react'
import { Image, StyleSheet, View } from 'react-native'

import {
  RothbitWdkProvider,
  type WalletNetwork,
  type RothbitWalletConfig
} from '../runtime/RothbitWdkProvider'
import { RothbitWalletScreen } from './RothbitWalletScreen'
import { WalletOnboardingProvider } from './WalletOnboarding'
import { localEthereumPools, sepoliaITA03A } from '../runtime/ethereumDeployments'



// Expo incorpora soltanto le variabili pubbliche indicate qui; mai il Secret del server.
const localWalletConfig: RothbitWalletConfig = {
  ...(process.env.EXPO_PUBLIC_ETHEREUM_PROXY_URL ? { ethereum: {
    proxyUrl: process.env.EXPO_PUBLIC_ETHEREUM_PROXY_URL,
    proxyAccessToken: process.env.EXPO_PUBLIC_ETHEREUM_ACCESS_TOKEN
  } } : {}),
  ...(process.env.EXPO_PUBLIC_MOONPAY_API_KEY ? { moonpay: {
    apiKey: process.env.EXPO_PUBLIC_MOONPAY_API_KEY,
    environment: (process.env.EXPO_PUBLIC_MOONPAY_ENVIRONMENT ?? 'sandbox') as 'sandbox' | 'production',
    signingEndpoint: process.env.EXPO_PUBLIC_MOONPAY_SIGNING_ENDPOINT ?? '',
    accessToken: process.env.EXPO_PUBLIC_MOONPAY_ACCESS_TOKEN ?? ''
  } } : {})
}


const sepoliaWalletConfig: RothbitWalletConfig = {
  ...localWalletConfig,
  ...(localWalletConfig.ethereum ? { ethereum: {
    ...localWalletConfig.ethereum,
    usdtAddress: sepoliaITA03A.usdt,
    pools: localEthereumPools('testnet')
  } } : {})
}


export type RothbitAppProps = {
  network?: WalletNetwork
  walletConfig?: RothbitWalletConfig
}



/**
 * Componente radice dell'interfaccia Rothbit.
 *
 * Monta una sola istanza del provider ufficiale WDK attorno alla schermata che
 * usa il wallet. La rete predefinita è testnet per evitare che una build di
 * sviluppo utilizzi mainnet accidentalmente; la build di produzione deve
 * passarla esplicitamente.
 */
export function RothbitApp({

  network = (process.env.EXPO_PUBLIC_WALLET_NETWORK ?? 'testnet') as WalletNetwork,
  walletConfig = network === 'testnet' ? sepoliaWalletConfig : localWalletConfig

}: RothbitAppProps): React.JSX.Element {

  const [starting, setStarting] = useState(true)
  useEffect(() => {
    const timer = setTimeout(() => setStarting(false), 650)
    return () => clearTimeout(timer)
  }, [])

  if (starting) return <View style={startupStyles.screen}>
    <Image accessibilityLabel="Rothbit" resizeMode="contain"
      source={require('./images/rothbitFull.jpeg')} style={startupStyles.logo} />
  </View>

  return (

    <RothbitWdkProvider network={network} walletConfig={walletConfig}>

      <WalletOnboardingProvider>
        <RothbitWalletScreen />
      </WalletOnboardingProvider>

    </RothbitWdkProvider>
  )
}



export default RothbitApp


const startupStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000313', justifyContent: 'center', alignItems: 'center' },
  logo: { width: '100%', height: '100%' }
})
