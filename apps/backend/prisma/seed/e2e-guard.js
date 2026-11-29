// `e2e:serve` resets the database it points at: refuse anything but app_e2e,
// so a stray run can never wipe the dev or production database.
if (!/\/app_e2e(\?|$)/.test(process.env.DATABASE_URL ?? '')) {
  console.error('Refusing to reset/seed: DATABASE_URL is not the app_e2e database')
  process.exit(1)
}
