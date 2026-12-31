export interface ApiError {
  success: false
  message: string
  fieldErrors?: Record<string, string[]>
}

export type ApiSuccess<T> = { success: true } & T
export type ApiResponse<T> = ApiSuccess<T> | ApiError

// Profile responses
import type {
  OwnerProfile,
  ProfileOptInSettings,
  ProfileSummary,
  PublicProfile,
} from '@zod/profile/profile.dto'
import type { InteractionContext } from '@zod/interaction/interactionContext.dto'
import type { MatchQueueItem } from '@zod/matchQueue/matchQueue.dto'
import type { PublicTag, PopularTag } from '@zod/tag/tag.dto'
import type {
  ConversationOrDraft,
  ConversationSummary,
  MessageDTO,
} from '@zod/messaging/messaging.dto'
import type { LoginUser, SettingsUser } from '@zod/user/user.dto'
import type { LocationDTO } from '@zod/dto/location.dto'
import type { VersionDTO } from '@zod/dto/version.dto'
import type { DatingPreferencesFormType } from '@zod/match/filters.form'
import { AuthErrorCodes } from '@zod/user/auth.dto'
import {
  type InboxItem,
  type InteractionEdgePair,
  type InteractionEdge,
  type InteractionStats,
  type ReceivedLike,
} from './interaction/interaction.dto'

import type { OwnerPost, PublicPostWithProfile, PublicPostDetail } from '@zod/post/post.dto'
import type { OwnerEvent, PublicEvent, PublicEventDetail } from '@zod/event/event.dto'
import type {
  OwnerCommunity,
  PublicCommunity,
  PublicCommunityDetail,
} from '@zod/community/community.dto'
import type {
  OwnerUserContent,
  PublicUserContent,
  UserContentMetadata,
} from '@zod/userContent/userContent.dto'

export type GetProfileSummariesResponse = ApiSuccess<{ profiles: ProfileSummary[] }>

export type GetDatingPreferencesResponse = ApiSuccess<{ prefs: DatingPreferencesFormType }>
export type UpdateDatingPreferencesResponse = ApiSuccess<{ prefs: DatingPreferencesFormType }>

export type GetMyProfileResponse = ApiSuccess<{ profile: OwnerProfile }>
export type GetProfileOptInResponse = ApiSuccess<{ optIn: ProfileOptInSettings }>
export type GetPublicProfileResponse = ApiSuccess<{ profile: PublicProfile }>
export type GetProfilesResponse = ApiSuccess<{ profiles: PublicProfile[] }>
export type UpdateProfileResponse = ApiSuccess<{ profile: OwnerProfile }>
export type UpdateProfileScopeResponse = ApiSuccess<{
  isDatingActive: boolean
  isActive: boolean
}>
export type UpdateProfileOptInResponse = ApiSuccess<{ optIn: ProfileOptInSettings }>

export type TagsResponse = ApiSuccess<{ tags: PublicTag[] }>
export type TagResponse = ApiSuccess<{ tag: PublicTag }>
export type PopularTagsResponse = ApiSuccess<{ tags: PopularTag[] }>

export type LocationResponse = ApiSuccess<{ location: LocationDTO }>
export type VersionResponse = ApiSuccess<{ version: VersionDTO }>

export type MessagesResponse = ApiSuccess<{
  messages: MessageDTO[]
  nextCursor: string | null
  hasMore: boolean
}>
export type ConversationsResponse = ApiSuccess<{
  conversations: ConversationSummary[]
  nextCursor: string | null
  hasMore: boolean
  // Across the whole inbox, not just the returned page.
  hasUnread: boolean
}>
export type ConversationResponse = ApiSuccess<{ conversation: ConversationSummary }>
export type MarkConversationReadResponse = ApiSuccess<{
  conversation: ConversationSummary
  hasUnread: boolean
}>
export type ArchiveConversationResponse = ApiSuccess<{
  conversation: ConversationSummary
  hasUnread: boolean
}>
export type ConversationByProfileResponse = ApiSuccess<{ conversation: ConversationOrDraft }>

export type SendMessageResponse = ApiSuccess<{
  conversation: ConversationSummary
  message: MessageDTO
}>

export type EditMessageResponse = ApiSuccess<{
  message: MessageDTO
}>

export type InitiateConversationResponse = ApiSuccess<{}>

export type InboxResponse = ApiSuccess<{ items: InboxItem[] }>
export type InteractionEdgesResponse = ApiSuccess<{ edges: InteractionEdge[] }>
export type ReceivedLikesResponse = ApiSuccess<{ edges: ReceivedLike[] }>
export type InteractionEdgeResponse = ApiSuccess<{ pair: InteractionEdgePair }>
export type InteractionEdgeCountResponse = ApiSuccess<{ count: number }>
export type InteractionStatsResponse = ApiSuccess<{ stats: InteractionStats }>
export type InteractionContextResponse = ApiSuccess<{ context: InteractionContext }>

export type MatchQueueResponse = ApiSuccess<{ items: MatchQueueItem[] }>
export type MatchQueueStatusResponse = ApiSuccess<{ hasNew: boolean }>

export type AuthResponse<T> = ApiSuccess<T> | (ApiError & { code: AuthErrorCodes })
export type GetUserSettingsResponse = ApiSuccess<{ user: SettingsUser }>
export type UpdateUserLanguageResponse = ApiSuccess<{}>
export type SendMagicLinkResponse = ApiSuccess<{ user: LoginUser; status: string }>
export type VerifyTokenSuccess = AuthResponse<{ token: string }>
export interface VerifyTokenFailure {
  success: false
  status: string
}
export type VerifyTokenResponse = VerifyTokenSuccess | VerifyTokenFailure

export type RefreshTokenResponse = ApiSuccess<{ token: string }>
export type WsTicketResponse = ApiSuccess<{ ticket: string }>

export type CaptchaChallengeResponse = ApiSuccess<any> // altcha challenge shape

// Post responses
export type PostsResponse = ApiSuccess<{ posts: PublicPostWithProfile[] }>
export type MyPostsResponse = ApiSuccess<{ posts: OwnerPost[] }>
export type PostResponse = ApiSuccess<{ post: OwnerPost }>
export type PublicPostDetailResponse = ApiSuccess<{ post: PublicPostDetail }>
export type CreatePostResponse = ApiSuccess<{ post: OwnerPost }>
export type UpdatePostResponse = ApiSuccess<{ post: OwnerPost }>
export type DeletePostResponse = ApiSuccess<{}>
// Unified user-content responses
export type MyContentResponse = ApiSuccess<{ items: OwnerUserContent[] }>
export type ProfileContentResponse = ApiSuccess<{ items: PublicUserContent[] }>
export type ContentBoundsResponse = ApiSuccess<{ items: UserContentMetadata[] }>

// Event responses
export type EventsResponse = ApiSuccess<{ events: PublicEvent[] }>
export type MyEventsResponse = ApiSuccess<{ events: OwnerEvent[] }>
export type EventResponse = ApiSuccess<{ event: OwnerEvent }>
export type PublicEventDetailResponse = ApiSuccess<{ event: PublicEventDetail }>
export type CreateEventResponse = ApiSuccess<{ event: OwnerEvent }>
export type UpdateEventResponse = ApiSuccess<{ event: OwnerEvent }>
export type DeleteEventResponse = ApiSuccess<{}>

// Community responses
export type CommunitiesResponse = ApiSuccess<{ communities: PublicCommunity[] }>
export type MyCommunitiesResponse = ApiSuccess<{ communities: OwnerCommunity[] }>
export type CommunityResponse = ApiSuccess<{ community: OwnerCommunity }>
export type PublicCommunityDetailResponse = ApiSuccess<{ community: PublicCommunityDetail }>
export type CreateCommunityResponse = ApiSuccess<{ community: OwnerCommunity }>
export type UpdateCommunityResponse = ApiSuccess<{ community: OwnerCommunity }>
export type DeleteCommunityResponse = ApiSuccess<{}>

// Browse responses
export type BrowseBoundsResponse = ApiSuccess<{
  profiles: PublicProfile[]
  posts: PublicPostWithProfile[]
  tags: PublicTag[]
}>

// User responses
export type RequestAccountDeletionResponse = ApiSuccess<{}>
export type DeleteAccountResponse = ApiSuccess<{}>
export type AccountDeletionFeedbackResponse = ApiSuccess<{ id: string }>
export type AccountDeletionFeedbackCommentResponse = ApiSuccess<{}>
