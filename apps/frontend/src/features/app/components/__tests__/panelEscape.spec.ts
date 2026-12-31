import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { pressEscape, stubOffcanvasLayout } from '@/tests/offcanvas'

// These run the real BOffcanvas: it listens for Escape on its own element, so
// a panel only closes if opening it moved the keyboard focus inside.

const mocks = vi.hoisted(() => ({ replace: vi.fn() }))
const drawerType = ref<'profile' | 'inbox' | null>(null)

vi.mock('@/lib/responsive', () => ({ isMdUp: ref(true) }))
vi.mock('vue-router', () => ({ useRouter: () => ({ replace: mocks.replace }) }))
vi.mock('@/features/app/composables/useAppShellState', () => ({
  useAppShellState: () => ({ drawerType }),
}))
vi.mock('@/features/myprofile/components/ProfilePanel.vue', () => ({
  default: { name: 'ProfilePanel', template: '<button>profile</button>' },
}))
vi.mock('@/features/messaging/components/InboxPanel.vue', () => ({
  default: { name: 'InboxPanel', template: '<button>inbox</button>' },
}))

import BottomSheet from '../BottomSheet.vue'
import DetailPanelOrchestrator from '../DetailPanelOrchestrator.vue'
import OwnerDrawerOrchestrator from '../OwnerDrawerOrchestrator.vue'
import { useDetailPanel } from '@/features/app/composables/useDetailPanel'

const Content = defineComponent({ setup: () => () => h('button', 'content') })

const mountOptions = {
  attachTo: document.body,
  global: { stubs: { transition: false }, mocks: { $t: (k: string) => k } },
}

// The slide-in animation can outlast waitFor's default 1s on a busy machine.
const waitFor = <T>(check: () => T) => vi.waitFor(check, { timeout: 4000 })

async function expectFocusInside(selector: string) {
  await waitFor(() =>
    expect(document.querySelector(selector)?.contains(document.activeElement)).toBe(true)
  )
}

enableAutoUnmount(afterEach)

describe('Escape closes an open panel', () => {
  let opener: HTMLButtonElement

  beforeEach(() => {
    stubOffcanvasLayout()
    mocks.replace.mockClear()
    drawerType.value = null
    opener = document.body.appendChild(document.createElement('button'))
    opener.focus()
  })

  afterEach(() => {
    useDetailPanel().close()
    useDetailPanel().notifyHidden()
    opener.remove()
    vi.restoreAllMocks()
  })

  it('closes the detail drawer', async () => {
    const panel = useDetailPanel()
    mount(DetailPanelOrchestrator, mountOptions)
    panel.show(Content)
    await expectFocusInside('.detail-panel')
    pressEscape()
    await waitFor(() => expect(panel.isOpen.value).toBe(false))
  })

  it('closes the owner drawer', async () => {
    mount(OwnerDrawerOrchestrator, mountOptions)
    drawerType.value = 'inbox'
    await expectFocusInside('.owner-drawer')
    pressEscape()
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith({ name: 'Browse' }))
  })

  it('leaves the focus on content that claimed it while the drawer was opening', async () => {
    const wrapper = mount(OwnerDrawerOrchestrator, mountOptions)
    drawerType.value = 'inbox'
    const button = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('.owner-drawer button')
      expect(el).not.toBeNull()
      return el!
    })
    button.focus()
    await waitFor(() =>
      expect(wrapper.findComponent({ name: 'BOffcanvas' }).emitted('shown')).toBeTruthy()
    )
    expect(document.activeElement).toBe(button)
  })

  it('leaves the focus in a dialog that opened while the drawer was opening', async () => {
    const wrapper = mount(OwnerDrawerOrchestrator, mountOptions)
    drawerType.value = 'profile'
    await waitFor(() => expect(document.querySelector('.owner-drawer')).not.toBeNull())
    const modal = document.body.appendChild(document.createElement('div'))
    modal.className = 'modal'
    const input = modal.appendChild(document.createElement('input'))
    input.focus()
    await waitFor(() =>
      expect(wrapper.findComponent({ name: 'BOffcanvas' }).emitted('shown')).toBeTruthy()
    )
    const focused = document.activeElement
    modal.remove()
    expect(focused).toBe(input)
  })

  it('closes the bottom sheet', async () => {
    const wrapper = mount(BottomSheet, {
      ...mountOptions,
      props: { modelValue: false },
      slots: { default: '<button>content</button>' },
    })
    await wrapper.setProps({ modelValue: true })
    await nextTick()
    await expectFocusInside('.bottom-sheet')
    pressEscape()
    await waitFor(() => expect(wrapper.emitted('update:modelValue')).toEqual([[false]]))
  })
})
