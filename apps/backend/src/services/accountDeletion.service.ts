import { ACCOUNT_DELETION_TTL_MS, signAccountDeletionToken } from './email/accountDeletionToken'
import { issueLoginLinkPath } from './loginLink'
import { notifierService } from './notifier.service'

/**
 * Email the user a link that deletes their account when opened. Like the digest
 * links it signs its recipient in, since it may be opened in another browser.
 */
export async function sendAccountDeletionEmail(userId: string): Promise<void> {
  const path = await issueLoginLinkPath(
    userId,
    `/confirm-account-deletion?token=${signAccountDeletionToken(userId)}`,
    ACCOUNT_DELETION_TTL_MS
  )
  await notifierService.notifyUser(userId, 'account_deletion', { path })
}
