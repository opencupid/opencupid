// jsdom has no pointer capture.
HTMLElement.prototype.setPointerCapture ??= () => {}

type Point = [x: number, y: number]

export function pointer(
  el: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  [clientX, clientY]: Point,
  init: PointerEventInit = {}
) {
  const buttons = type === 'pointerdown' || type === 'pointermove' ? 1 : 0
  el.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      pointerId: 1,
      isPrimary: true,
      buttons,
      clientX,
      clientY,
      ...init,
    })
  )
}

/** Presses at the first point, moves through the others and releases at the last. */
export function drag(el: Element, first: Point, ...moves: Point[]) {
  pointer(el, 'pointerdown', first)
  for (const point of moves) pointer(el, 'pointermove', point)
  pointer(el, 'pointerup', moves.at(-1)!)
}
