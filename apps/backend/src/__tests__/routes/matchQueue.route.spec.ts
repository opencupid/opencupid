import { beforeEach, describe, expect, it, vi } from 'vitest'

const service = vi.hoisted(() => ({ getQueue: vi.fn(), hasNew: vi.fn(), markShown: vi.fn() }))
vi.mock('@/services/matchQueue.service', () => service)
const getProfileById = vi.hoisted(() => vi.fn())
vi.mock('@/services/profile.service', () => ({
  ProfileService: { getInstance: () => ({ getProfileById }) },
}))

import matchQueueRoutes from '../../api/routes/matchQueue.route'
import { MockFastify, MockReply } from '../../test-utils/fastify'

const TARGET = 'cm000000000000000000000p2'

let fastify: MockFastify
let reply: MockReply
let options: Record<string, any>

const call = (route: string, sessionSaysDating = true) =>
  fastify.routes[route]!(
    {
      session: {
        profileId: 'viewer-1',
        lang: 'hu',
        profile: { isDatingActive: sessionSaysDating },
      },
      params: { profileId: TARGET },
    },
    reply
  )

beforeEach(async () => {
  vi.resetAllMocks()
  getProfileById.mockResolvedValue({ isDatingActive: true })
  fastify = new MockFastify()
  reply = new MockReply()
  const get = vi.spyOn(fastify, 'get')
  const post = vi.spyOn(fastify, 'post')
  await matchQueueRoutes(fastify as any, {})
  options = Object.fromEntries([
    ...get.mock.calls.map(([path, opts]) => [`GET ${path}`, opts]),
    ...post.mock.calls.map(([path, opts]) => [`POST ${path}`, opts]),
  ])
})

describe('match queue routes', () => {
  it.each([
    ['GET /', 25],
    ['GET /status', 25],
    ['POST /:profileId/shown', 60],
  ])('%s authenticates and allows %i requests per minute', (route, max) => {
    expect(options[route].onRequest).toEqual([fastify.authenticate])
    expect(options[route].config.rateLimit).toMatchObject({ max, timeWindow: '1 minute' })
  })

  it.each(['GET /', 'GET /status'])('%s returns 403 when dating is off', async (route) => {
    getProfileById.mockResolvedValue({ isDatingActive: false })

    await call(route)

    expect(reply.statusCode).toBe(403)
    expect(service.getQueue).not.toHaveBeenCalled()
    expect(service.hasNew).not.toHaveBeenCalled()
  })

  it.each(['GET /', 'GET /status'])(
    '%s works when dating was switched on on another device',
    async (route) => {
      await call(route, false)

      expect(getProfileById).toHaveBeenCalledExactlyOnceWith('viewer-1')
      expect(reply.statusCode).toBe(200)
    }
  )

  it.each(['GET /', 'GET /status'])('%s returns 500 when that check fails', async (route) => {
    getProfileById.mockRejectedValue(new Error('boom'))

    await call(route)

    expect(reply.statusCode).toBe(500)
  })

  it("GET / returns the viewer's queue in their language", async () => {
    const items = [{ profile: { id: 'p2' }, smiledAtMe: false }]
    service.getQueue.mockResolvedValue(items)

    await call('GET /')

    expect(service.getQueue).toHaveBeenCalledWith('viewer-1', 'hu')
    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toEqual({ success: true, items })
  })

  it('GET /status returns whether someone is new to the viewer', async () => {
    service.hasNew.mockResolvedValue(true)

    await call('GET /status')

    expect(service.hasNew).toHaveBeenCalledWith('viewer-1')
    expect(reply.payload).toEqual({ success: true, hasNew: true })
  })

  it("POST /:profileId/shown marks the card in the viewer's own queue", async () => {
    await call('POST /:profileId/shown')

    expect(service.markShown).toHaveBeenCalledWith('viewer-1', TARGET)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toEqual({ success: true })
  })

  it.each([
    ['GET /', 'getQueue'],
    ['GET /status', 'hasNew'],
    ['POST /:profileId/shown', 'markShown'],
  ] as const)('%s returns 500 when the service fails', async (route, method) => {
    service[method].mockRejectedValue(new Error('boom'))

    await call(route)

    expect(reply.statusCode).toBe(500)
  })
})
