import { UserService } from './user.service'

/**
 * How long the link in a digest email signs its recipient in, since their
 * session may have expired. Most returning recipients of the nearby digest came
 * back within three days of the email.
 */
export const LOGIN_LINK_TTL_MS = 72 * 60 * 60 * 1000

/** The page that signs the user in with `token`, then opens `redirect`. */
export function magicLinkPath(token: string, redirect?: string): string {
  return `/magic-link?${new URLSearchParams({ token, ...(redirect && { redirect }) })}`
}

/**
 * Path of an emailed link that signs the user in, then opens `redirect`. A
 * still-valid token is reused (see UserService.issueLoginToken), so links
 * already emailed keep working.
 */
export async function issueLoginLink(
  userId: string,
  redirect: string,
  ttlMs = LOGIN_LINK_TTL_MS
): Promise<string> {
  const token = await UserService.getInstance().issueLoginToken(userId, ttlMs)
  return magicLinkPath(token, redirect)
}
