import { mount } from '@vue/test-utils'
import { nextTick, reactive, toRefs } from 'vue'
import { beforeEach, describe, it, expect, vi } from 'vitest'

vi.mock('@/features/app/components/OwnerDrawerOrchestrator.vue', () => ({
  default: { name: 'OwnerDrawerOrchestrator', template: '<div data-testid="orchestrator" />' },
}))

vi.mock('@/features/app/components/DetailPanelOrchestrator.vue', () => ({
  default: {
    name: 'DetailPanelOrchestrator',
    template: '<div data-testid="detail-panel-orchestrator" />',
  },
}))

const ownerProfileState = reactive({ profile: null })
vi.mock('@/features/myprofile/stores/ownerProfileStore', () => ({
  useOwnerProfileStore: () => ownerProfileState,
}))

const authState = reactive({ isLoggedIn: true })
vi.mock('@/features/auth/stores/authStore', () => ({
  useAuthStore: () => authState,
}))

vi.mock('pinia', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pinia')>()
  return { ...actual, storeToRefs: (store: object) => toRefs(store) }
})

import AppShellLayout from '../AppShellLayout.vue'

describe('AppShellLayout', () => {
  beforeEach(() => {
    authState.isLoggedIn = true
  })

  const mountLayout = () =>
    mount(AppShellLayout, {
      global: {
        stubs: {
          RouterView: { template: '<div data-testid="router-view" />' },
          KeepAlive: { template: '<slot />' },
        },
      },
    })

  it('renders a RouterView for route content', () => {
    const wrapper = mountLayout()
    expect(wrapper.find('[data-testid="router-view"]').exists()).toBe(true)
  })

  it('renders OwnerDrawerOrchestrator', () => {
    const wrapper = mountLayout()
    expect(wrapper.find('[data-testid="orchestrator"]').exists()).toBe(true)
  })

  it('renders DetailPanelOrchestrator', () => {
    const wrapper = mountLayout()
    expect(wrapper.find('[data-testid="detail-panel-orchestrator"]').exists()).toBe(true)
  })

  it('renders nothing without a session', () => {
    authState.isLoggedIn = false
    const wrapper = mountLayout()
    expect(wrapper.find('[data-testid="router-view"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="orchestrator"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="detail-panel-orchestrator"]').exists()).toBe(false)
  })

  it('unmounts the route content when the session ends', async () => {
    const unmounted = vi.fn()
    const wrapper = mount(AppShellLayout, {
      global: {
        stubs: {
          RouterView: { template: '<div data-testid="router-view" />', unmounted },
          KeepAlive: { template: '<slot />' },
        },
      },
    })
    expect(wrapper.find('[data-testid="router-view"]').exists()).toBe(true)

    authState.isLoggedIn = false
    await nextTick()

    expect(unmounted).toHaveBeenCalledOnce()
    expect(wrapper.find('[data-testid="router-view"]').exists()).toBe(false)
  })
})
