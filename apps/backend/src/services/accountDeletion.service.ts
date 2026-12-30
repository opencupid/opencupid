import { ACCOUNT_DELETION_TTL_MS, signAccountDeletionToken } from './email/accountDeletionToken'
import { notifierService } from './notifier.service'
import { UserService } from './user.service'

/**
 * Email the user a link that deletes their account when opened. Like the digest
 * links it signs its recipient in, since it may be opened in another browser.
 */
export async function sendAccountDeletionEmail(userId: string): Promise<void> {
  const token = await UserService.getInstance().issueLoginToken(userId, ACCOUNT_DELETION_TTL_MS)
  const query = new URLSearchParams({
    token,
    redirect: `/confirm-account-deletion?token=${signAccountDeletionToken(userId)}`,
  })
  await notifierService.notifyUser(userId, 'account_deletion', { path: `/magic-link?${query}` })
}
