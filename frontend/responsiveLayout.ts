// Riferimento misurato sull'emulatore del design: 1080 px a 420 dpi.
export const DESIGN_WIDTH = 1080 / (420 / 160)


export function layoutScale(width: number) {

    return Number.isFinite(width) && width > 0 ? Math.min(width / DESIGN_WIDTH, 1.15) : 1
}


const lengths = /^(?:width|height|minWidth|maxWidth|minHeight|maxHeight|top|right|bottom|left|gap|rowGap|columnGap|padding\w*|margin\w*|border\w*(?:Width|Radius)|borderRadius|fontSize|lineHeight|letterSpacing|shadowRadius|textShadowRadius)$/


export function scaleLayoutStyle<T extends object>(style: T, scale: number): T {

    if (scale === 1) return style
    const result: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(style)) {
        if (typeof value === 'number' && lengths.test(key)) {
            result[key] = key === 'fontSize' && value >= 12 ? Math.max(12, value * scale)
                : (key === 'minHeight' || key === 'minWidth') && value >= 44 ? Math.max(44, value * scale) : value * scale
        } else if (key === 'transform' && Array.isArray(value)) {
            result[key] = value.map(transform => Object.fromEntries(Object.entries(transform).map(([name, offset]) =>
                [name, /^translate[XY]$/.test(name) && typeof offset === 'number' ? offset * scale : offset])))
        } else if ((key === 'shadowOffset' || key === 'textShadowOffset') && value && typeof value === 'object') {
            result[key] = scaleLayoutStyle(value, scale)
        } else result[key] = value
    }
    const source = style as Record<string, unknown>
    if (typeof source.fontSize === 'number' && typeof source.lineHeight === 'number') {
        result.lineHeight = Math.max(result.lineHeight as number, (result.fontSize as number) * source.lineHeight / source.fontSize)
    }
    return result as T
}


export function scaleLayoutStyles<T extends Record<string, object>>(styles: T, scale: number): T {

    return scale === 1 ? styles : Object.fromEntries(Object.entries(styles).map(([name, style]) =>
        [name, scaleLayoutStyle(style, scale)])) as T
}
