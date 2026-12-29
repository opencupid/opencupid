import { mount } from '@vue/test-utils'
import { describe, it, expect, vi } from 'vitest'

vi.mock('../image/ImageTag.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/features/shared/icons/DoodleIcons.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/features/images/components/BlurhashImage.vue', () => ({
  default: {
    name: 'BlurhashImage',
    template: '<div class="blurhash-image-stub" />',
    props: ['image', 'variant', 'imgClass'],
  },
}))
vi.mock('vue3-carousel', () => ({
  Carousel: {
    name: 'Carousel',
    template: '<div class="carousel-stub"><slot /><slot name="addons" /></div>',
    props: ['modelValue', 'itemsToShow', 'snapAlign', 'touchDrag', 'mouseDrag'],
  },
  Slide: { template: '<div class="slide"><slot /></div>' },
  Navigation: { template: '<div class="nav-stub" />' },
  Pagination: { template: '<div class="pagination-stub" />' },
}))

import ImageCarousel from '../ImageCarousel.vue'

const makeImages = (count = 3, withBlurhash = false) =>
  Array.from({ length: count }, (_, i) => ({
    id: String(i + 1),
    position: i,
    variants: [{ size: 'original', url: `/img${i}` }],
    blurhash: withBlurhash ? 'LEHV6nWB2yk8pyo0adR*.7kCMdnj' : null,
  }))

const mountCarousel = (images = makeImages()) =>
  mount(ImageCarousel, {
    props: { images: images as any },
    global: {
      stubs: {
        BModal: { template: '<div class="modal-stub"><slot /></div>' },
      },
    },
  })

describe('ImageCarousel', () => {
  it('opens fullscreen on image click', () => {
    const wrapper = mountCarousel()
    ;(wrapper.vm as any).handleImageClick()
    expect((wrapper.vm as any).showFullscreen).toBe(true)
  })

  it('opens fullscreen preserving current slide index', () => {
    const wrapper = mountCarousel()
    const vm = wrapper.vm as any
    vm.inlineSlide = 2
    vm.handleImageClick()
    expect(vm.inlineSlide).toBe(2)
    expect(vm.showFullscreen).toBe(true)
  })

  it('closes fullscreen on click', () => {
    const wrapper = mountCarousel()
    const vm = wrapper.vm as any
    vm.handleImageClick()
    expect(vm.showFullscreen).toBe(true)
    vm.showFullscreen = false
    expect(vm.showFullscreen).toBe(false)
  })

  it('resets inlineSlide when images change', async () => {
    const wrapper = mountCarousel()
    const vm = wrapper.vm as any
    vm.inlineSlide = 2
    await wrapper.setProps({ images: makeImages(4) as any })
    expect(vm.inlineSlide).toBe(0)
  })

  it('renders inline and fullscreen slides through BlurhashImage', () => {
    const images = makeImages(2, true)
    const wrapper = mountCarousel(images)
    const all = wrapper.findAllComponents({ name: 'BlurhashImage' })
    const inline = all.filter((c) => c.props('variant') === 'profile')
    const full = all.filter((c) => c.props('variant') === 'full')
    expect(inline).toHaveLength(2)
    expect(full).toHaveLength(2)
    expect(inline[0]!.props('image')).toEqual(images[0])
    expect(full[1]!.props('image')).toEqual(images[1])
  })
})

describe('ImageCarousel photo navigation', () => {
  const mountWith = (photoNavigation?: 'swipe' | 'tap', count = 3) =>
    mount(ImageCarousel, {
      props: { images: makeImages(count) as any, photoNavigation },
      global: {
        stubs: {
          FullscreenImageModal: {
            name: 'FullscreenImageModal',
            props: ['modelValue'],
            template: '<div />',
          },
        },
      },
    })

  const tap = async (wrapper: ReturnType<typeof mountWith>, clientX: number) => {
    wrapper.element.getBoundingClientRect = () => ({ left: 100, width: 200 }) as DOMRect
    await wrapper.find('.slide').trigger('click', { clientX })
    return wrapper.findComponent({ name: 'Carousel' }).props('modelValue')
  }

  it('tap: the right half shows the next photo, the left half the previous, round the ends', async () => {
    const wrapper = mountWith('tap')

    expect(await tap(wrapper, 250)).toBe(1)
    expect(await tap(wrapper, 250)).toBe(2)
    expect(await tap(wrapper, 250)).toBe(0)
    expect(await tap(wrapper, 150)).toBe(2)
    expect(await tap(wrapper, 150)).toBe(1)
  })

  it('tap: has no full-screen view and no dragging', async () => {
    const wrapper = mountWith('tap')
    await tap(wrapper, 250)

    expect(wrapper.findComponent({ name: 'FullscreenImageModal' }).exists()).toBe(false)
    const carousel = wrapper.findComponent({ name: 'Carousel' })
    expect(carousel.props('touchDrag')).toBe(false)
    expect(carousel.props('mouseDrag')).toBe(false)
  })

  it('tap: marks which photo is showing, when there are several', async () => {
    const wrapper = mountWith('tap')
    await tap(wrapper, 250)
    const active = wrapper.findAll('.photo-mark').map((m) => m.classes('active'))

    expect(active).toEqual([false, true, false])
    expect(mountWith('tap', 1).find('.photo-mark').exists()).toBe(false)
  })

  it.each([undefined, 'swipe'] as const)(
    'swipe (%s): a tap opens full screen and touch dragging is on',
    async (mode) => {
      const wrapper = mountWith(mode)

      expect(await tap(wrapper, 250)).toBe(0)
      expect(wrapper.findComponent({ name: 'FullscreenImageModal' }).props('modelValue')).toBe(true)
      expect(wrapper.findComponent({ name: 'Carousel' }).props('touchDrag')).toBe(true)
      expect(wrapper.find('.photo-mark').exists()).toBe(false)
    }
  )
})
