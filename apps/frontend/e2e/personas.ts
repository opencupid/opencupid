import path from 'node:path'

/**
 * Seeded by apps/backend/prisma/seed/e2e.js — keep the two in sync.
 * `session: true` personas are logged in once by auth.setup.ts and shared by
 * every test that runs as them. The others exist for tests that log in
 * themselves: one user per test, since a user has one pending login token.
 */
export const personas = {
  social: { email: 'social@e2e.test', session: true },
  dating: { email: 'dating@e2e.test', session: true },
  queue: { email: 'queue@e2e.test', session: true },
  loginForm: { email: 'login-form@e2e.test', session: false },
  loginDeepLink: { email: 'login-deeplink@e2e.test', session: false },
  loginUsedLink: { email: 'login-usedlink@e2e.test', session: false },
  logout: { email: 'logout@e2e.test', session: false },
} as const

export type Persona = keyof typeof personas
export type SessionPersona = {
  [P in Persona]: (typeof personas)[P]['session'] extends true ? P : never
}[Persona]

export const sessionPersonas = (Object.keys(personas) as Persona[]).filter(
  (p) => personas[p].session
) as SessionPersona[]

export const storageStatePath = (persona: SessionPersona) =>
  path.join(import.meta.dirname, '.auth', `${persona}.json`)
