import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/assets/icons/interface/play.svg', () => ({ default: { template: '<span />' } }))
vi.mock('@/assets/icons/interface/pause.svg', () => ({ default: { template: '<span />' } }))

import VoiceMessage from '../VoiceMessage.vue'

const attachment = {
  id: 'att-1',
  createdAt: new Date(),
  url: '/audio.webm',
  mimeType: 'audio/webm',
  fileSize: 1024,
  duration: 5,
}

const BButton = {
  name: 'BButton',
  props: ['disabled'],
  emits: ['click'],
  template: '<button :disabled="disabled" @click="$emit(\'click\')"><slot /></button>',
}

function mountPlayer() {
  const wrapper = mount(VoiceMessage, {
    props: { attachment },
    global: { stubs: { BButton } },
  })
  // jsdom never loads media; signal readiness so the play button is enabled
  wrapper.find('audio').element.dispatchEvent(new Event('loadeddata'))
  return wrapper
}

describe('VoiceMessage', () => {
  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe')
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  })

  it('emits played only on the first playback', async () => {
    const wrapper = mountPlayer()
    await wrapper.vm.$nextTick()
    const button = wrapper.find('button')

    await button.trigger('click') // play
    await button.trigger('click') // pause
    await button.trigger('click') // resume

    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2)
    expect(wrapper.emitted('played')).toHaveLength(1)
  })
})
