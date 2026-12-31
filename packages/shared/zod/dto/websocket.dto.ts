import { type ProfileSummary } from '../profile/profile.dto'
import { type MessageDTO } from '../messaging/messaging.dto'

export type WSMessage =
  | { type: 'ws:new_message'; payload: MessageDTO }
  | { type: 'ws:message_updated'; payload: MessageDTO }
  | { type: 'ws:new_like' }
  | { type: 'ws:update_like' }
  | { type: 'ws:new_match'; payload: { profile: ProfileSummary } }
  | { type: 'ws:app_notification'; payload: { title: string; body: string } }
  | {
      type: 'ws:incoming_call'
      payload: {
        conversationId: string
        roomName: string
        caller: { id: string; publicName: string }
      }
    }
  | { type: 'ws:call_accepted'; payload: { conversationId: string; roomName: string } }
  | { type: 'ws:call_declined'; payload: { conversationId: string } }
  | { type: 'ws:call_cancelled'; payload: { conversationId: string } }

export type WSEventType = WSMessage['type']
