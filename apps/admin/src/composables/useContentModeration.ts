import {
  AdminContentItemSchema,
  type AdminContentItem,
  type AdminContentQuery,
} from '@zod/admin/content.dto'
import { apiRequest } from './useApi'

/** One page of user content for the moderation grid, newest first. */
export async function listContent(
  query: AdminContentQuery
): Promise<{ items: AdminContentItem[]; total: number }> {
  const res = await apiRequest<{ items: unknown; total: number }>('/admin/content', {
    params: query,
  })
  return { items: AdminContentItemSchema.array().parse(res.items), total: res.total }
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
