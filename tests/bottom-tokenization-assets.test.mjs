import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../', import.meta.url)
const screenPath = new URL('frontend/RothbitWalletScreen.tsx', root)
const iconPaths = [
  new URL('frontend/images/b-tokenization-ui.png', root),
  new URL('frontend/images/b-tokenization-gold-ui.png', root)
]

test('the Tokenization tab uses Android-sized PNG assets', async () => {
  const screen = await readFile(screenPath, 'utf8')

  assert.match(screen, /require\('\.\/images\/b-tokenization-ui\.png'\)/)
  assert.match(screen, /require\('\.\/images\/b-tokenization-gold-ui\.png'\)/)

  for (const iconPath of iconPaths) {
    const icon = await readFile(iconPath)

    assert.equal(icon.toString('ascii', 1, 4), 'PNG')
    assert.equal(icon.readUInt32BE(16), 384)
    assert.equal(icon.readUInt32BE(20), 384)
  }
})
