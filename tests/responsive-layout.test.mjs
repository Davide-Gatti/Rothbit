import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTypescript } from './helpers/load-typescript.mjs'


const { DESIGN_WIDTH, layoutScale, scaleLayoutStyle, scaleLayoutStyles } = await loadTypescript(new URL('../frontend/responsiveLayout.ts', import.meta.url))


test('phone layouts retain reference proportions at 411 dp and adapt to compact and enlarged displays', () => {

    const style = { width: 200, height: 76, padding: 20, fontSize: 24, lineHeight: 30 }
    assert.equal(scaleLayoutStyle(style, layoutScale(DESIGN_WIDTH)), style)
    for (const width of [320, 360, 393, DESIGN_WIDTH, 480]) {
        const scale = layoutScale(width)
        const scaled = scaleLayoutStyle(style, scale)
        assert.equal(scaled.width, style.width * scale)
        assert.equal(scaled.fontSize, style.fontSize * scale)
        assert.ok(scaled.lineHeight >= scaled.fontSize)
        const canvas = scaleLayoutStyles({ canvas: { minHeight: 880 }, navigation: { height: 76 }, cards: { top: 460, height: 340 } }, scale)
        assert.ok(canvas.canvas.minHeight - canvas.navigation.height >= canvas.cards.top + canvas.cards.height)
    }
    assert.equal(layoutScale(0), 1)
    assert.equal(layoutScale(NaN), 1)
})


test('layout scaling preserves flexible sizes, animations, opacity, ratios and stacking order', () => {

    const animation = { interpolate() {} }
    const style = { width: '42%', height: '100%', flex: 1, opacity: 0.5, zIndex: 6, aspectRatio: 1.5,
        borderWidth: 2, borderRadius: 24, shadowOffset: { width: 0, height: 4 },
        transform: [{ translateX: -12 }, { translateY: animation }, { scale: 1.1 }, { rotate: '45deg' }] }
    const scaled = scaleLayoutStyle(style, 0.8)
    for (const key of ['width', 'height', 'flex', 'opacity', 'zIndex', 'aspectRatio']) assert.equal(scaled[key], style[key])
    assert.equal(scaled.borderWidth, 1.6)
    assert.equal(scaled.shadowOffset.height, 3.2)
    assert.equal(scaled.transform[0].translateX, -9.600000000000001)
    assert.equal(scaled.transform[1].translateY, animation)
    assert.equal(scaled.transform[2].scale, 1.1)
    assert.equal(style.borderRadius, 24)
})


test('compact layouts retain readable small text and minimum button heights', () => {

    const style = scaleLayoutStyle({ fontSize: 13, lineHeight: 16, minHeight: 48 }, layoutScale(320))
    assert.equal(style.fontSize, 12)
    assert.ok(style.lineHeight >= 16 * 12 / 13)
    assert.equal(style.minHeight, 44)
})
