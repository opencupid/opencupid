import { expect, type APIRequestContext } from '@playwright/test'
import { solveChallenge } from 'altcha-lib'
import type { Payload } from 'altcha-lib/types'

/**
 * A fresh client IP per call: the auth endpoints are rate limited per IP
 * (trustProxy honours X-Forwarded-For) and one run logs in many times.
 * Unique across the workers of a run (separate processes, hence the worker
 * index), and a random octet keeps back-to-back local runs apart.
 */
const runOctet = Math.floor(Math.random() * 250)
let ipCounter = 0
export function nextClientIp() {
  const worker = Number(process.env.TEST_WORKER_INDEX ?? 0) % 250
  ipCounter = (ipCounter % 250) + 1
  return `10.${runOctet}.${worker}.${ipCounter}`
}

/** Fetches an Altcha challenge and solves it in Node, as the widget would. */
export async function solveCaptcha(request: APIRequestContext): Promise<string> {
  const res = await request.get('/api/captcha/challenge')
  expect(res.ok()).toBe(true)
  const challenge = await res.json()
  const solution = await solveChallenge(
    challenge.challenge,
    challenge.salt,
    challenge.algorithm,
    challenge.maxnumber
  ).promise
  if (!solution) throw new Error('Altcha challenge has no solution')
  const payload: Payload = {
    algorithm: challenge.algorithm,
    challenge: challenge.challenge,
    number: solution.number,
    salt: challenge.salt,
    signature: challenge.signature,
  }
  return Buffer.from(JSON.stringify(payload)).toString('base64')
}

/** The pending login token, read through the backend's DEV_AUTH_BYPASS endpoint. */
export async function latestLoginToken(request: APIRequestContext, email: string) {
  const res = await request.get('/api/auth/dev/latest-token', { params: { authId: email } })
  expect(res.ok(), `no pending login token for ${email}`).toBe(true)
  return ((await res.json()) as { token: string }).token
}

/**
 * Logs `email` in through the real auth endpoints. The session cookies land
 * in `request`'s cookie jar, ready for `request.storageState()`.
 * Returns the login token it spent.
 */
export async function loginViaApi(request: APIRequestContext, email: string) {
  const headers = { 'X-Forwarded-For': nextClientIp() }
  const captchaSolution = await solveCaptcha(request)
  const send = await request.post('/api/auth/send-magic-link', {
    headers,
    data: { email, captchaSolution, language: 'en' },
  })
  expect(send.ok(), await send.text()).toBe(true)

  const token = await latestLoginToken(request, email)
  const verify = await request.post('/api/auth/verify-token', { headers, data: { token } })
  expect(verify.ok(), await verify.text()).toBe(true)
  return token
}
