export interface MobileViewportSample {
  layoutHeight: number
  visualHeight: number
  width: number
  scale: number
  inputFocused: boolean
}

export interface MobileKeyboardState {
  baselineHeight: number
  width: number
  keyboardOpen: boolean
}

// Browser toolbar changes and rounding should not be mistaken for a keyboard.
const KEYBOARD_MIN_SHRINK = 100
const WIDTH_CHANGE_THRESHOLD = 40

export function updateMobileKeyboardState(
  previous: MobileKeyboardState | undefined,
  sample: MobileViewportSample,
): MobileKeyboardState {
  const { layoutHeight, visualHeight, width, scale, inputFocused } = sample
  const currentHeight = Math.max(layoutHeight, visualHeight)
  const sameWidth = !!previous && Math.abs(previous.width - width) < WIDTH_CHANGE_THRESHOLD
  const wasOpen = sameWidth && previous!.keyboardOpen
  const baselineHeight = sameWidth && (inputFocused || wasOpen)
    ? Math.max(previous!.baselineHeight, currentHeight)
    : currentHeight
  const keyboardOpen = (inputFocused || wasOpen)
    && Math.abs(scale - 1) < 0.05
    && baselineHeight - visualHeight >= KEYBOARD_MIN_SHRINK

  return { baselineHeight, width, keyboardOpen }
}

/** The visual viewport and the root rect both use layout-viewport coordinates.
 * pageTop instead includes document scrolling, which Safari may do on focus.
 */
export function getChatViewport(
  visualViewport: Pick<VisualViewport, 'height' | 'offsetTop'> | null | undefined,
  layoutHeight: number,
  rootTop: number,
): { height: number; top: number } {
  if (!visualViewport || visualViewport.height <= 0) return { height: layoutHeight, top: 0 }
  return {
    height: visualViewport.height,
    top: visualViewport.offsetTop - rootTop,
  }
}
