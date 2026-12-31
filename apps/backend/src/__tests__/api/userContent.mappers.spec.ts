import { describe, it, expect, vi } from 'vitest'

vi.mock('../../api/mappers/profile.mappers', () => ({
  mapProfileSummary: (profile: any) => ({
    id: profile.id,
    publicName: profile.publicName,
    profileImages: (profile.profileImages ?? []).map((g: any) => g.image),
    location: profile.location ?? { country: '' },
  }),
}))

vi.mock('../../api/mappers/interaction.mappers', () => ({ mapConversationContext: () => ({}) }))

vi.mock('../../api/mappers/image.mappers', () => ({
  toPublicImage: (img: any) => ({
    mimeType: img.mimeType,
    altText: img.altText,
    position: img.position,
    blurhash: img.blurhash,
    variants: [],
  }),
  toOwnerImage: (img: any) => ({
    id: img.id,
    mimeType: img.mimeType,
    altText: img.altText,
    position: img.position,
    blurhash: img.blurhash,
    variants: [],
  }),
}))

import {
  mapOwnerUserContent,
  mapPublicUserContent,
  mapUserContentMetadata,
} from '../../api/mappers/userContent.mappers'
import { mapDbPostToDetail } from '../../api/mappers/post.mappers'
import { mapDbEventToDetail } from '../../api/mappers/event.mappers'
import { mapDbCommunityToDetail } from '../../api/mappers/community.mappers'
import type {
  HydratedContentRow,
  OwnerContentRow,
  UserContentMetadataRow,
} from '@/services/userContent.service'

/**
 * Mappers take a MapperContext rather than a bare viewer id — two adjacent
 * string parameters would let a transposition through the type checker.
 */
const ctx = (viewerProfileId: string, locale = 'en') => ({ viewerProfileId, locale })

const baseRow = {
  id: 'cuc00000000000000001',
  kind: 'post' as const,
  postedById: 'clprofile000000000001',
  content: 'hello',
  isDeleted: false,
  isVisible: true,
  country: 'CZ',
  cityName: 'Prague',
  lat: 50.0,
  lon: 14.0,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
  postedBy: {
    id: 'clprofile000000000001',
    publicName: 'X',
    profileImages: [],
  },
  images: [],
  tags: [],
} as unknown as UserContentMetadataRow

describe('mapUserContentMetadata', () => {
  it('isOwn=true when viewer is poster', () => {
    const dto = mapUserContentMetadata(baseRow, ctx('clprofile000000000001'))
    expect(dto.isOwn).toBe(true)
    expect(dto.kind).toBe('post')
  })

  it('isOwn=false when viewer is not poster', () => {
    const dto = mapUserContentMetadata(baseRow, ctx('someone-else'))
    expect(dto.isOwn).toBe(false)
  })

  it('extracts location object', () => {
    const dto = mapUserContentMetadata(baseRow, ctx('clprofile000000000001'))
    expect(dto.location).toEqual({
      country: 'CZ',
      cityName: 'Prague',
      lat: 50.0,
      lon: 14.0,
    })
  })
})

/**
 * The mapper resolves each tag to a single name for the session locale.
 * `DbTagToPublicTagTransform` falls back locale → en → any other translation,
 * which is why the read include loads every translation rather than filtering
 * to the session locale in SQL.
 */
describe('mapUserContentMetadata tags', () => {
  // Mirrors what the read include loads: the full Tag row plus its translations.
  const tagRow = {
    id: 'cltag00000000000000001',
    slug: 'farm-stay',
    name: 'Farm stay',
    originalLocale: 'en',
    isUserCreated: false,
    isApproved: true,
    isHidden: false,
    isDeleted: false,
    createdBy: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
  }

  const rowWithTags = {
    ...baseRow,
    tags: [
      {
        ...tagRow,
        translations: [
          { locale: 'en', name: 'Farm stay' },
          { locale: 'hu', name: 'Tanyasi szállás' },
        ],
      },
    ],
  } as unknown as UserContentMetadataRow

  it('resolves tag names in the session locale', () => {
    const dto = mapUserContentMetadata(rowWithTags, ctx('viewer', 'hu'))
    expect(dto.tags).toEqual([
      { id: 'cltag00000000000000001', slug: 'farm-stay', name: 'Tanyasi szállás' },
    ])
  })

  it('falls back to English when the session locale has no translation', () => {
    const dto = mapUserContentMetadata(rowWithTags, ctx('viewer', 'de'))
    expect(dto.tags[0]?.name).toBe('Farm stay')
  })

  it('falls back to any translation when neither the locale nor English exists', () => {
    const onlyHu = {
      ...rowWithTags,
      tags: [{ ...tagRow, translations: [{ locale: 'hu', name: 'Tanyasi szállás' }] }],
    } as unknown as UserContentMetadataRow

    const dto = mapUserContentMetadata(onlyHu, ctx('viewer', 'de'))
    expect(dto.tags[0]?.name).toBe('Tanyasi szállás')
  })

  it('returns an empty array for untagged content', () => {
    const dto = mapUserContentMetadata(baseRow, ctx('viewer', 'en'))
    expect(dto.tags).toEqual([])
  })
})

describe('mapPublicUserContent', () => {
  const hydratedRow = (overrides: Record<string, unknown>) =>
    ({
      ...baseRow,
      post: null,
      event: null,
      community: null,
      ...overrides,
    }) as unknown as HydratedContentRow

  it('maps a post row with its post type', () => {
    const dto = mapPublicUserContent(
      hydratedRow({ kind: 'post', post: { type: 'OFFER' } }),
      ctx('viewer')
    )
    expect(dto).toMatchObject({ kind: 'post', type: 'OFFER', isOwn: false })
  })

  it('maps an event row with its start date and venue', () => {
    const startsAt = new Date('2026-12-01T18:00:00Z')
    const dto = mapPublicUserContent(
      hydratedRow({ kind: 'event', event: { startsAt, venue: 'Hall' } }),
      ctx('viewer')
    )
    expect(dto).toMatchObject({ kind: 'event', startsAt, venue: 'Hall' })
  })

  it('maps a community row with its community fields', () => {
    const dto = mapPublicUserContent(
      hydratedRow({
        kind: 'community',
        community: {
          yearFounded: 2001,
          description: 'desc',
          contactUrl: null,
          contactEmail: null,
        },
      }),
      ctx('viewer')
    )
    expect(dto).toMatchObject({ kind: 'community', yearFounded: 2001, description: 'desc' })
  })

  it('flags the viewer own content', () => {
    const dto = mapPublicUserContent(
      hydratedRow({ kind: 'post', post: { type: 'OFFER' } }),
      ctx('clprofile000000000001')
    )
    expect(dto.isOwn).toBe(true)
  })
})

describe.each([
  ['post', { post: { type: 'OFFER' } }, mapDbPostToDetail],
  [
    'event',
    { event: { startsAt: new Date('2026-12-01'), venue: null, externalUrl: null } },
    mapDbEventToDetail,
  ],
  [
    'community',
    {
      community: { yearFounded: null, description: null, contactUrl: null, contactEmail: null },
    },
    mapDbCommunityToDetail,
  ],
])('moderation of a %s', (kind, kindContent, mapDetail) => {
  const flaggedAt = new Date('2026-12-30')
  const row = (isModerated: boolean) =>
    ({
      ...baseRow,
      postedBy: { ...baseRow.postedBy, conversationParticipants: [], reactionsReceived: [] },
      kind,
      ...kindContent,
      isModerated,
      moderationFlags: isModerated ? [{ reason: 'spam', flaggedAt }] : [],
    }) as unknown as OwnerContentRow

  it('tells the author the reason and date', () => {
    const dto = mapOwnerUserContent(row(true), ctx('clprofile000000000001'))
    expect(dto.isModerated).toBe(true)
    expect(dto.moderation).toEqual({ reason: 'spam', flaggedAt })
  })

  it('has no notice when nothing is blocked', () => {
    const dto = mapOwnerUserContent(row(false), ctx('clprofile000000000001'))
    expect(dto.isModerated).toBe(false)
    expect(dto).not.toHaveProperty('moderation')
  })

  it('never reaches public or detail DTOs', () => {
    for (const dto of [
      mapPublicUserContent(row(true), ctx('viewer')),
      mapDetail(row(true) as any, ctx('viewer')),
    ]) {
      expect(dto).not.toHaveProperty('isModerated')
      expect(dto).not.toHaveProperty('moderation')
      expect(dto).not.toHaveProperty('moderationFlags')
    }
  })
})
