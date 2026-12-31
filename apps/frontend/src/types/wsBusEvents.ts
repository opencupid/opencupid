import type { IncomingMessageDTO, MessageDTO } from '@zod/messaging/messaging.dto'
import type { ProfileSummary } from '@zod/profile/profile.dto'

export type WSEvents = {
  // Emitted by the client on every (re)connect: events sent before it were missed.
  'ws:connected': void
  'ws:new_message': IncomingMessageDTO
  'ws:message_updated': MessageDTO
  'ws:new_like': void
  'ws:update_like': void
  'ws:new_match': { profile: ProfileSummary }
  'ws:app_notification': { title: string; body: string }
  'ws:incoming_call': {
    conversationId: string
    roomName: string
    caller: { id: string; publicName: string }
  }
  'ws:call_accepted': { conversationId: string; roomName: string }
  'ws:call_declined': { conversationId: string }
  'ws:call_cancelled': { conversationId: string }
}
