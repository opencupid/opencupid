import path from 'node:path'

/**
 * The isolated stack the e2e suite runs against: the production frontend build
 * under `vite preview`, the real backend in NODE_ENV=test, and the `app_e2e`
 * database plus Redis db 1, so a run never touches dev data or a running
 * dev stack (ports 5173/3000).
 */
export const FRONTEND_PORT = 4173
export const BACKEND_PORT = 3200
export const BASE_URL = `http://localhost:${FRONTEND_PORT}`

export const DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgresql://appuser:secret@localhost:5432/app_e2e'
export const REDIS_URL = process.env.E2E_REDIS_URL ?? 'redis://localhost:6379/1'

export const MEDIA_UPLOAD_DIR = path.join(import.meta.dirname, '.tmp/uploads')

/** Map tiles are served by a route stub in fixtures.ts, never fetched. */
export const TILE_HOST = 'http://tiles.e2e.test'
/** Browser-side geocoder, answered by stubs/geocoder.ts. */
export const PHOTON_HOST = 'https://photon.komoot.io'
/** Server-side IP geolocation, answered by stubs/geoip-server.mjs. */
export const GEOIP_STUB_PORT = 3299

/** The system profile that sends welcome messages, seeded by prisma/seed/e2e.js. */
export const SYSTEM_PROFILE_ID = 'ce2esystem0000000000001'

/** Env shared by the backend process and the preview server's runtime config. */
export const stackEnv: Record<string, string> = {
  NODE_ENV: 'test',
  DEV_AUTH_BYPASS_ENABLED: 'true',
  API_PORT: String(BACKEND_PORT),
  BACKEND_PORT: String(BACKEND_PORT),
  DATABASE_URL,
  REDIS_URL,
  FRONTEND_URL: BASE_URL,
  DOMAIN: 'localhost',
  BRANDS_DIR: '',
  SITE_NAME: 'OpenCupid',
  FALLBACK_LOCALE: 'en',
  API_BASE_URL: '/api',
  WS_BASE_URL: '/ws',
  MEDIA_URL_BASE: '/user-content',
  MEDIA_UPLOAD_DIR,
  MAP_TILE_URL: `${TILE_HOST}/{z}/{x}/{y}.png`,
  MAP_TILE_URL_DARK: '',
  MAP_ATTRIBUTION: 'e2e',
  GEOCODING_ALLOWED_COUNTRIES: 'DE',
  GEOIP_API_URL: `http://localhost:${GEOIP_STUB_PORT}`,
  GEOIP_STUB_PORT: String(GEOIP_STUB_PORT),
  ADMIN_PROFILE_ID: SYSTEM_PROFILE_ID,
  SENTRY_DSN: '',
  OPENREPLAY_PROJECT_KEY: '',
  UMAMI_URL: '',
  UMAMI_WEBSITE_ID: '',
}
