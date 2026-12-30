import type Redis from 'ioredis'

const REDIS_KEY_PREFIX = 'smile-notified:'
const ONE_DAY_SECS = 24 * 60 * 60

/**
 * Claims the one live notification a sender's smiles may cause at a recipient in 24
 * hours, so that taking a smile back and sending it again can't flood them.
 * Returns false while an earlier claim lasts. The key names the sender, who may
 * be anonymous: it stays on the server.
 */
export async function claimSmileNotification(
  redis: Redis,
  fromId: string,
  toId: string
): Promise<boolean> {
  const key = `${REDIS_KEY_PREFIX}${fromId}:${toId}`
  return (await redis.set(key, '1', 'EX', ONE_DAY_SECS, 'NX')) !== null
}
