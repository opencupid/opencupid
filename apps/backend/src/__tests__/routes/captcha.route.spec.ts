import { describe, it, expect, beforeEach, vi } from 'vitest'
import { MockFastify, MockReply } from '../../test-utils/fastify'

const createChallenge = vi.hoisted(() => vi.fn())
const appConfig = vi.hoisted(() => ({ NODE_ENV: 'development', ALTCHA_HMAC_KEY: 'k' }))

vi.mock('altcha-lib', () => ({ createChallenge }))
vi.mock('@/lib/appconfig', () => ({ appConfig }))

async function challengeMaxNumber(nodeEnv: string) {
  appConfig.NODE_ENV = nodeEnv
  vi.resetModules()
  const { default: captchaRoutes } = await import('../../api/routes/captcha.route')
  const fastify = new MockFastify()
  await captchaRoutes(fastify as any, {})
  await fastify.routes['GET /challenge']({} as any, new MockReply() as any)
  return createChallenge.mock.lastCall![0].maxNumber
}

beforeEach(() => {
  createChallenge.mockReset().mockResolvedValue({ challenge: 'c' })
})

describe('GET /challenge', () => {
  it('issues full-strength challenges outside the test environment', async () => {
    expect(await challengeMaxNumber('production')).toBe(50_000)
    expect(await challengeMaxNumber('development')).toBe(50_000)
  })

  it('issues trivial challenges in the test environment', async () => {
    expect(await challengeMaxNumber('test')).toBe(10)
  })
})
