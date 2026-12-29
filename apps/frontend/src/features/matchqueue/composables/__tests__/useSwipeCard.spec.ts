import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, nextTick, ref } from 'vue'

import { drag, pointer } from '../../__tests__/pointer'
import { useSwipeCard } from '../useSwipeCard'

const onCommit = vi.fn()

async function mountCard() {
  const wrapper = mount(
    defineComponent({
      setup() {
        const el = ref<HTMLElement | null>(null)
        return { el, ...useSwipeCard(el, onCommit) }
      },
      template: '<div ref="el"><img /></div>',
    })
  )
  await nextTick() // the listeners are attached after the mount
  return { vm: wrapper.vm, el: wrapper.element, img: wrapper.find('img').element }
}

beforeEach(() => {
  onCommit.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useSwipeCard', () => {
  it.each([
    ['right', 300, 'smile'],
    ['left', 100, 'pass'],
  ])('commits after 100 px to the %s', async (_direction, x, outcome) => {
    const { vm, el } = await mountCard()
    drag(el, [200, 50], [x, 50])

    expect(onCommit).toHaveBeenCalledExactlyOnceWith(outcome)
    expect(vm.offsetX).toBe(x - 200) // the card leaves from where it was let go
    expect(vm.isDragging).toBe(false)
  })

  it.each([299, 101])('springs back after 99 px (to x = %i)', async (x) => {
    const { vm, el } = await mountCard()
    pointer(el, 'pointerdown', [200, 50])
    pointer(el, 'pointermove', [x, 50])
    expect(vm.offsetX).toBe(x - 200)
    expect(vm.isDragging).toBe(true)

    pointer(el, 'pointerup', [x, 50])

    expect(onCommit).not.toHaveBeenCalled()
    expect(vm.offsetX).toBe(0)
    expect(vm.isDragging).toBe(false)
  })

  it('goes by where the drag ends, not by how far it got', async () => {
    const { el } = await mountCard()
    drag(el, [200, 50], [350, 50], [220, 50])

    expect(onCommit).not.toHaveBeenCalled()
  })

  it('ignores a mostly vertical move, even when it turns sideways later', async () => {
    const { vm, el } = await mountCard()
    pointer(el, 'pointerdown', [200, 50])
    pointer(el, 'pointermove', [210, 90])
    pointer(el, 'pointermove', [350, 90])
    expect(vm.offsetX).toBe(0)
    expect(vm.isDragging).toBe(false)

    pointer(el, 'pointerup', [350, 90])

    expect(onCommit).not.toHaveBeenCalled()
  })

  it('springs back when the browser takes the gesture over', async () => {
    const { vm, el } = await mountCard()
    pointer(el, 'pointerdown', [200, 50])
    pointer(el, 'pointermove', [350, 50])
    pointer(el, 'pointercancel', [350, 50])
    expect(vm.offsetX).toBe(0)

    pointer(el, 'pointermove', [360, 50])
    pointer(el, 'pointerup', [360, 50])

    expect(onCommit).not.toHaveBeenCalled()
    expect(vm.offsetX).toBe(0)
  })

  describe('after a scroll that the browser took over', () => {
    const scroll = (el: Element) => {
      pointer(el, 'pointerdown', [200, 50])
      pointer(el, 'pointermove', [200, 70])
      pointer(el, 'pointercancel', [200, 70])
    }

    it('takes the direction from the whole start of a swipe, not its first pixel', async () => {
      const { el } = await mountCard()
      scroll(el)
      drag(el, [200, 50], [201, 51], [350, 52])

      expect(onCommit).toHaveBeenCalledExactlyOnceWith('smile')
    })

    it('does not take a tap that moves a pixel for a drag', async () => {
      const { vm, el } = await mountCard()
      scroll(el)
      drag(el, [200, 50], [201, 50])

      expect(vm.wasDragged).toBe(false)
      expect(vm.offsetX).toBe(0)
    })
  })

  it('gives up the drag when a second finger comes down', async () => {
    const { vm, el } = await mountCard()
    pointer(el, 'pointerdown', [200, 50])
    pointer(el, 'pointermove', [250, 50])
    pointer(el, 'pointerdown', [20, 50], { pointerId: 2, isPrimary: false })
    pointer(el, 'pointermove', [260, 50])
    pointer(el, 'pointerup', [260, 50])

    expect(onCommit).not.toHaveBeenCalled()
    expect(vm.offsetX).toBe(0)
  })

  it('reports the drag until the click that ends it has passed', async () => {
    vi.useFakeTimers()
    const { vm, el, img } = await mountCard()
    const seenByClick: boolean[] = []
    el.addEventListener('click', () => seenByClick.push(vm.wasDragged))

    drag(img, [200, 50], [250, 50])
    img.click()
    vi.runAllTimers()
    img.click()

    expect(seenByClick).toEqual([true, false])
  })

  it('forgets a drag that no click followed at the next press', async () => {
    const { vm, el } = await mountCard()
    drag(el, [200, 50], [250, 50])
    expect(vm.wasDragged).toBe(true)

    pointer(el, 'pointerdown', [200, 50])

    expect(vm.wasDragged).toBe(false)
  })
})
