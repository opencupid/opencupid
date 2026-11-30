// Seeds the personas and the neighbourhood the frontend e2e suite runs against
// (apps/frontend/e2e). Runs only against the e2e database, after
// `prisma migrate reset`; every write is an upsert, so re-running it is safe.
require('./e2e-guard')
const { prisma } = require('../../dist/lib/prisma')

const ORIGIN_DOMAIN = 'localhost'

// Fixed point the map and grid specs centre on (Berlin Mitte). The grid lists
// 24 results per page in random order, so the Mitte area holds no more than
// that: neighbours, the social and dating personas and the content.
const HOME = { lat: 52.52, lon: 13.405, country: 'DE', cityName: 'Berlin' }
// Where users nobody looks for on the map live (auth-flow personas).
const ELSEWHERE = { lat: 53.55, lon: 9.99, country: 'DE', cityName: 'Hamburg' }

// Tags from tags-data.json, so the grid's tag filter has known matches.
const TAG_SLUGS = ['composting', 'organic-gardening', 'regenerative-agriculture']

const yearsAgo = (years) => new Date(Date.UTC(new Date().getUTCFullYear() - years, 5, 15))
const daysFromNow = (days) => new Date(Date.now() + days * 24 * 3600 * 1000)

/** A point `kmEast` east and `kmNorth` north of HOME (good enough at this latitude). */
const near = (kmEast, kmNorth) => ({
  ...HOME,
  lat: HOME.lat + kmNorth / 111,
  lon: HOME.lon + kmEast / 68,
})

// The system sender of welcome messages; playwright passes its id
// (apps/frontend/e2e/env.ts) to both this seed and the backend.
const SYSTEM_PROFILE_ID = process.env.ADMIN_PROFILE_ID
if (!SYSTEM_PROFILE_ID) throw new Error('ADMIN_PROFILE_ID is not set')
const systemSender = {
  email: 'system@e2e.test',
  profile: { id: SYSTEM_PROFILE_ID, publicName: 'OpenCupid', isSocialActive: false, ...ELSEWHERE },
}

const socialProfile = (publicName, place = HOME) => ({ publicName, isSocialActive: true, ...place })

const datingProfile = (publicName, { gender, age, hasKids }, place = HOME) => ({
  ...socialProfile(publicName, place),
  isDatingActive: true,
  gender,
  birthday: yearsAgo(age),
  hasKids,
  prefAgeMin: 18,
  prefAgeMax: 99,
  prefGender: [],
  prefKids: [],
})

/** Keep the logged-in personas in sync with apps/frontend/e2e/personas.ts. */
const personas = [
  { email: 'social@e2e.test', profile: socialProfile('Sol E2E') },
  {
    email: 'dating@e2e.test',
    profile: {
      ...datingProfile('Dana E2E', { gender: 'female', age: 34, hasKids: 'no' }),
      prefGender: ['male'],
      prefKids: ['no'],
      prefAgeMin: 30,
      prefAgeMax: 45,
    },
  },
  // One user per auth-flow test: a user holds one pending login token.
  { email: 'login-form@e2e.test', profile: socialProfile('Form E2E', ELSEWHERE) },
  { email: 'login-deeplink@e2e.test', profile: socialProfile('Deeplink E2E', ELSEWHERE) },
  { email: 'login-usedlink@e2e.test', profile: socialProfile('Usedlink E2E', ELSEWHERE) },
  { email: 'logout@e2e.test', profile: socialProfile('Logout E2E', ELSEWHERE) },
]

// 16 social neighbours in a ~4 km grid around HOME, every third one tagged
// "composting"; the first 6 also date. Two more live far away (Potsdam,
// Leipzig), so panning and the location field change the result set.
const DATING = [
  { gender: 'male', age: 36, hasKids: 'no' },
  { gender: 'male', age: 41, hasKids: 'yes' },
  { gender: 'male', age: 52, hasKids: 'no' },
  { gender: 'female', age: 33, hasKids: 'no' },
  { gender: 'male', age: 25, hasKids: 'no' },
  { gender: 'non_binary', age: 38, hasKids: 'no' },
]
const neighbours = Array.from({ length: 16 }, (_, i) => {
  const n = String(i + 1).padStart(2, '0')
  const place = near((i % 4) - 1.5, Math.floor(i / 4) - 1.5)
  const name = `Neighbour ${n}`
  return {
    email: `neighbour-${n}@e2e.test`,
    profile: DATING[i] ? datingProfile(name, DATING[i], place) : socialProfile(name, place),
    tags: i % 3 === 0 ? ['composting'] : ['organic-gardening'],
    intro: `Hi, I am ${name}. I like ${i % 3 === 0 ? 'composting' : 'gardening'}.`,
  }
})
const farAway = [
  {
    email: 'potsdam@e2e.test',
    profile: socialProfile('Potsdam Pat', {
      lat: 52.39,
      lon: 13.06,
      country: 'DE',
      cityName: 'Potsdam',
    }),
    tags: ['regenerative-agriculture'],
    intro: 'Hi from Potsdam.',
  },
  {
    email: 'leipzig@e2e.test',
    profile: socialProfile('Leipzig Lou', {
      lat: 51.34,
      lon: 12.37,
      country: 'DE',
      cityName: 'Leipzig',
    }),
    tags: ['regenerative-agriculture'],
    intro: 'Hi from Leipzig.',
  },
]

/**
 * Content on the map, one author each, placed over 1 km outside the
 * neighbour grid (whose points are 1 km apart) so each item gets its own
 * marker at street level. Fixed (cuid-shaped) ids keep the upserts
 * idempotent.
 */
const content = [
  {
    id: 'ce2epost000000000000001',
    author: 'neighbour-02@e2e.test',
    kind: 'post',
    content: 'Offering free compost, pick it up any weekend.',
    place: near(2.7, 0),
    post: { type: 'OFFER' },
  },
  {
    id: 'ce2epost000000000000002',
    author: 'neighbour-05@e2e.test',
    kind: 'post',
    content: 'Looking for a spare garden fork.',
    place: near(-2.7, 0.8),
    post: { type: 'REQUEST' },
  },
  {
    id: 'ce2eevent00000000000001',
    author: 'neighbour-03@e2e.test',
    kind: 'event',
    content: 'Seed swap in the community garden.',
    place: near(0, 2.6),
    event: { startsAt: daysFromNow(10), venue: 'Prinzessinnengarten' },
  },
  {
    id: 'ce2ecomm000000000000001',
    author: 'neighbour-04@e2e.test',
    kind: 'community',
    content: 'Mitte Urban Gardeners',
    place: near(-2.7, -0.8),
    community: { yearFounded: 2019, description: 'We garden on rooftops and in courtyards.' },
  },
]

async function seedProfile({ email, profile, tags = [], intro }) {
  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, originDomain: ORIGIN_DOMAIN, isRegistrationConfirmed: true, language: 'en' },
  })
  const { lat, lon, country, cityName } = profile
  const created = await prisma.profile.upsert({
    where: { userId: user.id },
    update: { lat, lon, country, cityName },
    create: {
      userId: user.id,
      isActive: true,
      isOnboarded: true,
      languages: ['en'],
      ...profile,
      tags: { connect: tags.map((slug) => ({ slug })) },
    },
  })
  if (intro) {
    const key = { profileId: created.id, field: 'introSocial', locale: 'en' }
    await prisma.localizedProfileField.upsert({
      where: { profileId_field_locale: key },
      update: {},
      create: { ...key, value: intro },
    })
  }
}

async function seedContent({ id, author, kind, content: text, place, post, event, community }) {
  const { profile } = await prisma.user.findUniqueOrThrow({
    where: { email: author },
    include: { profile: true },
  })
  await prisma.userContent.upsert({
    where: { id },
    update: place,
    create: {
      id,
      kind,
      content: text,
      postedById: profile.id,
      ...place,
      ...(post && { post: { create: post } }),
      ...(event && { event: { create: event } }),
      ...(community && { community: { create: community } }),
    },
  })
}

async function main() {
  const tags = await prisma.tag.count({ where: { slug: { in: TAG_SLUGS } } })
  if (tags !== TAG_SLUGS.length) throw new Error('Seed tags (prisma/seed/index.js) first')

  for (const p of [systemSender, ...personas, ...neighbours, ...farAway]) await seedProfile(p)
  for (const c of content) await seedContent(c)
  const people = neighbours.length + farAway.length
  console.log(
    `Seeded ${personas.length} personas, ${people} neighbours, ${content.length} content items`
  )
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
