import { useMemo } from 'react'
import { useWindowDimensions } from 'react-native'
import { layoutScale, scaleLayoutStyles } from './responsiveLayout'


export function useResponsiveStyles<T extends Record<string, object>>(styles: T): T {

    const { width } = useWindowDimensions()
    const scale = layoutScale(width)
    return useMemo(() => scaleLayoutStyles(styles, scale), [styles, scale])
}
