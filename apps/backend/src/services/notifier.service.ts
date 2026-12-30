import { prisma } from '@/lib/prisma'
import type { EmailPreference, User } from '@prisma/client'
import type { TFunction } from 'i18next'
import { brandFor, type Brand } from '@/lib/brand'
import { tFor } from '@/lib/i18n'
import { dispatcher } from '@/queues/emailDispatcher'
import type { EmailPayload } from './email/types'
import { hashEmail, signUnsubscribeToken } from './email/unsubscribeToken'
import { emailPreferencesSelect, isGranted } from './emailPreference.service'
import type { EmailScope } from '@zod/user/emailPreference.dto'
import { withUtm } from './email/utm'
import { issueLoginLink } from './loginLink'
import { cleanMessageForNotification } from '@/utils/notificationText'

type NotificationType =
  | 'login_link'
  | 'account_deletion'
  | 'welcome'
  | 'new_message'
  | 'new_like'
  | 'new_match'
  | 'onboarding_reminder'
  | 'nearby_digest'
  | 'match_queue_digest'

// Which preference each email type is sent under; null is auth/transactional
// (always sent, never carries an unsubscribe link or List-Unsubscribe header).
// onboarding_reminder goes to users who cannot reach settings yet, so it sits
// under the general notifications scope its own unsubscribe link turns off.
const EMAIL_TYPE_SCOPE: Record<NotificationType, EmailScope | null> = {
  login_link: null,
  account_deletion: null,
  welcome: 'notifications',
  new_message: 'notifications',
  new_like: 'notifications',
  new_match: 'notifications',
  onboarding_reminder: 'notifications',
  nearby_digest: 'reminders',
  match_queue_digest: 'reminders',
}

// Bulk types go to the rate-limited emails-bulk queue; everything else is
// transactional and sent without delay.
const BULK_TYPES: ReadonlySet<NotificationType> = new Set([
  'onboarding_reminder',
  'nearby_digest',
  'match_queue_digest',
  'new_like',
])

// Call-to-action buttons of every other type carry UTM tags (campaign = type).
// The login and account deletion links are not engagement, so they are left untagged.
const UNTAGGED_TYPES: ReadonlySet<NotificationType> = new Set(['login_link', 'account_deletion'])

// Types whose link the notifier itself turns into a login link. Done here, once the
// email preference is known, so no token is issued for an email that is not sent.
const LOGIN_LINK_TYPES: ReadonlySet<NotificationType> = new Set(['new_message'])

// The footer link says what it turns off.
const UNSUBSCRIBE_LABEL_KEYS: Record<EmailScope, string> = {
  notifications: 'emails.unsubscribe_link',
  reminders: 'emails.unsubscribe_link_reminders',
  newsletter: 'emails.unsubscribe_link',
}

type NotifiableUser = User & {
  profile?: { publicName: string } | null
  emailPreferences: Pick<EmailPreference, 'scope' | 'granted'>[]
}

interface NotifyOptions {
  /** Appended to the dispatch key, e.g. a run date, so one user can get one email per run. */
  dedupSuffix?: string
}

/**
 * `path` is the call-to-action target relative to the recipient's brand
 * frontend (e.g. '/inbox'); the notifier resolves the brand, so callers never
 * build absolute URLs.
 */
interface NotificationParams {
  login_link: { path: string }
  account_deletion: { path: string }
  welcome: { path: string }
  /**
   * senderId is used by constructDispatchKey to scope dedup per sender→recipient pair.
   * preview is the raw message; the notifier renders it in the recipient's language.
   */
  new_message: {
    senderId: string
    sender: string
    preview: { content: string; messageType: string }
    path: string
  }
  /**
   * One email a day for all new smiles; count is in the subject and body.
   * name is set only when the single new smile is not anonymous; it selects
   * emails.new_like.contentBodyNamed.
   */
  new_like: { path: string; count: number; name?: string }
  new_match: { name: string; path: string }
  onboarding_reminder: { path: string }
  /** count drives the ICU plural in emails.nearby_digest.contentBody. */
  nearby_digest: { path: string; count: number }
  /** count is also in the subject. */
  match_queue_digest: { path: string; count: number }
}

export class NotifierService {
  private static instance: NotifierService

  public static getInstance(): NotifierService {
    if (!NotifierService.instance) {
      NotifierService.instance = new NotifierService()
    }
    return NotifierService.instance
  }

  constructor(private disp = dispatcher) {}

  /**
   * Build a dispatch key that controls deduplication behavior per notification type.
   *
   * - Idempotent (welcome, onboarding_reminder): deterministic per user — safe to retry.
   * - Throttled (new_message): deterministic per sender→recipient pair — one email per
   *   conversation partner within the removeOnComplete retention window.
   * - Event-driven (everything else): timestamped — every event produces its own job.
   */
  private constructDispatchKey<T extends NotificationType>(
    emailType: T,
    args: NotificationParams[T],
    user: NotifiableUser,
    dedupSuffix?: string
  ): string {
    const key = this.baseDispatchKey(emailType, args, user)
    return dedupSuffix ? `${key}-${dedupSuffix}` : key
  }

  private baseDispatchKey<T extends NotificationType>(
    emailType: T,
    args: NotificationParams[T],
    user: NotifiableUser
  ): string {
    switch (emailType) {
      case 'welcome':
      case 'onboarding_reminder':
      case 'nearby_digest':
      case 'match_queue_digest':
      case 'new_like':
        return `${emailType}-${user.id}`
      case 'new_message': {
        const { senderId } = args as NotificationParams['new_message']
        return `${emailType}-${senderId}-${user.id}`
      }
      default:
        return `${emailType}-${user.id}-${Date.now()}`
    }
  }

  /**
   * Notify a user by their profile identifier.
   * Use this only when profile existence is already guaranteed by the caller's flow.
   */

  async notifyProfile<T extends NotificationType>(
    profileId: string,
    type: T,
    args: NotificationParams[T]
  ): Promise<void> {
    const profile = await prisma.profile.findUnique({
      where: { id: profileId },
      include: {
        user: {
          include: {
            profile: {
              select: {
                publicName: true,
              },
            },
            ...emailPreferencesSelect,
          },
        },
      },
    })
    if (!profile?.user) return
    await this.notifyLoadedUser(profile.user, type, args)
  }

  /**
   * Notify a user by their user identifier.
   * Use this for user-level notifications regardless of profile existence.
   */
  async notifyUser<T extends NotificationType>(
    userId: string,
    emailType: T,
    args: NotificationParams[T]
  ): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: emailPreferencesSelect,
    })
    if (!user) return
    await this.notifyLoadedUser(user, emailType, args)
  }

  private createEmailPayload<T extends NotificationType>(
    emailType: T,
    args: NotificationParams[T],
    user: NotifiableUser
  ): EmailPayload {
    const brand = brandFor(user.originDomain)
    const { siteName } = brand
    const t = tFor(brand, user.language)

    const scope = EMAIL_TYPE_SCOPE[emailType]
    const unsubscribe = scope ? this.buildUnsubscribe(brand, user, t, scope) : undefined
    const contentVars: Record<string, unknown> = {
      siteName,
      ...args,
      ...this.derivedContentVars(emailType, args, t),
      ...user,
    }

    const pageUrl = `${brand.frontendUrl}${args.path}`

    // emailType maps 1:1 to the i18n key under `emails.*` (e.g. emails.new_message.subject).
    return {
      to: user.email,
      subject: t(`emails.${emailType}.subject`, { siteName, ...args }),
      language: user.language,
      brand,
      templateProps: {
        siteName,
        publicName: user.profile?.publicName || '',
        contentBody: t(this.contentBodyKey(emailType, args), contentVars),
        callToActionLabel: t(`emails.${emailType}.callToActionLabel`),
        callToActionUrl: this.callToActionUrl(emailType, pageUrl),
        fallbackHint: t(`emails.fallback_hint`),
        fallbackUrl: pageUrl,
        footer: t(`emails.${emailType}.footer`, { defaultValue: '' }),
        unsubscribeUrl: unsubscribe?.pageUrl,
        unsubscribeLabel: unsubscribe?.label,
      },
      headers: unsubscribe
        ? {
            'List-Unsubscribe': `<${unsubscribe.apiUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          }
        : undefined,
    }
  }

  /**
   * A single non-anonymous like names its sender. A separate key rather than i18next
   * context: with i18next-icu, context suffixes are not resolved.
   */
  private contentBodyKey<T extends NotificationType>(
    emailType: T,
    args: NotificationParams[T]
  ): string {
    if (emailType === 'new_like' && (args as NotificationParams['new_like']).name) {
      return 'emails.new_like.contentBodyNamed'
    }
    return `emails.${emailType}.contentBody`
  }

  /** Interpolation values derived from args rather than passed through verbatim. */
  private derivedContentVars<T extends NotificationType>(
    emailType: T,
    args: NotificationParams[T],
    t: TFunction
  ): Record<string, string> {
    if (emailType !== 'new_message') return {}
    const { preview } = args as NotificationParams['new_message']
    return {
      message:
        preview.messageType === 'audio/voice'
          ? t('emails.new_message.voice_message')
          : cleanMessageForNotification(preview.content, 100),
    }
  }

  // Only the button is tagged; a copied link should stay clean.
  private callToActionUrl(emailType: NotificationType, pageUrl: string): string {
    return UNTAGGED_TYPES.has(emailType) ? pageUrl : withUtm(pageUrl, emailType)
  }

  private buildUnsubscribe(
    brand: Brand,
    user: NotifiableUser,
    t: TFunction,
    scope: EmailScope
  ): { pageUrl: string; apiUrl: string; label: string } {
    const token = signUnsubscribeToken({
      userId: user.id,
      emailHash: hashEmail(user.email),
      scope,
    })
    // The page (footer link) lives on the SPA so the user gets a confirmation UI.
    // The API URL goes in the List-Unsubscribe header where mail providers POST
    // for one-click — this MUST hit the backend route, not the SPA, since the
    // SPA serves index.html for any path and would 200 a POST without doing
    // anything (RFC 8058 §3 mail providers treat that as success).
    // The page URL also carries ?lang because the unsubscribe view runs
    // unauthenticated and has no access to User.language otherwise.
    const lang = encodeURIComponent(user.language)
    return {
      pageUrl: `${brand.frontendUrl}/unsubscribe/${token}?lang=${lang}`,
      apiUrl: `${brand.frontendUrl}/api/unsubscribe/${token}`,
      label: t(UNSUBSCRIBE_LABEL_KEYS[scope], { defaultValue: 'Unsubscribe from these emails' }),
    }
  }

  /**
   * Notify a user row the caller already loaded, e.g. from a bulk query,
   * so no per-user lookup is needed.
   */
  async notifyLoadedUser<T extends NotificationType>(
    user: NotifiableUser,
    emailType: T,
    args: NotificationParams[T],
    { dedupSuffix }: NotifyOptions = {}
  ): Promise<void> {
    const scope = EMAIL_TYPE_SCOPE[emailType]
    if (scope && !isGranted(user.emailPreferences, scope)) return

    const path = LOGIN_LINK_TYPES.has(emailType)
      ? await issueLoginLink(user.id, args.path)
      : args.path
    const emailPayload = this.createEmailPayload(emailType, { ...args, path }, user)
    await this.disp.dispatchEmail(
      emailPayload,
      this.constructDispatchKey(emailType, args, user, dedupSuffix),
      { bulk: BULK_TYPES.has(emailType) }
    )
  }
}

export const notifierService = NotifierService.getInstance()
