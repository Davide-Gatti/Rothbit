import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const screenPath = new URL('../frontend/RothbitWalletScreen.tsx', import.meta.url)

test('Compra opens a bottom popup with the two euro actions stacked', async () => {
  const screen = await readFile(screenPath, 'utf8')

  assert.match(
    screen,
    /const \[isBuyMenuVisible, setIsBuyMenuVisible\] = useState\(false\)/
  )
  assert.match(
    screen,
    /accessibilityLabel="Apri Compra"[\s\S]*?onPress=\{openBuyMenu\}[\s\S]*?source=\{BUY_ICON\}/
  )
  assert.match(
    screen,
    /<Modal[\s\S]*?animationType="none"[\s\S]*?onRequestClose=\{closeBuyMenu\}[\s\S]*?transparent[\s\S]*?visible=\{isBuyMenuVisible\}[\s\S]*?styles\.buyMenuBackdrop[\s\S]*?styles\.buyMenuBackdropShade[\s\S]*?<AnimatedPressable[\s\S]*?styles\.buyMenuSheet/
  )
  assert.match(
    screen,
    /accessibilityLabel="Compra in euro"[\s\S]*?onPress=\{\(\) => openEuroActionScreen\('buy'\)\}[\s\S]*?>Compra in euro<\/Text>[\s\S]*?accessibilityLabel="Vendi per euro"[\s\S]*?onPress=\{\(\) => openEuroActionScreen\('sell'\)\}[\s\S]*?>Vendi per euro<\/Text>/
  )
  assert.match(
    screen,
    /buyMenuBackdrop: \{[\s\S]*?justifyContent: 'flex-end'/
  )
  assert.match(
    screen,
    /buyMenuSheet: \{[\s\S]*?width: '100%'[\s\S]*?borderTopLeftRadius: 28[\s\S]*?borderTopRightRadius: 28/
  )
  assert.match(
    screen,
    /buyMenuOption: \{[\s\S]*?height: 58[\s\S]*?marginBottom: 12/
  )
  assert.match(
    screen,
    /Animated\.spring\(buyMenuAnimation, \{[\s\S]*?toValue: 1[\s\S]*?damping: 18[\s\S]*?stiffness: 170[\s\S]*?useNativeDriver: true/
  )
  assert.match(
    screen,
    /translateY: buyMenuAnimation\.interpolate\(\{[\s\S]*?inputRange: \[0, 1\][\s\S]*?outputRange: \[360, 0\]/
  )
  assert.match(
    screen,
    /Animated\.timing\(buyMenuAnimation, \{[\s\S]*?toValue: 0[\s\S]*?duration: 180[\s\S]*?Easing\.in\(Easing\.cubic\)/
  )
  assert.match(
    screen,
    /type EuroAction = 'buy' \| 'sell'[\s\S]*?const \[selectedEuroAction, setSelectedEuroAction\] = useState<EuroAction \| null>\(null\)/
  )
  assert.match(
    screen,
    /const openEuroActionScreen = \(action: EuroAction\): void => \{[\s\S]*?setIsBuyMenuVisible\(false\)[\s\S]*?setSelectedEuroAction\(action\)/
  )
  assert.match(
    screen,
    /<Modal[\s\S]*?onRequestClose=\{closeEuroActionScreen\}[\s\S]*?visible=\{selectedEuroAction != null\}[\s\S]*?source=\{BLUE_DEFI_IMAGE\}[\s\S]*?styles\.swapScreen[\s\S]*?styles\.swapNightOverlay[\s\S]*?onPress=\{closeEuroActionScreen\}[\s\S]*?adjustsFontSizeToFit[\s\S]*?numberOfLines=\{1\}[\s\S]*?styles\.euroActionTitle[\s\S]*?selectedEuroAction === 'buy' \? 'Compra' : 'Vendi'/
  )
  assert.match(screen, /euroActionTitle: \{[\s\S]*?flex: 1[\s\S]*?fontSize: 54/)
})
