import type { BvTriggerableEvent } from 'bootstrap-vue-next'

/**
 * `@shown` handler for a BOffcanvas the user opens. BOffcanvas only hears
 * Escape while the focus is inside it, so the panel takes the focus on opening.
 *
 * Use it with `:focus="false"`: the built-in autofocus would also take the
 * focus away from content that has claimed it, such as the message box.
 */
export function focusPanel({ target }: BvTriggerableEvent) {
  const panel = target as HTMLElement | null
  if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true })
}
