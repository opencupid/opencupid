import { createSigner, createVerifier } from 'fast-jwt'
import { appConfig } from '@/lib/appconfig'

/** How long an account deletion link keeps working: 2 days, as stated in the email. */
export const ACCOUNT_DELETION_TTL_MS = 2 * 24 * 60 * 60 * 1000

// Email links share one signing secret, so the audience keeps an unsubscribe
// link, which every email carries, from confirming a deletion.
const AUDIENCE = 'account-deletion'

const signer = createSigner({
  key: appConfig.UNSUBSCRIBE_SECRET,
  algorithm: 'HS256',
  aud: AUDIENCE,
  expiresIn: ACCOUNT_DELETION_TTL_MS,
})

const verifier = createVerifier({
  key: appConfig.UNSUBSCRIBE_SECRET,
  algorithms: ['HS256'],
  allowedAud: AUDIENCE,
  requiredClaims: ['aud', 'exp'],
})

/** Proves its holder received the deletion email; it does not sign anyone in. */
export function signAccountDeletionToken(userId: string): string {
  return signer({ userId })
}

/** Whether `token` is a valid, unexpired deletion confirmation for this user. */
export function verifyAccountDeletionToken(token: string, userId: string): boolean {
  try {
    return (verifier(token) as { userId?: string }).userId === userId
  } catch {
    return false
  }
}
