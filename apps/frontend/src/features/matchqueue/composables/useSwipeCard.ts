import { ref, type Ref } from 'vue'
import { useEventListener, usePointerSwipe } from '@vueuse/core'

export type SwipeOutcome = 'smile' | 'pass'

/** How far a card must be dragged for letting go to count. */
export const SWIPE_COMMIT_PX = 100
/** Movement below this is a tap. */
const DRAG_START_PX = 10

/**
 * Drags a card sideways: right to smile, left to pass. Vertical movement is
 * left to scrolling. The target, and anything scrolling inside it, needs
 * `touch-action: pan-y`, or the browser takes over sideways drags.
 */
export function useSwipeCard(
  target: Ref<HTMLElement | null>,
  onCommit: (outcome: SwipeOutcome) => void
) {
  /** Keeps its last value after a commit, so the card can leave from there. */
  const offsetX = ref(0)
  const isDragging = ref(false)
  /** True until the click after a drag has passed, so the card can ignore it. */
  const wasDragged = ref(false)

  // The pointer being followed; null between drags and once one is given up.
  let pointerId: number | null = null
  // Decided when the drag starts: null until then.
  let isSideways: boolean | null = null

  function release() {
    pointerId = null
    isSideways = null
    isDragging.value = false
  }

  const { distanceX, distanceY } = usePointerSwipe(target, {
    threshold: DRAG_START_PX,
    disableTextSelect: true,
    onSwipeStart(e) {
      release()
      offsetX.value = 0
      wasDragged.value = false
      // A second finger ends the drag.
      if (e.isPrimary) pointerId = e.pointerId
    },
    onSwipe(e) {
      if (e.pointerId !== pointerId) return
      // After a pointercancel, usePointerSwipe skips its own threshold: it goes
      // on treating the next press as swiping until a pointerup.
      const distance = Math.max(Math.abs(distanceX.value), Math.abs(distanceY.value))
      if (isSideways === null && distance < DRAG_START_PX) return
      isSideways ??= Math.abs(distanceX.value) > Math.abs(distanceY.value)
      wasDragged.value = true
      if (!isSideways) return
      isDragging.value = true
      offsetX.value = -distanceX.value
    },
    onSwipeEnd(e) {
      if (e.pointerId !== pointerId) return
      release()
      if (Math.abs(offsetX.value) >= SWIPE_COMMIT_PX) onCommit(offsetX.value > 0 ? 'smile' : 'pass')
      else offsetX.value = 0
    },
  })

  // The browser took the gesture over, e.g. to scroll. usePointerSwipe misses it.
  useEventListener(target, 'pointercancel', () => {
    release()
    offsetX.value = 0
    wasDragged.value = false
  })

  // Not at once: the card's own click listeners still have to see it.
  useEventListener(target, 'click', () => setTimeout(() => (wasDragged.value = false)), {
    capture: true,
  })

  return { offsetX, isDragging, wasDragged }
}
