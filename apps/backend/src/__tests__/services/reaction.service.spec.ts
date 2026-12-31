import { beforeEach, describe, expect, it } from 'vitest'
import { setReaction } from '@/services/reaction.service'

type Row = Record<string, any>

const EARLIER = new Date('2026-12-01T00:00:00Z')
let rows: Row[]

const row = (fromId: string, toId: string) =>
  rows.find((r) => r.fromId === fromId && r.toId === toId)

/** Holds the rows the way the table does, one per direction. */
const tx = {
  reaction: {
    findMany: async ({ where }: Row) =>
      rows.filter((r) => where.OR.some((p: Row) => p.fromId === r.fromId && p.toId === r.toId)),
    update: async ({ where, data }: Row) =>
      Object.assign(rows.find((r) => r.id === where.id)!, data),
    upsert: async ({ where: { fromId_toId: key }, update, create }: Row) => {
      const existing = row(key.fromId, key.toId)
      if (existing) Object.assign(existing, update)
      else
        rows.push({ id: `${key.fromId}>${key.toId}`, notifiedAt: null, emailedAt: null, ...create })
    },
  },
} as any

const smile = (from: string, to: string, isAnonymous = true) =>
  setReaction(tx, from, to, { kind: 'SMILE', isAnonymous })
const pass = (from: string, to: string) => setReaction(tx, from, to, { kind: 'PASS' })

beforeEach(() => {
  rows = []
})

describe('setReaction', () => {
  it('records a first smile, unseen and without a match', async () => {
    expect(await smile('a', 'b', false)).toEqual({ previous: 'NONE', matchId: null })
    expect(rows).toHaveLength(1)
    expect(row('a', 'b')).toMatchObject({
      kind: 'SMILE',
      isAnonymous: false,
      matchedAt: null,
      seenAt: null,
      closedAt: null,
    })
  })

  it('changes only the anonymity of a repeated smile', async () => {
    await smile('a', 'b')
    Object.assign(row('a', 'b')!, { reactedAt: EARLIER, seenAt: EARLIER, closedAt: EARLIER })

    expect(await smile('a', 'b', false)).toEqual({ previous: 'SMILE', matchId: null })

    expect(row('a', 'b')).toMatchObject({
      isAnonymous: false,
      reactedAt: EARLIER,
      seenAt: EARLIER,
      closedAt: EARLIER,
    })
  })

  it('stamps the same match time on both smiles and leaves the first one seen', async () => {
    await smile('a', 'b')
    row('a', 'b')!.seenAt = EARLIER

    expect(await smile('b', 'a')).toEqual({ previous: 'NONE', matchId: row('a', 'b')!.id })

    expect(row('b', 'a')!.matchedAt).toBeInstanceOf(Date)
    expect(row('a', 'b')!.matchedAt).toEqual(row('b', 'a')!.matchedAt)
    expect(row('a', 'b')!.seenAt).toBe(EARLIER)
    // The match pop-up reports it as seen, so until then it is not
    expect(row('b', 'a')!.seenAt).toBeNull()
  })

  it('lists a dismissed smile again once it is returned', async () => {
    await smile('a', 'b')
    row('a', 'b')!.closedAt = EARLIER
    await smile('b', 'a')
    expect(row('a', 'b')!.closedAt).toBeNull()
  })

  it.each([
    ['a', 'b'],
    ['b', 'a'],
  ])('ends the match on both sides when %s passes, and closes the other smile', async (x, y) => {
    await smile('a', 'b')
    await smile('b', 'a')

    expect(await pass(x, y)).toEqual({ previous: 'SMILE', matchId: null })

    expect(row(x, y)).toMatchObject({ kind: 'PASS', matchedAt: null })
    expect(row(y, x)).toMatchObject({ kind: 'SMILE', matchedAt: null })
    expect(row(y, x)!.closedAt).toBeInstanceOf(Date)
  })

  // If it vanished, the pass would tell who had sent an anonymous one
  it('leaves an unreturned smile untouched when its recipient passes', async () => {
    await smile('a', 'b')
    const before = { ...row('a', 'b') }
    await pass('b', 'a')
    expect(row('a', 'b')).toEqual(before)
  })

  it('shows a smile sent again as new, but remembers its email and notification', async () => {
    await smile('a', 'b')
    const sent = { notifiedAt: EARLIER, emailedAt: EARLIER }
    Object.assign(row('a', 'b')!, sent, { seenAt: EARLIER, closedAt: EARLIER })
    await pass('a', 'b')

    expect(await smile('a', 'b')).toEqual({ previous: 'PASS', matchId: null })

    expect(rows).toHaveLength(1)
    expect(row('a', 'b')).toMatchObject({ ...sent, seenAt: null, closedAt: null })
  })

  // The recipient may know who sent the first one
  it('gives a smile sent again a new id, but keeps the id of one that is only repeated', async () => {
    await smile('a', 'b', false)
    const { id } = row('a', 'b')!
    await smile('a', 'b')
    expect(row('a', 'b')!.id).toBe(id)

    await pass('a', 'b')
    await smile('a', 'b')

    expect(row('a', 'b')!.id).not.toBe(id)
    expect(row('a', 'b')!.id).toMatch(/^c[a-z0-9]{24}$/)
  })

  it('makes a match again after one that ended', async () => {
    await smile('a', 'b')
    await smile('b', 'a')
    await pass('a', 'b')

    expect((await smile('a', 'b')).matchId).toBe(row('b', 'a')!.id)
    for (const r of rows) expect(r).toMatchObject({ matchedAt: expect.any(Date), closedAt: null })
  })

  it('undoes a pass, and writes nothing where there is none', async () => {
    await setReaction(tx, 'a', 'b', { kind: 'NONE' })
    expect(rows).toEqual([])

    await pass('a', 'b')
    expect(await setReaction(tx, 'a', 'b', { kind: 'NONE' })).toMatchObject({ previous: 'PASS' })
    expect(row('a', 'b')!.kind).toBe('NONE')
  })
})
