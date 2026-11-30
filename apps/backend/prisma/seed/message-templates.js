const { prisma } = require('../../dist/lib/prisma')

// Default welcome messages for a fresh database. The backend sends a template's
// content verbatim (no placeholders), and operators edit it in the admin UI.
const templates = [
  {
    type: 'welcome',
    locale: 'en',
    content:
      'Welcome!\nI am Mookie, your host.\nThis is a place for us to connect, meet new people, and find like-minded souls. I hope you enjoy your stay here.\nHappy connecting!\n- Mookie',
  },
  {
    type: 'welcome',
    locale: 'hu',
    content:
      'Üdv az oldalon!\nMookie vagyok, a házigazda.\nEz egy olyan hely, ahol kapcsolatba léphetünk, új emberekkel találkozhatunk, és megtalálhatjuk a hasonlóan gondolkodó lelkeket. Remélem, jól fogod érezni magad itt.\nSzép kapcsolódásokat!\n\n- Mookie',
  },
]

async function main() {
  for (const t of templates) {
    await prisma.messageTemplate.upsert({
      where: { type_locale: { type: t.type, locale: t.locale } },
      create: t,
      update: {},
    })
  }
  console.log(`Seeded ${templates.length} message templates`)
}

module.exports = main

if (require.main === module) {
  main()
    .catch((e) => {
      console.error(e)
      process.exit(1)
    })
    .finally(() => prisma.$disconnect())
}
