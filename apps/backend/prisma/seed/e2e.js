// Seeds the personas the frontend e2e suite logs in as (apps/frontend/e2e).
// Runs only against the e2e database, after `prisma migrate reset`.
require('./e2e-guard')
const { prisma } = require('../../dist/lib/prisma')

const ORIGIN_DOMAIN = 'localhost'

// Fixed point the map and grid specs centre on (Berlin Mitte).
const HOME = { lat: 52.52, lon: 13.405, country: 'DE', cityName: 'Berlin' }

/** Keep in sync with apps/frontend/e2e/personas.ts. */
const social = (publicName) => ({ publicName, isSocialActive: true, ...HOME })

const personas = [
  { email: 'social@e2e.test', profile: social('Sol E2E') },
  // One user per auth-flow test: a user holds one pending login token.
  { email: 'login-form@e2e.test', profile: social('Form E2E') },
  { email: 'login-deeplink@e2e.test', profile: social('Deeplink E2E') },
  { email: 'login-usedlink@e2e.test', profile: social('Usedlink E2E') },
  { email: 'logout@e2e.test', profile: social('Logout E2E') },
]

async function seedPersona({ email, profile }) {
  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      originDomain: ORIGIN_DOMAIN,
      isRegistrationConfirmed: true,
      language: 'en',
    },
  })
  await prisma.profile.upsert({
    where: { userId: user.id },
    update: {},
    create: {
      userId: user.id,
      isActive: true,
      isOnboarded: true,
      languages: ['en'],
      ...profile,
    },
  })
}

async function main() {
  for (const persona of personas) await seedPersona(persona)
  console.log(`Seeded ${personas.length} e2e personas`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
