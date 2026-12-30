import { UserService } from './user.service'

/**
 * How long a link in a digest email can sign its recipient in. Most recipients
 * of a nearby digest came back within three days of the email.
 */
export const LOGIN_LINK_TTL_MS = 72 * 60 * 60 * 1000

/** `path` of an emailed link that signs in with `token`, then opens `redirect`. */
export function magicLinkPath(token: string, redirect?: string): string {
  const query = new URLSearchParams({ token, ...(redirect && { redirect }) })
  return `/magic-link?${query}`
}

/**
 * `magicLinkPath` with a login token issued for the user, valid for at least
 * `ttlMs`. A rerun reuses the still-valid token, so an email that the dispatcher
 * dedups away and the one already delivered carry the same link.
 */
export async function issueLoginLinkPath(
  userId: string,
  redirect: string,
  ttlMs: number = LOGIN_LINK_TTL_MS
): Promise<string> {
  const token = await UserService.getInstance().issueLoginToken(userId, ttlMs)
  return magicLinkPath(token, redirect)
}
