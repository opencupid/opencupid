import { describe, it, expect, beforeEach, vi } from 'vitest'
import { Prisma } from '@prisma/client'
import { createMockPrisma } from '../../test-utils/prisma'

const mockPrisma: any = {}
vi.mock('../../lib/prisma', () => ({
  get prisma() {
    return mockPrisma
  },
}))

import { ModerationService } from '../../services/moderation.service'

const service = ModerationService.getInstance()
const target = { userContentId: 'c1' }

beforeEach(() => {
  Object.assign(mockPrisma, createMockPrisma())
  // Hand the callback the client the assertions look at.
  mockPrisma.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(mockPrisma))
})

describe('flag', () => {
  it('stores the reason and marks the content moderated in one transaction', async () => {
    expect(await service.flag(target, 'spam', 'admin:manual')).toBe('flagged')

    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1)
    expect(mockPrisma.moderationFlag.create).toHaveBeenCalledWith({
      data: { userContentId: 'c1', reason: 'spam', flaggedBy: 'admin:manual' },
    })
    expect(mockPrisma.userContent.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { isModerated: true },
    })
  })

  it('reports already_flagged and writes nothing else when a flag is active', async () => {
    mockPrisma.moderationFlag.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' })
    )

    expect(await service.flag(target, 'other', 'admin:manual')).toBe('already_flagged')
    expect(mockPrisma.userContent.update).not.toHaveBeenCalled()
  })

  it('rethrows other database errors', async () => {
    mockPrisma.moderationFlag.create.mockRejectedValue(new Error('down'))

    await expect(service.flag(target, 'spam', 'admin:manual')).rejects.toThrow('down')
  })
})

describe('clear', () => {
  it('closes the active flag and lifts the block, leaving isVisible alone', async () => {
    mockPrisma.moderationFlag.updateMany.mockResolvedValue({ count: 1 })

    expect(await service.clear(target, 'admin:manual')).toBe('cleared')

    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1)
    expect(mockPrisma.moderationFlag.updateMany).toHaveBeenCalledWith({
      where: { userContentId: 'c1', clearedAt: null },
      data: { clearedAt: expect.any(Date), clearedBy: 'admin:manual' },
    })
    expect(mockPrisma.userContent.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { isModerated: false },
    })
  })

  it('reports not_flagged and writes nothing else when no flag is active', async () => {
    mockPrisma.moderationFlag.updateMany.mockResolvedValue({ count: 0 })

    expect(await service.clear(target, 'admin:manual')).toBe('not_flagged')
    expect(mockPrisma.userContent.update).not.toHaveBeenCalled()
  })
})
