import { vi } from 'vitest'

/**
 * Lets the real BOffcanvas run in jsdom: focus-trap skips elements without
 * client rects, and BottomSheet slides with the Web Animations API.
 */
export function stubOffcanvasLayout() {
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
  Element.prototype.animate = vi.fn(() => {
    const animation = { cancel: vi.fn(), onfinish: null as (() => void) | null }
    queueMicrotask(() => animation.onfinish?.())
    return animation as unknown as Animation
  })
}

/** Press Escape the way a browser does: on whichever element has focus. */
export function pressEscape() {
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
  )
}
