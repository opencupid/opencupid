import { mount } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'

const state = ref<'idle' | 'recording' | 'completed' | 'error'>('idle')
const duration = ref(0)
const audioBlob = ref<Blob | null>(null)
const stoppedAtMax = ref(false)
const startRecording = vi.fn()
const stopRecording = vi.fn()
const cancelRecording = vi.fn()

vi.mock('@/features/shared/composables/useVoiceRecorder', () => ({
  WARNING_SECONDS: 5,
  useVoiceRecorder: () => ({
    isSupported: ref(true),
    state,
    duration,
    audioBlob,
    error: ref(null),
    micNotFound: ref(false),
    stoppedAtMax,
    startRecording,
    stopRecording,
    cancelRecording,
    reset: vi.fn(),
    formatDuration: (s?: number) => {
      const secs = s ?? duration.value
      return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
    },
  }),
}))

vi.mock('@/assets/icons/interface/mic-2.svg', () => ({ default: { template: '<span />' } }))
vi.mock('@/assets/icons/interface/delete.svg', () => ({ default: { template: '<span />' } }))
vi.mock('@/assets/icons/interface/send.svg', () => ({ default: { template: '<span />' } }))

import VoiceRecorder from '../VoiceRecorder.vue'

const BButtonStub = {
  name: 'BButton',
  props: ['disabled'],
  emits: ['click'],
  template: '<button :disabled="disabled" @click="$emit(\'click\')"><slot /></button>',
}

function mountRecorder() {
  return mount(VoiceRecorder, {
    props: { maxDuration: 120 },
    global: {
      stubs: { BButton: BButtonStub, BProgress: true, BSpinner: true },
      mocks: { $t: (key: string) => key },
    },
  })
}

describe('VoiceRecorder', () => {
  beforeEach(() => {
    state.value = 'idle'
    duration.value = 0
    audioBlob.value = null
    stoppedAtMax.value = false
    vi.clearAllMocks()
  })

  it('shows only the mic button when idle', async () => {
    const wrapper = mountRecorder()
    expect(wrapper.find('[data-testid="voice-record"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="voice-recording-bar"]').exists()).toBe(false)

    await wrapper.find('[data-testid="voice-record"]').trigger('click')
    expect(startRecording).toHaveBeenCalledOnce()
  })

  it('shows discard, timer and send controls while recording', async () => {
    const wrapper = mountRecorder()
    state.value = 'recording'
    duration.value = 6
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="voice-record"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="voice-timer"]').text()).toBe('0:06')
    expect(wrapper.find('[data-testid="voice-send"]').text()).toContain(
      'messaging.send_message_button'
    )
    expect(wrapper.emitted('recording:started')).toHaveLength(1)
  })

  it('stops the recording when send is clicked', async () => {
    const wrapper = mountRecorder()
    state.value = 'recording'
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="voice-sending"]').exists()).toBe(false)
    await wrapper.find('[data-testid="voice-send"]').trigger('click')
    expect(stopRecording).toHaveBeenCalledOnce()
  })

  it('discards the recording and emits cancelled', async () => {
    const wrapper = mountRecorder()
    state.value = 'recording'
    await wrapper.vm.$nextTick()

    await wrapper.find('[data-testid="voice-discard"]').trigger('click')
    expect(cancelRecording).toHaveBeenCalledOnce()
    expect(wrapper.emitted('recording:cancelled')).toHaveLength(1)
  })

  it('counts down the remaining seconds near max duration', async () => {
    const wrapper = mountRecorder()
    state.value = 'recording'
    duration.value = 114
    await wrapper.vm.$nextTick()
    const timer = () => wrapper.find('[data-testid="voice-timer"]')
    expect(timer().text()).toBe('1:54')
    expect(timer().classes()).not.toContain('text-danger')

    duration.value = 116
    await wrapper.vm.$nextTick()
    expect(timer().text()).toBe('0:04')
    expect(timer().classes()).toContain('text-danger')
  })

  it('keeps the bar with send disabled while the completed recording is sent', async () => {
    const wrapper = mountRecorder()
    state.value = 'recording'
    await wrapper.vm.$nextTick()
    audioBlob.value = new Blob(['a'])
    duration.value = 3
    state.value = 'completed'
    await wrapper.vm.$nextTick()

    expect(wrapper.emitted('recording:completed')?.[0]).toEqual([audioBlob.value, 3])
    expect(wrapper.find('[data-testid="voice-send"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-testid="voice-sending"]').exists()).toBe(true)
  })

  it('emits maxed when auto-stopped at max duration', async () => {
    const wrapper = mountRecorder()
    state.value = 'recording'
    await wrapper.vm.$nextTick()
    audioBlob.value = new Blob(['a'])
    duration.value = 120
    stoppedAtMax.value = true
    state.value = 'completed'
    await wrapper.vm.$nextTick()

    expect(wrapper.emitted('recording:maxed')).toHaveLength(1)
    expect(wrapper.emitted('recording:completed')).toBeUndefined()
  })
})
