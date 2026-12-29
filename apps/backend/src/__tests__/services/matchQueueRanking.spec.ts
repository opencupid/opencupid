import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import { rankQueue, type QueueRankInput } from '@/services/matchQueueRanking'

const input = (
  id: string,
  distanceKm: number | null,
  segment: QueueRankInput['segment']
): QueueRankInput => ({ id, distanceKm, segment })

describe('rankQueue', () => {
  it('puts an active person 25 km away before a dormant one 5 km away', () => {
    expect(rankQueue([input('dormant', 5, 'dormant'), input('active', 25, 'frequent')])).toEqual([
      'active',
      'dormant',
    ])
  })

  it('puts a dormant person 5 km away before an active one 100 km away', () => {
    expect(rankQueue([input('active', 100, 'frequent'), input('dormant', 5, 'dormant')])).toEqual([
      'dormant',
      'active',
    ])
  })

  it('orders ties by id', () => {
    const tied = ['c', 'a', 'b'].map((id) => input(id, 10, 'new'))
    expect(rankQueue(tied)).toEqual(['a', 'b', 'c'])
  })

  it('ranks by activity alone when the distance is unknown, as if infinitely far', () => {
    expect(
      rankQueue([
        input('dormant', null, 'dormant'),
        input('returning', null, 'returning'),
        input('nearby', 5, 'dormant'),
        input('frequent', null, 'frequent'),
      ])
    ).toEqual(['nearby', 'frequent', 'returning', 'dormant'])
  })
})
