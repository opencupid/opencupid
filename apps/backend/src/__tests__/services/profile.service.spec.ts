import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMockPrisma } from '../../test-utils/prisma'

let mockPrisma: any = {}
vi.mock('../../lib/prisma', () => ({
  get prisma() {
    return mockPrisma
  },
}))

vi.mock('../../api/mappers/profile.mappers', () => ({
  mapToLocalizedUpserts: vi.fn().mockReturnValue([]),
}))

const mockComputeHidden = vi.hoisted(() => vi.fn())
vi.mock('../../services/profileVisibility.service', () => ({
  computeHiddenFromResults: mockComputeHidden,
}))

vi.mock('../../services/profileMatch.service', () => ({
  ProfileMatchService: {
    getInstance: () => ({
      createDatingPrefsDefaults: vi.fn().mockReturnValue({}),
    }),
  },
}))

const matchQueue = vi.hoisted(() => ({ lockMatchQueue: vi.fn(), disablePair: vi.fn() }))
vi.mock('@/services/matchQueue.service', () => matchQueue)

let service: any

beforeEach(async () => {
  Object.assign(mockPrisma, createMockPrisma())
  // Reset singleton
  const mod = await import('../../services/profile.service')
  ;(mod.ProfileService as any).instance = undefined
  service = mod.ProfileService.getInstance()
})

describe('ProfileService singleton', () => {
  it('returns the same instance', async () => {
    const mod = await import('../../services/profile.service')
    const a = mod.ProfileService.getInstance()
    const b = mod.ProfileService.getInstance()
    expect(a).toBe(b)
  })
})

describe('ProfileService.getProfileByUserId', () => {
  it('calls prisma with correct where clause', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue({ id: 'p1' })
    const result = await service.getProfileByUserId('user1')
    expect(mockPrisma.profile.findUnique).toHaveBeenCalledWith({
      where: { userId: 'user1' },
    })
    expect(result).toEqual({ id: 'p1' })
  })

  it('returns null when profile not found', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue(null)
    const result = await service.getProfileByUserId('missing')
    expect(result).toBeNull()
  })
})

describe('ProfileService.getProfileById', () => {
  it('fetches profile by id', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue({ id: 'p1' })
    const result = await service.getProfileById('p1')
    expect(mockPrisma.profile.findUnique).toHaveBeenCalledWith({
      where: { id: 'p1' },
    })
    expect(result).toEqual({ id: 'p1' })
  })
})

describe('ProfileService.initializeProfiles', () => {
  it('returns existing profile if found', async () => {
    const existing = { id: 'p1', userId: 'u1' }
    mockPrisma.profile.findUnique.mockResolvedValue(existing)
    const result = await service.initializeProfiles('u1')
    expect(result).toBe(existing)
    expect(mockPrisma.profile.create).not.toHaveBeenCalled()
  })

  it('creates new profile when none exists', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue(null)
    const created = { id: 'p2', userId: 'u2', publicName: '' }
    mockPrisma.profile.create.mockResolvedValue(created)
    const result = await service.initializeProfiles('u2')
    expect(mockPrisma.profile.create).toHaveBeenCalledWith({
      data: { userId: 'u2', publicName: '' },
    })
    expect(result).toBe(created)
  })

  it('inserts a PROFILE_UNVETTED flag for new profiles', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue(null)
    mockPrisma.profile.create.mockResolvedValue({ id: 'p-new', userId: 'u1' })
    await service.initializeProfiles('u1')
    expect(mockPrisma.$transaction).toHaveBeenCalled()
    expect(mockPrisma.profileTrustFlag.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        profileId: 'p-new',
        reason: 'PROFILE_UNVETTED',
        flaggedBy: 'system:profile_create',
        evidence: '',
      }),
    })
  })

  it('does NOT insert a flag for existing profiles', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue({ id: 'p-existing', userId: 'u1' })
    await service.initializeProfiles('u1')
    expect(mockPrisma.profileTrustFlag.create).not.toHaveBeenCalled()
    expect(mockPrisma.$transaction).not.toHaveBeenCalled()
  })

  it('catches P2002 from concurrent insert and returns the other caller’s profile', async () => {
    // Two callers race past the existence check. First wins, second hits the unique
    // constraint inside the transaction. The second must NOT throw — it must re-read
    // and return the profile the first caller created (idempotency contract).
    const concurrent = { id: 'p-concurrent', userId: 'u1' }
    mockPrisma.profile.findUnique
      .mockResolvedValueOnce(null) // initial check: nothing yet
      .mockResolvedValueOnce(concurrent) // re-read after P2002
    const { Prisma } = await import('@prisma/client')
    const p2002 = new (Prisma.PrismaClientKnownRequestError as any)('Unique constraint failed', {
      code: 'P2002',
      clientVersion: 'test',
    })
    mockPrisma.profile.create.mockRejectedValue(p2002)

    const result = await service.initializeProfiles('u1')
    expect(result).toBe(concurrent)
  })

  it('rethrows P2002 if even the re-read returns no profile (real invariant breach)', async () => {
    mockPrisma.profile.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(null) // shouldn’t happen, but guard surfaces it as a thrown error
    const { Prisma } = await import('@prisma/client')
    const p2002 = new (Prisma.PrismaClientKnownRequestError as any)('Unique constraint failed', {
      code: 'P2002',
      clientVersion: 'test',
    })
    mockPrisma.profile.create.mockRejectedValue(p2002)

    await expect(service.initializeProfiles('u1')).rejects.toBe(p2002)
  })

  it('rethrows non-P2002 errors unchanged', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue(null)
    const boom = new Error('database is on fire')
    mockPrisma.profile.create.mockRejectedValue(boom)

    await expect(service.initializeProfiles('u1')).rejects.toBe(boom)
  })
})

describe('ProfileService.updateProfileScalars', () => {
  it('calls prisma.profile.update with correct args', async () => {
    const updated = { id: 'p1', publicName: 'Updated' }
    mockPrisma.profile.update.mockResolvedValue(updated)
    const result = await service.updateProfileScalars('u1', { publicName: 'Updated' })
    expect(mockPrisma.profile.update).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      data: { publicName: 'Updated' },
    })
    expect(result).toBe(updated)
  })
})

describe('ProfileService opt-in settings', () => {
  const stored = {
    isPushNotificationEnabled: true,
    profile: { isCallable: false },
    emailPreferences: [
      { scope: 'notifications', granted: true },
      { scope: 'newsletter', granted: true },
    ],
  }
  const expected = {
    isCallable: false,
    isPushNotificationEnabled: true,
    emailPreferences: { notifications: true, reminders: false, newsletter: true },
  }

  function makeTx() {
    return {
      profile: { update: vi.fn() },
      user: { update: vi.fn(), findUniqueOrThrow: vi.fn().mockResolvedValue(stored) },
      emailPreference: { upsert: vi.fn() },
    }
  }

  it('reads the flags and every email scope for a profile', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue({ userId: 'u1' })
    mockPrisma.user.findUniqueOrThrow = vi.fn().mockResolvedValue(stored)

    expect(await service.getOptInSettingsByProfileId('p1')).toEqual(expected)
    expect(mockPrisma.user.findUniqueOrThrow).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'u1' } })
    )
  })

  it('returns null for a missing profile', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue(null)
    expect(await service.getOptInSettingsByProfileId('missing')).toBeNull()
  })

  it('writes only the fields in the payload, email preferences from settings', async () => {
    const tx = makeTx()

    const result = await service.updateOptInSettingsByUserId(tx, 'u1', {
      emailPreferences: { reminders: false },
    })

    expect(tx.profile.update).not.toHaveBeenCalled()
    expect(tx.user.update).not.toHaveBeenCalled()
    expect(tx.emailPreference.upsert).toHaveBeenCalledWith({
      where: { userId_scope: { userId: 'u1', scope: 'reminders' } },
      create: { userId: 'u1', scope: 'reminders', granted: false, source: 'settings' },
      update: { granted: false, source: 'settings' },
    })
    expect(result).toEqual(expected)
  })

  it('updates the profile and user flags', async () => {
    const tx = makeTx()

    await service.updateOptInSettingsByUserId(tx, 'u1', {
      isCallable: true,
      isPushNotificationEnabled: false,
    })

    expect(tx.profile.update).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      data: { isCallable: true },
    })
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { isPushNotificationEnabled: false },
    })
    expect(tx.emailPreference.upsert).not.toHaveBeenCalled()
  })
})

describe('ProfileService.addProfileTag / removeProfileTag', () => {
  it('connects a tag', async () => {
    mockPrisma.profile.update.mockResolvedValue({})
    await service.addProfileTag('p1', 'tag1')
    expect(mockPrisma.profile.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { tags: { connect: { id: 'tag1' } } },
    })
  })

  it('disconnects a tag', async () => {
    mockPrisma.profile.update.mockResolvedValue({})
    await service.removeProfileTag('p1', 'tag1')
    expect(mockPrisma.profile.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { tags: { disconnect: { id: 'tag1' } } },
    })
  })
})

describe('ProfileService.blockProfile / unblockProfile', () => {
  it('blocks a profile', async () => {
    mockPrisma.profile.update.mockResolvedValue({})
    await service.blockProfile('p1', 'p2')
    expect(mockPrisma.profile.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { blockedProfiles: { connect: { id: 'p2' } } },
    })
  })

  it('locks the queue, blocks and disables both entries in one transaction', async () => {
    vi.clearAllMocks()
    const tx = { profile: { update: vi.fn().mockResolvedValue({ id: 'p1' }) } }
    mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(tx))

    expect(await service.blockProfile('p1', 'p2')).toEqual({ id: 'p1' })

    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1)
    expect(matchQueue.lockMatchQueue).toHaveBeenCalledExactlyOnceWith(tx)
    expect(matchQueue.lockMatchQueue).toHaveBeenCalledBefore(tx.profile.update)
    expect(tx.profile.update).toHaveBeenCalledTimes(1)
    expect(matchQueue.disablePair).toHaveBeenCalledExactlyOnceWith(tx, 'p1', 'p2')
  })

  it('unblocks a profile', async () => {
    mockPrisma.profile.update.mockResolvedValue({})
    await service.unblockProfile('p1', 'p2')
    expect(mockPrisma.profile.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { blockedProfiles: { disconnect: { id: 'p2' } } },
    })
  })
})

describe('ProfileService.canInteract', () => {
  it('returns true when no blocks exist', async () => {
    mockPrisma.profile.findFirst.mockResolvedValue(null)
    const result = await service.canInteract('p1', 'p2')
    expect(result).toBe(true)
  })

  it('returns false when profileA blocks profileB', async () => {
    mockPrisma.profile.findFirst
      .mockResolvedValueOnce({ id: 'p1' }) // aBlocksB
      .mockResolvedValueOnce(null)
    const result = await service.canInteract('p1', 'p2')
    expect(result).toBe(false)
  })

  it('returns false when profileB blocks profileA', async () => {
    mockPrisma.profile.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'p2' }) // bBlocksA
    const result = await service.canInteract('p1', 'p2')
    expect(result).toBe(false)
  })
})

describe('ProfileService.getBlockedProfiles', () => {
  it('returns blocked profiles list', async () => {
    const blocked = [{ id: 'p2', publicName: 'Bob', profileImages: [] }]
    mockPrisma.profile.findUnique.mockResolvedValue({ blockedProfiles: blocked })
    const result = await service.getBlockedProfiles('p1')
    expect(result).toEqual(blocked)
  })

  it('returns empty array when profile not found', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue(null)
    const result = await service.getBlockedProfiles('missing')
    expect(result).toEqual([])
  })
})

describe('ProfileService.getVisibleProfiles', () => {
  it('excludes blocked profiles', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue({
      blockedProfiles: [{ id: 'p3' }],
    })
    mockPrisma.profile.findMany.mockResolvedValue([{ id: 'p2' }])

    const result = await service.getVisibleProfiles('p1')
    expect(mockPrisma.profile.findMany).toHaveBeenCalledWith({
      where: {
        id: { notIn: ['p3'] },
        blockedByProfiles: { none: { id: 'p1' } },
      },
    })
    expect(result).toEqual([{ id: 'p2' }])
  })

  it('handles no blocked profiles', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue({
      blockedProfiles: [],
    })
    mockPrisma.profile.findMany.mockResolvedValue([])

    await service.getVisibleProfiles('p1')
    expect(mockPrisma.profile.findMany).toHaveBeenCalledWith({
      where: {
        id: { notIn: [] },
        blockedByProfiles: { none: { id: 'p1' } },
      },
    })
  })
})

describe('ProfileService.updateScopes', () => {
  const eligibleProfile = {
    id: 'p1',
    isDatingActive: true,
    birthday: new Date('1990-01-01'),
    gender: 'male',
    hasKids: 'no',
    prefAgeMin: 25,
    prefAgeMax: 35,
    prefGender: ['female'],
    prefKids: ['no'],
  }

  it('updates isDatingActive and sets isActive accordingly', async () => {
    const updated = { id: 'p1', isDatingActive: true, isSocialActive: true, isActive: true }
    mockPrisma.profile.findUnique.mockResolvedValue(eligibleProfile)
    mockPrisma.profile.update.mockResolvedValue(updated)
    const result = await service.updateScopes('u1', { isDatingActive: true })
    expect(mockPrisma.profile.update).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      data: { isDatingActive: true, isActive: true },
      select: { id: true, isDatingActive: true, isSocialActive: true, isActive: true },
    })
    expect(result).toEqual(updated)
  })

  it('keeps isActive true when dating is disabled (social may still be active)', async () => {
    const updated = { id: 'p1', isDatingActive: false, isSocialActive: true, isActive: true }
    mockPrisma.profile.update.mockResolvedValue(updated)
    const result = await service.updateScopes('u1', { isDatingActive: false })
    expect(mockPrisma.profile.update).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      data: { isDatingActive: false, isActive: true },
      select: { id: true, isDatingActive: true, isSocialActive: true, isActive: true },
    })
    expect(result).toEqual(updated)
  })

  it('returns null when profile not found during dating activation', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue(null)
    const result = await service.updateScopes('u1', { isDatingActive: true })
    expect(result).toBeNull()
  })

  it('throws when profile is not dating-eligible', async () => {
    const { birthday: _, ...incompleteProfile } = eligibleProfile
    mockPrisma.profile.findUnique.mockResolvedValue(incompleteProfile)
    await expect(service.updateScopes('u1', { isDatingActive: true })).rejects.toMatchObject({
      name: 'DatingEligibilityError',
    })
  })

  it('returns null on P2025 error (profile not found)', async () => {
    const err = new Error('Not found') as any
    err.code = 'P2025'
    Object.setPrototypeOf(err, { constructor: { name: 'PrismaClientKnownRequestError' } })
    mockPrisma.profile.findUnique.mockResolvedValue(eligibleProfile)
    mockPrisma.profile.update.mockRejectedValue(err)
    await expect(service.updateScopes('u1', { isDatingActive: true })).rejects.toThrow()
  })
})

describe('syncProfileHasFace', () => {
  it('writes true when any gallery image has a face', async () => {
    const { syncProfileHasFace } = await import('../../services/profile.service')
    mockPrisma.imageAttachment.findFirst.mockResolvedValue({ imageId: 'img2' })
    mockComputeHidden.mockResolvedValue(false)

    await syncProfileHasFace(mockPrisma, 'p1')

    expect(mockPrisma.imageAttachment.findFirst).toHaveBeenCalledWith({
      where: { profileId: 'p1', image: { hasFace: true } },
      select: { imageId: true },
    })
    expect(mockPrisma.profile.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { hasFace: true, isHiddenFromResults: false },
    })
    expect(mockComputeHidden).toHaveBeenCalledWith(mockPrisma, 'p1', true)
  })

  it('writes false when no gallery image has a face, or the gallery is empty', async () => {
    const { syncProfileHasFace } = await import('../../services/profile.service')
    mockPrisma.imageAttachment.findFirst.mockResolvedValue(null)
    mockComputeHidden.mockResolvedValue(true)

    await syncProfileHasFace(mockPrisma, 'p1')

    expect(mockPrisma.profile.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { hasFace: false, isHiddenFromResults: true },
    })
    expect(mockComputeHidden).toHaveBeenCalledWith(mockPrisma, 'p1', false)
  })
})

describe('ProfileService.updateCompleteProfile', () => {
  it('stores isHiddenFromResults derived from the current hasFace with the scalars', async () => {
    mockComputeHidden.mockResolvedValue(true)
    mockPrisma.profile.findUnique.mockResolvedValue({ id: 'p1', hasFace: false })
    mockPrisma.profile.update.mockResolvedValue({ id: 'p1' })

    await service.updateCompleteProfile(mockPrisma, 'en', 'u1', { publicName: 'A' })

    expect(mockComputeHidden).toHaveBeenCalledWith(mockPrisma, 'p1', false)
    expect(mockPrisma.profile.update.mock.calls[0][0].data).toEqual({
      publicName: 'A',
      isActive: true,
      isHiddenFromResults: true,
    })
  })
})

describe('ProfileService.getProfilesPublicByIds', () => {
  it('loads the profiles and drops those that blocked the viewer', async () => {
    mockPrisma.profile.findMany.mockResolvedValue([
      { id: 'p1', blockedProfiles: [] },
      { id: 'p2', blockedProfiles: [{ id: 'viewer-1' }] },
    ])

    const rows = await service.getProfilesPublicByIds(['p1', 'p2'], 'viewer-1')

    expect(rows.map((r: { id: string }) => r.id)).toEqual(['p1'])
    const args = mockPrisma.profile.findMany.mock.calls[0][0]
    expect(args.where).toEqual({ id: { in: ['p1', 'p2'] } })
    expect(args.include.blockedProfiles).toBeDefined()
    expect(args.include.tags).toBeDefined()
    expect(args.include.profileImages).toBeDefined()
  })

  it('skips the query when there are no ids', async () => {
    await expect(service.getProfilesPublicByIds([], 'viewer-1')).resolves.toEqual([])
    expect(mockPrisma.profile.findMany).not.toHaveBeenCalled()
  })
})
