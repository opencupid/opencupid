import type { ActivitySegment } from '@prisma/client'
import { ACTIVITY_WEIGHT, proximity } from './browseRanking.service'

/**
 * Order of the match queue, without randomness:
 *
 *   score = W_QUEUE_DIST · proximity + W_QUEUE_ACT · activity
 *
 * None of the inputs may leave the server or depend on an anonymous smile.
 */
export const W_QUEUE_DIST = 0.7
export const W_QUEUE_ACT = 0.3

export interface QueueRankInput {
  id: string
  /** Distance from the viewer's home; null (proximity 0) when either side has no location. */
  distanceKm: number | null
  segment: ActivitySegment
}

function queueScore({ distanceKm, segment }: QueueRankInput): number {
  return (
    W_QUEUE_DIST * (distanceKm === null ? 0 : proximity(distanceKm)) +
    W_QUEUE_ACT * ACTIVITY_WEIGHT[segment]
  )
}

/** The ids by descending score, then by id. */
export function rankQueue(inputs: QueueRankInput[]): string[] {
  return inputs
    .map((input) => ({ id: input.id, score: queueScore(input) }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .map(({ id }) => id)
}
