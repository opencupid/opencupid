import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMockPrisma } from '../../test-utils/prisma'

vi.mock('@prisma/client', () => ({ Prisma: {}, PrismaClient: class {} }))
vi.mock('@/services/matchQueue.service', () => ({
  lockMatchQueue: vi.fn(),
  closeEntry: vi.fn(),
  reopenAfterSmile: vi.fn(),
}))

// The like flow with the real restricted-photo grant: one payload serves both
// ends, so both profiles are cut to the pair's eligibility.

let service: any
let mockPrisma: any

const datingRow = (id: string, eligible: boolean) => ({
  id,
  isDatingActive: eligible,
  birthday: new Date(new Date().getFullYear() - 30, 0, 1),
  gender: id === 'liker' ? 'female' : 'male',
  hasKids: 'no',
  prefAgeMin: 25,
  prefAgeMax: 40,
  prefGender: id === 'liker' ? ['male'] : ['female'],
  prefKids: [],
})

const image = (id: string, storagePath: string) => ({
  id,
  storagePath,
  mimeType: 'image/webp',
  altText: '',
  blurhash: '',
  width: null,
  height: null,
  position: 0,
})

const withGallery = (id: string) => ({
  id,
  publicName: id,
  profileImages: [
    { isRestricted: true, image: image(`${id}-r`, `${id}/r`) },
    { isRestricted: false, image: image(`${id}-u`, `${id}/u`) },
  ],
})

beforeEach(async () => {
  vi.resetModules()
  mockPrisma = createMockPrisma()
  vi.doMock('../../lib/prisma', () => ({ prisma: mockPrisma }))
  vi.doMock('../../services/messaging.service', () => ({
    MessageService: { getInstance: () => ({ acceptConversationOnMatch: vi.fn() }) },
  }))
  vi.doMock('@/services/image.service', () => ({
    ImageService: {
      getInstance: () => ({
        getImageUrls: (img: { storagePath: string }) => [{ size: 'thumb', url: img.storagePath }],
      }),
    },
  }))
  const module = await import('../../services/interaction.service')
  ;(module.InteractionService as any).instance = undefined
  service = module.InteractionService.getInstance()

  mockPrisma.$transaction.mockImplementation(async (fn: (tx: any) => any) =>
    fn({
      // Eligible when the smile is saved; mockPrisma has the pair as it is afterwards.
      profile: {
        findFirst: vi.fn().mockResolvedValue({ id: 'target' }),
        findMany: vi.fn().mockResolvedValue([datingRow('liker', true), datingRow('target', true)]),
      },
      hiddenProfile: { deleteMany: vi.fn() },
      likedProfile: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockResolvedValue({ createdAt: new Date(), isNew: true }),
      },
    })
  )
  mockPrisma.likedProfile.findUnique.mockResolvedValue(null)
  mockPrisma.profile.findUniqueOrThrow.mockImplementation(async ({ where }: any) =>
    withGallery(where.id)
  )
})

const urls = (profile: any) => profile.profileImages.map((i: any) => i.variants[0].url)

describe('InteractionService.like restricted photos', () => {
  it('gives both ends the first photo when the pair is eligible', async () => {
    mockPrisma.profile.findMany.mockResolvedValue([
      datingRow('liker', true),
      datingRow('target', true),
    ])
    const pair = await service.like('liker', 'target')
    expect(urls(pair.to)).toEqual(['target/r', 'target/u'])
    expect(urls(pair.from)).toEqual(['liker/r', 'liker/u'])
  })

  it("drops both ends' restricted photos when the pair stops being eligible right after", async () => {
    mockPrisma.profile.findMany.mockResolvedValue([
      datingRow('liker', true),
      datingRow('target', false),
    ])
    const pair = await service.like('liker', 'target')
    expect(urls(pair.to)).toEqual(['target/u'])
    // pair.from is also the target's WebSocket payload.
    expect(urls(pair.from)).toEqual(['liker/u'])
  })
})

describe('InteractionService lists restricted photos', () => {
  it('cuts each profile in the inbox to its own pair with the viewer', async () => {
    mockPrisma.profile.findMany.mockResolvedValue([
      datingRow('liker', true),
      datingRow('match', true),
      datingRow('other', false),
    ])
    const received = (fromId: string) => ({
      id: `like-${fromId}`,
      fromId,
      from: { ...withGallery(fromId), likesReceived: [{ id: 'mine' }] },
      createdAt: new Date(),
      seenAt: null,
    })
    mockPrisma.likedProfile.findMany.mockResolvedValue([received('match'), received('other')])
    const items = await service.getInbox('liker', true)
    expect(items.map((i: any) => urls(i.profile))).toEqual([['match/r', 'match/u'], ['other/u']])
  })
})
