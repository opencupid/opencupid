import {
  AdminContentItemSchema,
  type AdminContentItem,
  type AdminContentQuery,
} from '@zod/admin/content.dto'
import { apiRequest } from './useApi'

type ListContentQuery = Omit<AdminContentQuery, 'cursor'> & { cursor?: string }

/**
 * One page of user content for the moderation grid, newest first. `nextCursor`
 * fetches the page after it, and is null on the last one.
 */
export async function listContent(
  query: ListContentQuery
): Promise<{ items: AdminContentItem[]; total: number; nextCursor: string | null }> {
  const res = await apiRequest<{ items: unknown; total: number; nextCursor: string | null }>(
    '/admin/content',
    { params: query }
  )
  return { ...res, items: AdminContentItemSchema.array().parse(res.items) }
}

export function blockContent(id: string, reason: string) {
  return apiRequest<{ success: true }>(`/admin/content/${id}/block`, {
    method: 'POST',
    body: { reason },
  })
}

export function unblockContent(id: string) {
  return apiRequest<{ success: true }>(`/admin/content/${id}/unblock`, { method: 'POST' })
}
